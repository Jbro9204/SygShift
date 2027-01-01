import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSupabaseClient } from '../lib/supabase'
import { clearSharedIdentitySession, setSharedIdentitySession } from '../lib/sharedIdentitySession'
import {
  isOfficialSygShiftOrigin,
  launchSygilantPlatform,
  OFFICIAL_SYGSHIFT_ORIGIN,
  parseSygilantPlatformDestination,
  submitSygilantPlatformLaunch,
  SYGILANT_LAUNCH_ENDPOINT,
} from './platformLaunch'

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: vi.fn(),
}))

const getSupabaseClientMock = vi.mocked(getSupabaseClient)

describe('Sygilant platform launch boundary', () => {
  beforeEach(() => {
    clearSharedIdentitySession()
    window.localStorage.clear()
    window.sessionStorage.clear()
    getSupabaseClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: 'test-access-token' } },
          error: null,
        }),
      },
    } as unknown as ReturnType<typeof getSupabaseClient>)
  })

  it('recognizes only the canonical SygShift browser origin', () => {
    expect(OFFICIAL_SYGSHIFT_ORIGIN).toBe('https://app.sygilant.us')
    expect(isOfficialSygShiftOrigin('https://app.sygilant.us')).toBe(true)
    expect(isOfficialSygShiftOrigin('https://sygshift.sygilant.workers.dev')).toBe(false)
    expect(isOfficialSygShiftOrigin('https://preview.sygilant.pages.dev')).toBe(false)
    expect(isOfficialSygShiftOrigin('https://app.sygilant.us.evil.example')).toBe(false)
  })

  it('allows only the Security Center, dashboard, or one exact operational destination', () => {
    const callId = '4896f7c0-7143-48f9-9978-d1f6a342186f'
    const reportId = 'eacdc293-e7ff-4d14-8f8e-38340e26a2c5'
    const employeeId = 'a25a5f5f-45b6-4e43-87a6-79298ed9347f'
    expect(parseSygilantPlatformDestination('/dashboard')).toBe('/dashboard')
    expect(parseSygilantPlatformDestination('/fire-watch')).toBe('/fire-watch')
    expect(parseSygilantPlatformDestination('/fire-watch?next=/security')).toBeNull()
    expect(parseSygilantPlatformDestination('/security')).toBe('/security')
    expect(parseSygilantPlatformDestination(`/security?employeeId=${employeeId}`)).toBe(`/security?employeeId=${employeeId}`)
    expect(parseSygilantPlatformDestination(`/dispatch?call=${callId}`)).toBe(`/dispatch?call=${callId}`)
    expect(parseSygilantPlatformDestination(`/daily-activity-reports?report=${reportId}`)).toBe(`/daily-activity-reports?report=${reportId}`)
    expect(parseSygilantPlatformDestination(`/incident-reports?report=${reportId}`)).toBe(`/incident-reports?report=${reportId}`)
    expect(parseSygilantPlatformDestination(`/vehicle-inspections?report=${reportId}`)).toBe(`/vehicle-inspections?report=${reportId}`)
    expect(parseSygilantPlatformDestination(`/dispatch?call=${callId}&view=all`)).toBeNull()
    expect(parseSygilantPlatformDestination(`/incident-reports?report=${reportId}&edit=true`)).toBeNull()
    expect(parseSygilantPlatformDestination('/dispatch')).toBeNull()
    expect(parseSygilantPlatformDestination('/security?employeeId=someone')).toBeNull()
    expect(parseSygilantPlatformDestination(`/security?employeeId=${employeeId}&action=suspend`)).toBeNull()
    expect(parseSygilantPlatformDestination('//sygilant.us/dispatch')).toBeNull()
  })

  it('binds the exact employee Security Center destination to the signed launch', async () => {
    const destination = '/security?employeeId=a25a5f5f-45b6-4e43-87a6-79298ed9347f' as const
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
        destination,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await expect(launchSygilantPlatform(destination)).resolves.toMatchObject({ destination })
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ destination }))
  })

  it('requests a launch from the same-origin protected endpoint without placing credentials in the URL', async () => {
    const requestId = crypto.randomUUID()
    const assertion = `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion,
        destination: '/dashboard',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId,
      },
    }), { status: 201 }))

    await expect(launchSygilantPlatform()).resolves.toMatchObject({ applicationUrl: 'https://sygilant.us', assertion, destination: '/dashboard' })
    expect(SYGILANT_LAUNCH_ENDPOINT).toBe('/api/v1/apps/sygilant/launch')
    expect(fetchMock).toHaveBeenCalledWith(SYGILANT_LAUNCH_ENDPOINT, expect.objectContaining({
      body: JSON.stringify({ destination: '/dashboard' }),
      method: 'POST',
      credentials: 'same-origin',
    }))
    expect(fetchMock.mock.calls[0]?.[0]).not.toContain('test-access-token')
  })

  it('binds the requested dispatch call to the returned one-time assertion', async () => {
    const destination = '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f' as const
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
        destination,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await expect(launchSygilantPlatform(destination)).resolves.toMatchObject({ destination })
    expect(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ destination }))
  })

  it('rejects a response whose destination differs from the requested call', async () => {
    const destination = '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f' as const
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
        destination: '/dashboard',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await expect(launchSygilantPlatform(destination)).rejects.toThrow('could not be opened securely')
  })

  it('forwards the protected session assurance without forwarding shared SygSphere assurance', async () => {
    window.localStorage.setItem('sygshift:trusted-device-token:v1', 'trusted-device-proof')
    window.sessionStorage.setItem('sygshift:security-key-session-token:v1', 'security-key-proof')
    window.sessionStorage.setItem('sygshift:security-key-session-expiry:v1', new Date(Date.now() + 60_000).toISOString())
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
        destination: '/dashboard',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await launchSygilantPlatform()
    const request = vi.mocked(globalThis.fetch).mock.calls[0]?.[1]
    const headers = new Headers(request?.headers)
    expect(headers.get('x-sygshift-trusted-device')).toBe('trusted-device-proof')
    expect(headers.get('x-sygshift-security-key')).toBe('security-key-proof')
    expect(headers.has('x-sygshift-shared-identity')).toBe(false)
  })

  it('forwards platform assurance when returning from SygShift to Sygilant', async () => {
    setSharedIdentitySession(
      'shared-token'.repeat(5),
      new Date(Date.now() + 60_000).toISOString(),
      false,
      'platform',
    )
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://sygilant.us',
        assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
        destination: '/dashboard',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await launchSygilantPlatform()

    const headers = new Headers(vi.mocked(globalThis.fetch).mock.calls[0]?.[1]?.headers)
    expect(headers.get('x-sygshift-shared-identity')).toBe('shared-token'.repeat(5))
  })

  it('rejects any launch destination outside the official HTTPS Sygilant domain', async () => {
    const assertion = `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      launch: {
        applicationId: 'sygilant',
        applicationUrl: 'https://example.com',
        assertion,
        destination: '/dashboard',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        requestId: crypto.randomUUID(),
      },
    }), { status: 201 }))

    await expect(launchSygilantPlatform()).rejects.toThrow('invalid launch destination')
  })

  it('posts the short-lived assertion to the exact allowlisted Sygilant consumer without putting it in a URL', () => {
    const assertion = `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`
    const nativeSubmit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined)
    submitSygilantPlatformLaunch({
      applicationId: 'sygilant',
      applicationUrl: 'https://sygilant.us',
      assertion,
      destination: '/dashboard',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestId: crypto.randomUUID(),
    })

    expect(nativeSubmit).toHaveBeenCalledOnce()
    const form = nativeSubmit.mock.instances[0] as HTMLFormElement
    expect(form.action).toBe('https://sygilant.us/api/auth/shared-identity/launch')
    expect(form.method).toBe('post')
    expect(form.action).not.toContain(assertion)
    expect(new FormData(form).get('assertion')).toBe(assertion)
    expect(new FormData(form).get('destination')).toBe('/dashboard')
    expect(new FormData(form).has('dashboardAction')).toBe(false)
  })

  it('carries only a fixed End of Shift hint on the existing dashboard form, never as a destination', () => {
    const handoff = {
      applicationId: 'sygilant', applicationUrl: 'https://sygilant.us', destination: '/dashboard',
      assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), requestId: crypto.randomUUID(),
    } as const
    const nativeSubmit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined)
    expect(parseSygilantPlatformDestination('/reports?new=daily_activity')).toBeNull()
    expect(parseSygilantPlatformDestination('/dashboard?dashboardAction=end-of-shift')).toBeNull()
    expect(() => submitSygilantPlatformLaunch({ ...handoff, destination: '/security' }, 'end-of-shift')).toThrow()
    submitSygilantPlatformLaunch(handoff, 'end-of-shift')
    expect(nativeSubmit).toHaveBeenCalledOnce()
    const form = nativeSubmit.mock.instances[0] as HTMLFormElement
    expect(form.action).toBe('https://sygilant.us/api/auth/shared-identity/launch')
    expect(form.method).toBe('post')
    expect(Object.fromEntries(new FormData(form))).toEqual({
      assertion: handoff.assertion, destination: '/dashboard', dashboardAction: 'end-of-shift',
    })
  })

  it('posts the exact signed dispatch destination to the Sygilant consumer', () => {
    const destination = '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f' as const
    const nativeSubmit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined)
    submitSygilantPlatformLaunch({
      applicationId: 'sygilant',
      applicationUrl: 'https://sygilant.us',
      assertion: `ssli_v1.${'a'.repeat(80)}.${'b'.repeat(64)}`,
      destination,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestId: crypto.randomUUID(),
    })

    const form = nativeSubmit.mock.instances[0] as HTMLFormElement
    expect(new FormData(form).get('destination')).toBe(destination)
  })

  it('fails closed when the employee session or protected endpoint is unavailable', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    getSupabaseClientMock.mockReturnValue({
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }) },
    } as unknown as ReturnType<typeof getSupabaseClient>)

    await expect(launchSygilantPlatform()).rejects.toThrow('secure SygShift session')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
