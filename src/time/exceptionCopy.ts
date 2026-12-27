import type { PayrollException } from '../data/timekeeping'

export const exceptionCopy: Record<PayrollException | 'pending_correction', { label: string; help: string }> = {
  invalid_sequence: {
    help: 'This issue cannot be dismissed or approved. Correct the punch records before locking payroll.',
    label: 'Invalid sequence',
  },
  missing_clock_in: {
    help: 'Check the employee’s existing clock-in, including the previous day for overnight work. Correct its time or shift link. Add a single clock-in only if it is absent.',
    label: 'Missing clock-in',
  },
  missing_clock_out: {
    help: 'Check the next day and shift link for an existing clock-out. Add only the missing punch, never another pair.',
    label: 'Missing clock-out',
  },
  pending_correction: {
    help: 'An employee correction request is waiting for supervisor/admin review.',
    label: 'Pending correction',
  },
  unscheduled: {
    help: 'The employee clocked time that is not tied to a schedule block. Fix Site/Post or confirm an Other label.',
    label: 'Unscheduled',
  },
  zero_paid_minutes: {
    help: 'The row has no payable minutes after review. Correct the times or void the bad punch.',
    label: 'Zero paid time',
  },
  multiple_work_segments: {
    help: 'The employee has more than one complete work segment. Confirm the unpaid gap and approve it only when the punches accurately describe the day.',
    label: 'Multiple work segments',
  },
  payroll_assignment_unresolved: {
    help: 'The worked occurrence is missing a reliable payroll-week anchor. Review the schedule and punches, then assign the correct Sunday payroll week with a documented reason.',
    label: 'Payroll week unresolved',
  },
}
