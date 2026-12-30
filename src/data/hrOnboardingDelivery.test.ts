import { describe, expect, it, vi } from 'vitest'
import { sendHrOnboardingWelcomePackage } from './hrOnboarding'

const request = vi.hoisted(() => vi.fn())
vi.mock('./hrDocuments', () => ({ documentApiRequest: request }))

const caseId = '30000000-0000-4000-8000-000000000001'
const delivery = { welcome: 'sent', accountSetup: 'sent' }

describe('onboarding package receipt', () => {
  it('requires the requested case and both recorded deliveries', async () => {
    request.mockResolvedValueOnce(Response.json({ caseId, delivery }))
    await expect(sendHrOnboardingWelcomePackage(caseId, 'Synthetic request')).resolves.toEqual({ caseId, delivery })
    expect(request).toHaveBeenCalledWith('/api/v1/hr/onboarding/cases/' + caseId + '/welcome-package',
      { method: 'POST', body: JSON.stringify({ reason: 'Synthetic request' }) })
  })

  it.each([{}, { caseId, delivery: { ...delivery, accountSetup: 'failed' } },
    { caseId: '30000000-0000-4000-8000-000000000099', delivery }])('rejects invalid receipts %j', async (receipt) => {
    request.mockResolvedValueOnce(Response.json(receipt))
    await expect(sendHrOnboardingWelcomePackage(caseId, 'Synthetic request')).rejects.toThrow(/Delivery was not confirmed/)
  })
})
