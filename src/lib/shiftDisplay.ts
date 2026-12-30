import type { ScheduleShift } from '../data/schedule'
import { formatDualTime, formatTimeZoneClock } from './time'
import { isContinentalUsTimeZone } from './usTimeZones'

// Use only the exact site attached to one post or event, never a client name.
export function trainingSiteCode({ post, event }: Pick<ScheduleShift, 'post' | 'event'>) {
  if (post && event) return null
  const code = post?.site.code ?? event?.site?.code
  return code === 'STET' || code === 'TQTP2' ? code : null
}

// Display only: use both stored instants, including the actual end date and
// the offset on each side of a daylight-saving change.
export function formatPersonalShiftRange(
  startsAt: string,
  endsAt: string,
  shiftTimeZone: string,
  employeeTimeZone: string | null | undefined,
  { showStartDate = true } = {},
): string {
  if (!Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt))) return 'Shift time unavailable'
  const range = (timeZone: string, showDate: boolean) => {
    const start = formatTimeZoneClock(startsAt, timeZone)
    const end = formatTimeZoneClock(endsAt, timeZone)
    const startDate = showDate ? `${start.date} · ` : ''
    const endDate = start.date === end.date ? '' : `${end.date} · `
    const startZone = start.abbreviation === end.abbreviation ? '' : ` ${start.abbreviation}`
    return `${startDate}${formatDualTime(startsAt, { timeZone })}${startZone} – ${endDate}${formatDualTime(endsAt, { timeZone })} ${end.abbreviation}`
  }
  const personal = isContinentalUsTimeZone(employeeTimeZone) ? range(employeeTimeZone, showStartDate) : null
  if (personal && employeeTimeZone === shiftTimeZone) return personal
  const prefix = personal ? `Your time: ${personal} · ` : ''
  try {
    return `${prefix}Shift time: ${range(shiftTimeZone, true)}`
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return `${prefix}Shift time zone unavailable`
  }
}

export interface ShiftDisplayTitleInput {
  eventName?: string | null
  locationName?: string | null
  postName?: string | null
  requiresArmed: boolean
}

// Retired, empty coverage positions stay on the published revision for history.
// A staffed position (including the original call-off) is not a closed vacancy.
export function isClosedPublishedVacancy(shift: ScheduleShift): boolean {
  return !shift.is_open && shift.assignments.length === 0
}

const genericRequirementPrefix = /^(?:unarmed|armed)(?=$|\s+(?:coverage|guard|position|post|security|shift)\b)/i
const requirementSuffix = /(\s(?:-|\u2013|\u2014|\/)\s*)(?:unarmed|armed)$/i

export function shiftRequirementLabel(requiresArmed: boolean): 'Armed' | 'Unarmed' {
  return requiresArmed ? 'Armed' : 'Unarmed'
}

export function alignPostNameWithShiftRequirement(postName: string, requiresArmed: boolean): string {
  const requirement = shiftRequirementLabel(requiresArmed)

  if (genericRequirementPrefix.test(postName)) {
    return postName.replace(genericRequirementPrefix, requirement)
  }

  if (requirementSuffix.test(postName)) {
    return postName.replace(requirementSuffix, (_, separator: string) => `${separator}${requirement}`)
  }

  return postName
}

export function shiftDisplayTitle(
  shift: ShiftDisplayTitleInput,
  fallback = 'Assigned shift',
): string {
  if (shift.postName) {
    return alignPostNameWithShiftRequirement(shift.postName, shift.requiresArmed)
  }

  return shift.eventName ?? shift.locationName ?? fallback
}
