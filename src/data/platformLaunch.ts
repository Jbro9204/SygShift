import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase'
import { appendProtectedSessionHeaders } from '../lib/protectedSessionHeaders'

export const SYGILANT_LAUNCH_ENDPOINT = '/api/v1/apps/sygilant/launch'
export const OFFICIAL_SYGSHIFT_ORIGIN = 'https://app.sygilant.us'

const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
const sygilantDispatchDestinationPattern = new RegExp(`^/dispatch\\?call=${uuidPattern}$`, 'i')
const sygilantReportDestinationPattern = new RegExp(`^/(?:daily-activity-reports|incident-reports|vehicle-inspections)\\?report=${uuidPattern}$`, 'i')
const sygilantSecurityDestinationPattern = new RegExp(`^/security\\?employeeId=${uuidPattern}$`, 'i')
export type SygilantPlatformDestination =
  | `/dispatch?call=${string}`
  | `/daily-activity-reports?report=${string}`
  | `/incident-reports?report=${string}`
  | `/vehicle-inspections?report=${string}`
  | `/security?employeeId=${string}`
  | '/fire-watch'
  | '/security'
  | '/dashboard'

const sygilantPlatformDestinationSchema = z.custom<SygilantPlatformDestination>(
  (value) => typeof value === 'string'
    && (
      value === '/dashboard'
      || value === '/fire-watch'
      || value === '/security'
      || sygilantDispatchDestinationPattern.test(value)
      || sygilantReportDestinationPattern.test(value)
      || sygilantSecurityDestinationPattern.test(value)
    ),
  'Invalid Sygilant destination.',
)

export function parseSygilantPlatformDestination(value: unknown): SygilantPlatformDestination | null {
  const parsed = sygilantPlatformDestinationSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

const sygilantLaunchResponseSchema = z.object({
  launch: z.object({
    applicationId: z.literal('sygilant'),
    applicationUrl: z.string().url(),
    assertion: z.string().regex(/^ssli_v1\.[A-Za-z0-9_-]{20,5000}\.[a-f0-9]{64}$/i),
    destination: sygilantPlatformDestinationSchema,
    expiresAt: z.string().datetime(),
    requestId: z.string().uuid(),
  }),
})

export type SygilantPlatformLaunch = z.infer<typeof sygilantLaunchResponseSchema>['launch']

export function isOfficialSygShiftOrigin(origin = window.location.origin): boolean {
  return origin === OFFICIAL_SYGSHIFT_ORIGIN
}

export function returnToOfficialSygShift(): void {
  window.location.assign(`${OFFICIAL_SYGSHIFT_ORIGIN}/`)
}

function validatedSygilantApplicationUrl(value: string): string {
  const url = new URL(value)
  if (
    url.protocol !== 'https:'
    || url.hostname !== 'sygilant.us'
    || url.port
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
  ) {
    throw new Error('Sygilant returned an invalid launch destination.')
  }
  return url.origin
}

export async function launchSygilantPlatform(
  destination: SygilantPlatformDestination = '/dashboard',
): Promise<SygilantPlatformLaunch> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error || !data.session?.access_token) {
    throw new Error('Your secure SygShift session could not be confirmed. Please sign in again.')
  }

  const headers = appendProtectedSessionHeaders({
    accept: 'application/json',
    authorization: `Bearer ${data.session.access_token}`,
    'content-type': 'application/json',
  })
  const response = await fetch(SYGILANT_LAUNCH_ENDPOINT, {
    body: JSON.stringify({ destination }),
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
    method: 'POST',
  })
  const parsed = sygilantLaunchResponseSchema.safeParse(await response.json().catch(() => null))

  if (!response.ok || !parsed.success || parsed.data.launch.destination !== destination) {
    throw new Error('Sygilant could not be opened securely. Please try again.')
  }

  return {
    ...parsed.data.launch,
    applicationUrl: validatedSygilantApplicationUrl(parsed.data.launch.applicationUrl),
  }
}

export function submitSygilantPlatformLaunch(launch: SygilantPlatformLaunch, dashboardAction?: 'end-of-shift'): void {
  if (dashboardAction !== undefined && (dashboardAction !== 'end-of-shift' || launch.destination !== '/dashboard')) {
    throw new Error('Invalid Sygilant dashboard action.')
  }
  const form = document.createElement('form')
  form.action = `${validatedSygilantApplicationUrl(launch.applicationUrl)}/api/auth/shared-identity/launch`
  form.method = 'POST'
  form.hidden = true

  const fields = [['assertion', launch.assertion], ['destination', launch.destination]]
  // A local navigation hint only. No shift, employee, report ID or return URL.
  if (dashboardAction) fields.push(['dashboardAction', dashboardAction])
  for (const [name, value] of fields) {
    const input = document.createElement('input')
    input.name = name
    input.type = 'hidden'
    input.value = value
    form.append(input)
  }

  document.body.append(form)
  form.submit()
  form.remove()
}
