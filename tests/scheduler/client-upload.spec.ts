import { expect, test } from '@playwright/test'

test('Client Files retries a lost upload receipt with the same file and request ID', async ({ page }) => {
  const origin = 'http://127.0.0.1:4298'
  const clientId = '10000000-0000-4000-8000-000000000001'
  const path = '/api/v1/clients/' + clientId + '/documents'
  const file = { name: 'fixture.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic client file') }
  const title = 'Synthetic service note'
  const attempts: { metadata: string; bytes: Buffer | null }[] = []
  const unexpected: string[] = []
  const stored = new Map<string, string>()
  await page.context().route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && request.method() === 'GET' && !url.pathname.startsWith('/api/')) return route.continue()
    if (url.origin !== origin || url.pathname !== path || request.method() !== 'PUT') {
      unexpected.push(request.method() + ' ' + url.pathname)
      return route.abort()
    }
    const metadata = request.headers()['x-sygshift-client-document-metadata']
    const bytes = request.postDataBuffer()
    attempts.push({ metadata, bytes })
    const data = JSON.parse(Buffer.from(metadata, 'base64url').toString())
    // The fixture commits before losing the first reply. A different retry
    // key would create a second row in the next client-file read.
    const uploadRequestId = data.idempotencyKey
    if (!stored.has(uploadRequestId)) {
      const id = crypto.randomUUID()
      stored.set(uploadRequestId, id)
      await page.evaluate(document => {
        const record = Reflect.get(window, 'uploadFixtureFile')
        record.documents.push(document)
        record.documentPagination.totalCount = record.documents.length
      }, {
        id, title: data.title, filename: data.originalFilename, mimeType: data.declaredMimeType,
        byteSize: bytes?.length, category: data.category, accessClassification: data.accessClassification,
        portalState: data.portalState, description: data.description, effectiveOn: data.effectiveOn,
        expiresOn: data.expiresOn, createdAt: '2026-12-29T10:30:00Z',
      })
    }
    if (attempts.length === 1) return route.abort('connectionreset')
    return route.fulfill({ status: 200, json: { state: 'stored', clientId, documentId: stored.get(uploadRequestId), uploadRequestId } })
  })

  await page.goto('/tests/fixtures/client-upload.html')
  await page.getByRole('button', { name: 'Documents (0)' }).click()
  await page.getByRole('button', { name: 'Upload document' }).click()
  const modal = page.getByRole('dialog', { name: 'Upload client document' })
  const picker = modal.locator('input[type=file]')
  const send = modal.getByRole('button', { name: 'Upload securely' })
  await picker.setInputFiles(file)
  await modal.getByLabel('Title', { exact: true }).fill(title)
  await send.click()
  await expect(modal.getByRole('alert')).toContainText('could not be confirmed')
  await expect(modal.getByLabel('Title', { exact: true })).toHaveValue(title)
  expect(await picker.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe(file.name)
  expect(attempts).toHaveLength(1)
  expect(attempts[0].bytes).toEqual(file.buffer)
  expect(JSON.parse(Buffer.from(attempts[0].metadata, 'base64url').toString())).toMatchObject({
    clientId, title, receiptVersion: 2, originalFilename: file.name, portalState: 'internal_only',
    idempotencyKey: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
  })

  await send.click()
  await expect(modal).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Documents (1)' })).toBeVisible()
  await expect(page.locator('.client-document-list article')).toHaveCount(1)
  await expect(page.locator('.client-document-list')).toContainText(title)
  expect(attempts).toHaveLength(2)
  expect(attempts[1]).toEqual(attempts[0])
  expect(stored.size).toBe(1)
  expect(unexpected).toEqual([])
})
