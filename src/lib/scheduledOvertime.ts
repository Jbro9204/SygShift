import { z } from 'zod'

const minutes = z.number().int().nonnegative()

// Optional fields allow a schedule already open during a release to render
// an older response without guessing the reason for its overtime.
export const scheduledOvertimeComponents = z.object({
  dailyOvertimeMinutes: minutes.optional(),
  consecutiveOvertimeMinutes: minutes.optional(),
  weeklyOvertimeMinutes: minutes.optional(),
})

export const scheduledOvertimeWeek = scheduledOvertimeComponents.extend({
  weekStartsOn: z.string(),
  weekEndsOn: z.string(),
  currentMinutes: minutes,
  proposedMinutes: minutes,
  resultingMinutes: minutes,
  overtimeMinutes: minutes,
  additionalOvertimeMinutes: minutes.optional(),
})

type Week = z.infer<typeof scheduledOvertimeWeek>

function duration(value: number) {
  const minutes = value % 60
  const hours = Math.floor(value / 60)
  if (!minutes) return `${hours}h`
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`
}

export function scheduledOvertimeBreakdown(week: z.infer<typeof scheduledOvertimeComponents>) {
  return [
    week.dailyOvertimeMinutes && `${duration(week.dailyOvertimeMinutes)} daily`,
    week.consecutiveOvertimeMinutes && `${duration(week.consecutiveOvertimeMinutes)} consecutive`,
    week.weeklyOvertimeMinutes && `${duration(week.weeklyOvertimeMinutes)} weekly`,
  ].filter(Boolean).join(' · ')
}

export function scheduledOvertimeLines(preview: Week & { affectedWeeks?: Week[] }) {
  const weeks = preview.affectedWeeks?.length ? [...preview.affectedWeeks] : [preview]
  return weeks.sort((a, b) => a.weekStartsOn.localeCompare(b.weekStartsOn)).map((week) => {
    const [year, month, day] = week.weekStartsOn.split('-')
    const detail = scheduledOvertimeBreakdown(week)
    const increase = week.additionalOvertimeMinutes
    return `Week of ${month}/${day}/${year} (Denver): ${duration(week.currentMinutes)} + ${duration(week.proposedMinutes)} = ${duration(week.resultingMinutes)} scheduled. ` +
      `${duration(week.overtimeMinutes)} overtime${detail ? ` (${detail})` : ''}.` +
      (increase ? ` Adds ${duration(increase)} overtime.` : '')
  })
}
