import { z } from 'zod'
import { fetchWithIdentityVerification, supabaseWithIdentityVerification } from '../lib/identityVerificationCoordinator'
import { getSupabaseClient } from '../lib/supabase'
import { appendProtectedSessionHeaders } from '../lib/protectedSessionHeaders'
import { hasPunchConflict, scopedPayrollNotes } from '../time/payrollEvidence'
import { validTimeReviewPeriod } from '../time/timekeepingReviewRetry'

const timeEventKindSchema = z.enum(['clock_in', 'break_start', 'break_end', 'clock_out'])
const timeEventSourceSchema = z.enum(['web', 'mobile_web', 'supervisor', 'import', 'system'])
const assignmentStatusSchema = z.enum(['assigned', 'confirmed', 'canceled', 'completed'])
const appRoleSchema = z.enum(['guard', 'dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin'])
const employmentTypeSchema = z.enum(['hourly', 'salary', 'flex'])
const workTypeSchema = z.enum(['post', 'training'])
const payrollCategorySchema = z.enum(['regular', 'ep', 'truep'])
const employeeTimeZoneSchema = z.enum(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles'])

const timekeepingEmployeeSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  displayName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  timeZone: employeeTimeZoneSchema.default('America/Denver'),
})

const timekeepingShiftSchema = z.object({
  assignmentId: z.string().uuid(),
  shiftId: z.string().uuid(),
  status: assignmentStatusSchema,
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  requiresArmed: z.boolean(),
  isOvertime: z.boolean(),
  assignmentType: z.enum(['standard', 'dispatch_phone_duty']).optional(),
  postName: z.string().nullable(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string().nullable(),
  workType: workTypeSchema.optional().default('post'),
})

const timekeepingEventSchema = z.object({
  id: z.string().uuid(),
  kind: timeEventKindSchema,
  shiftId: z.string().uuid().nullable(),
  recordedAt: z.string(),
  effectiveAt: z.string().optional(),
  clientRecordedAt: z.string().nullable().optional(),
  source: timeEventSourceSchema,
  voided: z.boolean().optional(),
  pendingCorrection: z.boolean().optional(),
  workType: workTypeSchema.optional().default('post'),
})

const earlyClockInBlockedResponseSchema = z.object({
  status: z.literal('blocked'),
  code: z.literal('EARLY_CLOCK_IN_BLOCKED'),
  trustedServerTime: z.string(),
  scheduledShiftStart: z.string(),
  scheduledShiftEnd: z.string().nullable(),
  clockInEligibleAt: z.string(),
  shiftDate: z.string(),
  shiftDisplayName: z.string(),
  siteCode: z.string().nullable(),
  siteName: z.string().nullable(),
  postName: z.string().nullable(),
  locationName: z.string(),
  coverageType: z.string().nullable(),
  timeZone: z.string(),
  employeeTimeZone: z.string().optional(),
  clockInWindowMinutes: z.literal(5),
})

const supervisorRecordedTimeEventSchema = timekeepingEventSchema.extend({
  automaticClockOutEventId: z.string().uuid().nullable().optional(),
  automaticClockOutAt: z.string().nullable().optional(),
})

const timekeepingDashboardSchema = z.object({
  serverTimestamp: z.string(),
  operationalDate: z.string(),
  operationalTimeZone: employeeTimeZoneSchema,
  employee: timekeepingEmployeeSchema,
  lastEvent: timekeepingEventSchema.nullable(),
  eligibleShifts: z.array(timekeepingShiftSchema),
  recentEvents: z.array(timekeepingEventSchema),
  pendingCorrectionCount: z.number().int().nonnegative(),
})

const correctionResultSchema = z.object({
  id: z.string().uuid(),
  timeEventId: z.string().uuid(),
  replacementTime: z.string().nullable(),
  replacementKind: timeEventKindSchema.nullable().optional(),
  recordedKind: timeEventKindSchema.optional(),
  voided: z.boolean(),
  requestedBy: z.string().uuid(),
  approvedBy: z.string().uuid().nullable(),
  approvedAt: z.string().nullable(),
})

const payrollExceptionSchema = z.enum([
  'unscheduled',
  'missing_clock_in',
  'missing_clock_out',
  'invalid_sequence',
  'pending_correction',
  'zero_paid_minutes',
  'multiple_work_segments',
  'payroll_assignment_unresolved',
])

const timekeepingExceptionPolicySchema = z.enum(['reviewable', 'hard'])
const timekeepingReviewStatusSchema = z.enum([
  'ready',
  'unresolved',
  'corrected',
  'approved_exception',
  'dismissed_false_positive',
])
const timekeepingExceptionResolutionActionSchema = z.enum([
  'approved_exception',
  'dismissed_false_positive',
  'reopened',
])

const timekeepingExceptionDetailSchema = z.object({
  code: payrollExceptionSchema,
  policy: timekeepingExceptionPolicySchema,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  status: timekeepingReviewStatusSchema.exclude(['ready', 'corrected']),
  resolutionId: z.string().uuid().nullable().optional(),
  resolvedBy: z.string().uuid().nullable().optional(),
  resolvedAt: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
})

const timekeepingEventTimelineItemSchema = z.object({
  id: z.string().uuid(),
  kind: timeEventKindSchema,
  recordedAt: z.string(),
  effectiveAt: z.string(),
  shiftId: z.string().uuid().nullable(),
})

const timekeepingWorkedSegmentSchema = z.object({
  segmentNumber: z.number().int().positive(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  paidMinutes: z.number().int().nonnegative(),
  breakMinutes: z.number().int().nonnegative(),
})

const timekeepingUnpaidGapSchema = z.object({
  startsAt: z.string(),
  endsAt: z.string(),
  minutes: z.number().int().nonnegative(),
})

const timekeepingExceptionResolutionSchema = z.object({
  id: z.string().uuid(),
  employeeId: z.string().uuid(),
  employeeName: z.string().nullable().optional(),
  shiftId: z.string().uuid().nullable(),
  operationalDate: z.string(),
  exceptionCode: payrollExceptionSchema,
  occurrenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  action: timekeepingExceptionResolutionActionSchema,
  reason: z.string(),
  resolvedBy: z.string().uuid(),
  resolvedByName: z.string().nullable().optional(),
  resolvedAt: z.string(),
})

const payrollRulesSchema = z.object({
  timeZone: z.string(),
  weekStartsOn: z.number().int().min(0).max(6),
  weekStartsOnLabel: z.string(),
  payFrequency: z.enum(['weekly', 'biweekly', 'semimonthly', 'monthly']),
  payDateAnchor: z.string(),
  dailyOvertimeMinutes: z.number().int().positive(),
  weeklyOvertimeMinutes: z.number().int().positive(),
  unpaidBreaks: z.boolean(),
  defaultBreakMinutes: z.number().int().nonnegative(),
  salaryWeeklyDefaultMinutes: z.number().int().nonnegative(),
  salaryTimeOffReducesDefault: z.boolean(),
  payrollWeekStartTime: z.string().optional().default('00:00:00'),
  crossBoundaryGroupingPolicy: z.enum(['scheduled_shift_start', 'elapsed_time_boundary_split']).optional().default('scheduled_shift_start'),
  payrollPolicyEffectiveFrom: z.string().optional().default('2026-08-16'),
  payrollConfigurationVersion: z.number().int().positive().optional().default(1),
  payrollCalculationPolicyVersion: z.string().optional().default('payroll-batch-v1'),
  overtimeTimeZone: z.string().optional().default('America/Denver'),
  overtimeWeekStartsOn: z.number().int().min(0).max(6).optional().default(0),
  overtimeWeekStartTime: z.string().optional().default('00:00:00'),
  overtimePolicyVersion: z.string().optional().default('colorado-daily-weekly-v1'),
})

const payrollPeriodContextSchema = z.object({
  availablePeriods: z.array(z.object({ offset: z.number().int().min(0).max(2), fromDate: z.string(), throughDate: z.string() })).optional().default([]),
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  timeZone: z.string(),
  weekStartsOn: z.number().int().min(0).max(6),
  weekStartsOnLabel: z.string(),
  payFrequency: z.enum(['weekly', 'biweekly', 'semimonthly', 'monthly']),
  payrollConfigurationVersion: z.number().int().positive(),
})

const payrollAssignmentCandidateSchema = z.object({
  shiftId: z.string().uuid(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  locationName: z.string(),
})

const payrollWeekAllocationSchema = z.object({
  allocationKey: z.string().min(1),
  weekStartsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weekEndsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  grossMinutes: z.number().int().nonnegative(),
  breakMinutes: z.number().int().nonnegative(),
  unpaidGapMinutes: z.number().int().nonnegative(),
  paidMinutes: z.number().int().nonnegative(),
  regularMinutes: z.number().int().nonnegative(),
  overtimeMinutes: z.number().int().nonnegative(),
  dailyOvertimeMinutes: z.number().int().nonnegative().optional(),
  consecutiveOvertimeMinutes: z.number().int().nonnegative().optional(),
  weeklyOvertimeMinutes: z.number().int().nonnegative().optional(),
  overtimeEvidenceVerified: z.boolean().optional(),
  regularCategoryMinutes: z.number().int().nonnegative(),
  epMinutes: z.number().int().nonnegative(),
  truepMinutes: z.number().int().nonnegative(),
  unclassifiedCategoryMinutes: z.number().int().nonnegative(),
}).superRefine((allocation, context) => {
  if (allocation.regularMinutes + allocation.overtimeMinutes !== allocation.paidMinutes) {
    context.addIssue({
      code: 'custom',
      message: 'Payroll allocation regular and overtime minutes must equal paid minutes.',
      path: ['regularMinutes'],
    })
  }
  if (
    allocation.regularCategoryMinutes
    + allocation.epMinutes
    + allocation.truepMinutes
    + allocation.unclassifiedCategoryMinutes
    !== allocation.paidMinutes
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Payroll allocation category minutes must equal paid minutes.',
      path: ['regularCategoryMinutes'],
    })
  }
})

const timekeepingReviewRowSchema = z.object({
  rowKind: z.enum(['time_event', 'salary_default']).default('time_event'),
  employeeId: z.string().uuid(),
  username: z.string(),
  employeeName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  shiftId: z.string().uuid().nullable(),
  operationalDate: z.string(),
  weekStartsOn: z.string().optional(),
  weekEndsOn: z.string().optional(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  scheduledStartsAt: z.string().nullable(),
  scheduledEndsAt: z.string().nullable(),
  timeZone: z.string(),
  firstClockIn: z.string().nullable(),
  lastClockOut: z.string().nullable(),
  grossMinutes: z.number().int().nonnegative(),
  breakMinutes: z.number().int().nonnegative(),
  paidMinutes: z.number().int().nonnegative(),
  regularMinutes: z.number().int().nonnegative().default(0),
  overtimeMinutes: z.number().int().nonnegative().default(0),
  dailyOvertimeMinutes: z.number().int().nonnegative().optional(),
  consecutiveOvertimeMinutes: z.number().int().nonnegative().optional(),
  weeklyOvertimeMinutes: z.number().int().nonnegative().optional(),
  overtimeEvidenceVerified: z.boolean().optional(),
  salaryDefaultMinutes: z.number().int().nonnegative().default(0),
  timeOffMinutes: z.number().int().nonnegative().default(0),
  eventCount: z.number().int().nonnegative(),
  requiresArmed: z.boolean(),
  isOvertime: z.boolean(),
  payrollReady: z.boolean(),
  exceptionCodes: z.array(payrollExceptionSchema),
  detectedExceptionCodes: z.array(payrollExceptionSchema).optional().default([]),
  exceptionDetails: z.array(timekeepingExceptionDetailSchema).optional().default([]),
  punchConflictReasons: z.array(z.enum(['duplicate_clock_out', 'duplicate_clock_in', 'overlap', 'invalid_sequence'])).optional(),
  punchConflictEventIds: z.array(z.string().uuid()).optional(),
  reviewStatus: timekeepingReviewStatusSchema.optional().default('ready'),
  eventTimeline: z.array(timekeepingEventTimelineItemSchema).optional().default([]),
  workedSegments: z.array(timekeepingWorkedSegmentSchema).optional().default([]),
  unpaidGaps: z.array(timekeepingUnpaidGapSchema).optional().default([]),
  unpaidGapMinutes: z.number().int().nonnegative().optional().default(0),
  occurrenceGrossMinutes: z.number().int().nonnegative().optional(),
  occurrenceBreakMinutes: z.number().int().nonnegative().optional(),
  occurrenceUnpaidGapMinutes: z.number().int().nonnegative().optional(),
  occurrencePaidMinutes: z.number().int().nonnegative().optional(),
  occurrenceRegularMinutes: z.number().int().nonnegative().optional(),
  occurrenceOvertimeMinutes: z.number().int().nonnegative().optional(),
  occurrenceRegularCategoryMinutes: z.number().int().nonnegative().optional(),
  occurrenceEpMinutes: z.number().int().nonnegative().optional(),
  occurrenceTruepMinutes: z.number().int().nonnegative().optional(),
  occurrenceUnclassifiedCategoryMinutes: z.number().int().nonnegative().optional(),
  shiftNotes: z.string().nullable().optional(),
  payrollNotes: z.array(z.string()).default([]),
  workType: workTypeSchema.optional().default('post'),
  workTypeLabel: z.string().optional().default('Worked Time'),
  payCode: z.string().optional().default('POST'),
  workTypePaid: z.boolean().optional().default(true),
  workTypeOvertimeEligible: z.boolean().optional().default(true),
  workTypeRateSource: z.enum(['employee_base_rate', 'configured_rate']).optional().default('employee_base_rate'),
  mixedWorkTypes: z.boolean().optional().default(false),
  payrollCategory: payrollCategorySchema.nullable().optional(),
  payrollCategoryLabel: z.string().nullable().optional(),
  payrollCategoryResolved: z.boolean().optional(),
  mixedPayrollCategories: z.boolean().optional(),
  payrollOccurrenceKey: z.string().optional().default(''),
  payrollOccurrenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  payrollAssignmentAnchor: z.string().nullable().optional(),
  payrollBatchWeekStartsOn: z.string().nullable().optional(),
  payrollBatchWeekEndsOn: z.string().nullable().optional(),
  payrollPeriodStartsOn: z.string().nullable().optional(),
  payrollPeriodEndsOn: z.string().nullable().optional(),
  payrollAssignmentSource: z.enum([
    'scheduled_shift',
    'replacement_assignment',
    'manual_linked_shift',
    'manual_entry',
    'unscheduled_actual_punch',
    'salary_default',
    'authorized_correction',
    'unresolved',
  ]).optional().default('unresolved'),
  payrollAssignmentStatus: z.enum(['derived', 'corrected', 'unresolved']).optional().default('unresolved'),
  payrollAssignmentExplanation: z.string().optional().default('Payroll assignment metadata is unavailable for this historical row.'),
  payrollAssignmentCandidates: z.array(payrollAssignmentCandidateSchema).optional().default([]),
  payrollWeekAllocations: z.array(payrollWeekAllocationSchema).optional(),
  crossesPayrollBoundary: z.boolean().optional().default(false),
  payrollGroupingPolicy: z.string().optional().default('historical'),
  payrollPolicyVersion: z.string().optional().default('historical'),
  payrollConfigurationVersion: z.number().int().positive().optional().default(1),
  overtimeWorkweekStartsOn: z.string().nullable().optional(),
  overtimeWorkweekEndsOn: z.string().nullable().optional(),
  overtimePolicyVersion: z.string().optional().default('historical'),
  manualAdjustment: z.boolean().optional().default(false),
})

const payrollReconciliationSchema = z.object({
  passed: z.boolean(),
  overtimeEvidenceVerified: z.boolean().optional(),
  paidMinutes: z.number().int().nonnegative(),
  regularMinutes: z.number().int().nonnegative(),
  overtimeMinutes: z.number().int().nonnegative(),
  regularPlusOvertimeMatchesPaid: z.boolean(),
  regularCategoryMinutes: z.number().int().nonnegative().optional(),
  epMinutes: z.number().int().nonnegative().optional(),
  truepMinutes: z.number().int().nonnegative().optional(),
  unclassifiedCategoryMinutes: z.number().int().nonnegative().optional(),
  categoryMinutesMatchPaid: z.boolean().optional(),
  payrollWeekAllocationGrossMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationPaidMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationBreakMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationUnpaidGapMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationRegularMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationOvertimeMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationRegularCategoryMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationEpMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationTruepMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationUnclassifiedCategoryMinutes: z.number().int().nonnegative().optional(),
  payrollWeekAllocationCount: z.number().int().nonnegative().optional(),
  payrollWeekAllocationBlockedRowCount: z.number().int().nonnegative().optional(),
  payrollWeekAllocationsMatchPaid: z.boolean().optional(),
  payrollWeekAllocationsReadyForLock: z.boolean().optional(),
  rowCount: z.number().int().nonnegative(),
  uniqueOccurrenceCount: z.number().int().nonnegative(),
  duplicateOccurrenceCount: z.number().int().nonnegative(),
  unresolvedAssignmentCount: z.number().int().nonnegative(),
  policyVersion: z.string(),
  configurationVersion: z.number().int().positive(),
})

const pendingCorrectionSchema = z.object({
  id: z.string().uuid(),
  timeEventId: z.string().uuid(),
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  username: z.string(),
  kind: timeEventKindSchema,
  recordedAt: z.string(),
  replacementTime: z.string().nullable(),
  voided: z.boolean(),
  reason: z.string(),
  requestedBy: z.string().uuid(),
  requestedAt: z.string(),
  shiftId: z.string().uuid().nullable(),
})

const employeeStatusSchema = z.enum(['onboarding', 'active', 'leave', 'inactive', 'separated'])

const timeMaintenanceEmployeeSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  displayName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  status: employeeStatusSchema,
})

const timeMaintenanceEventSchema = z.object({
  id: z.string().uuid(),
  employeeId: z.string().uuid(),
  username: z.string(),
  employeeName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  shiftId: z.string().uuid().nullable(),
  occurrenceKey: z.string(),
  assignmentAnchor: z.string(),
  operationalDate: z.string(),
  kind: timeEventKindSchema,
  recordedKind: timeEventKindSchema.optional(),
  recordedAt: z.string(),
  effectiveAt: z.string(),
  clientRecordedAt: z.string().nullable(),
  source: timeEventSourceSchema,
  createdBy: z.string().uuid().nullable(),
  createdByName: z.string().nullable(),
  voided: z.boolean(),
  pendingCorrectionCount: z.number().int().nonnegative(),
  maintenanceNoteCount: z.number().int().nonnegative(),
  latestNote: z.string().nullable(),
  editHistory: z.array(z.object({
    at: z.string(),
    by: z.string().nullable(),
    action: z.string(),
    time: z.string().nullable(),
    kind: timeEventKindSchema.nullable(),
    reason: z.string().nullable(),
    decision: z.string().nullable(),
  })).optional(),
  // Maintenance actions are append-only operational history. Accept future
  // non-empty action names so a newly deployed database action cannot make the
  // entire maintenance workspace unreadable on an older browser bundle.
  latestAction: z.string().trim().min(1).nullable(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  timeZone: z.string(),
  workType: workTypeSchema.optional().default('post'),
  workTypeLabel: z.string().optional().default('Worked Time'),
  payCode: z.string().optional().default('POST'),
  payrollCategory: payrollCategorySchema.optional().default('regular'),
  payrollCategoryLabel: z.string().optional().default('Regular'),
})

const timeMaintenanceSchema = z.object({
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  operationalTimeZone: z.literal('America/Denver'),
  employees: z.array(timeMaintenanceEmployeeSchema),
  events: z.array(timeMaintenanceEventSchema),
})

const timeMaintenanceShiftOptionSchema = z.object({
  shiftId: z.string().uuid(),
  operationalDate: z.string(),
  siteId: z.string().uuid().nullable().optional(),
  postId: z.string().uuid().nullable().optional(),
  eventId: z.string().uuid().nullable().optional(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  requiresArmed: z.boolean(),
  isOvertime: z.boolean(),
  headcountRequired: z.number().int().positive(),
  scheduleStatus: z.enum(['draft', 'published']),
  scheduleRevision: z.number().int().positive(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  assignedEmployees: z.array(z.object({
    employeeId: z.string().uuid(),
    name: z.string(),
    username: z.string().nullable(),
  })),
  selectedEmployeeAssigned: z.boolean(),
  workType: workTypeSchema.optional().default('post'),
})

const timeMaintenanceLocationOptionSchema = z.object({
  postId: z.string().uuid(),
  siteId: z.string().uuid(),
  siteCode: z.string().nullable(),
  siteName: z.string(),
  postName: z.string(),
  timeZone: z.string(),
  requiresArmed: z.boolean(),
})

const timeWorkTypeMapItemSchema = z.object({
  employeeId: z.string().uuid(),
  shiftId: z.string().uuid().nullable(),
  operationalDate: z.string(),
  workType: workTypeSchema,
  payCode: z.string(),
  label: z.string(),
  paid: z.literal(true),
  overtimeEligible: z.literal(true),
  rateSource: z.enum(['employee_base_rate', 'configured_rate']).optional().default('employee_base_rate'),
  mixedWorkTypes: z.boolean().default(false),
})

const timePayrollCategoryMapItemSchema = z.object({
  employeeId: z.string().uuid(),
  shiftId: z.string().uuid().nullable(),
  operationalDate: z.string(),
  payrollOccurrenceKey: z.string().optional().default(''),
  eventIds: z.array(z.string().uuid()).optional().default([]),
  payrollCategory: payrollCategorySchema,
  payrollCategoryLabel: z.string(),
  mixedPayrollCategories: z.boolean().default(false),
})

const workTypeCorrectionResultSchema = z.object({
  correctionCount: z.number().int().positive(),
  eventIds: z.array(z.string().uuid()),
  workType: workTypeSchema,
  reason: z.string(),
  correctedAt: z.string(),
  correctedBy: z.string().uuid(),
})

const payrollCategoryCorrectionResultSchema = z.object({
  correctionCount: z.number().int().positive(),
  correctionIds: z.array(z.string().uuid()),
  eventIds: z.array(z.string().uuid()),
  payrollCategory: payrollCategorySchema,
  reason: z.string(),
  correctedAt: z.string(),
  correctedBy: z.string().uuid(),
})

const teamAttendanceSummaryRowSchema = z.object({
  employeeId: z.string().uuid(),
  username: z.string(),
  employeeName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  latestKind: timeEventKindSchema.nullable(),
  latestEffectiveAt: z.string().nullable(),
  latestLocationName: z.string().nullable(),
  latestSiteName: z.string().nullable(),
  latestSiteCode: z.string().nullable(),
  latestPostName: z.string().nullable(),
  latestEventName: z.string().nullable(),
  latestTimeZone: z.string(),
  firstClockIn: z.string().nullable(),
  lastClockOut: z.string().nullable(),
  eventCount: z.number().int().nonnegative(),
  scheduledShiftCount: z.number().int().nonnegative(),
  scheduledMinutes: z.number().int().nonnegative().optional(),
  scheduledStartsAt: z.string().nullable(),
  scheduledEndsAt: z.string().nullable(),
  scheduledLocationName: z.string().nullable(),
  scheduledSiteName: z.string().nullable(),
  scheduledSiteCode: z.string().nullable(),
  scheduledPostName: z.string().nullable(),
  scheduledEventName: z.string().nullable(),
  scheduledTimeZone: z.string(),
  paidMinutes: z.number().int().nonnegative().default(0),
  breakMinutes: z.number().int().nonnegative().default(0),
  overtimeMinutes: z.number().int().nonnegative().default(0),
  workedSegmentCount: z.number().int().nonnegative().default(0),
  pendingCorrectionCount: z.number().int().nonnegative().default(0),
  incompletePunchCount: z.number().int().nonnegative().optional(),
  activeShift: z.object({
    shiftId: z.string().uuid().nullable(), clockInId: z.string().uuid(),
    clockedInAt: z.string(), scheduledEndsAt: z.string().nullable(),
    timeZone: z.string(), operationalDate: z.string(),
  }).nullable().optional(),
})

const teamAttendanceSummarySchema = z.object({
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  operationalTimeZone: z.literal('America/Denver'),
  rows: z.array(teamAttendanceSummaryRowSchema),
})

const liveTimeRosterRowSchema = z.object({
  employeeId: z.string().uuid(),
  username: z.string(),
  employeeName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  status: z.enum(['working', 'on_break']),
  clockedInAt: z.string(),
  statusSince: z.string(),
  elapsedMinutes: z.number().int().nonnegative(),
  locationName: z.string(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  timeZone: z.string(),
  scheduledEndsAt: z.string().nullable(),
  assignedSupervisor: z.object({
    employeeId: z.string().uuid(),
    name: z.string(),
  }).nullable(),
})

const liveTimeRosterSchema = z.object({
  serverTimestamp: z.string(),
  totalCount: z.number().int().nonnegative(),
  workingCount: z.number().int().nonnegative(),
  breakCount: z.number().int().nonnegative(),
  rows: z.array(liveTimeRosterRowSchema),
})

const teamAttendanceTotalsSchema = z.object({
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  operationalTimeZone: z.literal('America/Denver'),
  rows: z.array(z.object({
    employeeId: z.string().uuid(),
    paidMinutes: z.number().int().nonnegative(),
    breakMinutes: z.number().int().nonnegative(),
    overtimeMinutes: z.number().int().nonnegative(),
    workedSegmentCount: z.number().int().nonnegative(),
    pendingCorrectionCount: z.number().int().nonnegative(),
    incompletePunchCount: z.number().int().nonnegative().optional(),
    activeShift: z.object({
      shiftId: z.string().uuid().nullable(), clockInId: z.string().uuid(),
      clockedInAt: z.string(), scheduledEndsAt: z.string().nullable(),
      timeZone: z.string(), operationalDate: z.string(),
    }).nullable().optional(),
  })),
})

const timekeepingReviewSchema = z.object({
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  operationalTimeZone: z.literal('America/Denver'),
  payrollRules: payrollRulesSchema.optional(),
  summary: z.object({
    rowCount: z.number().int().nonnegative(),
    readyCount: z.number().int().nonnegative(),
    exceptionCount: z.number().int().nonnegative(),
    pendingCorrectionCount: z.number().int().nonnegative(),
    grossMinutes: z.number().int().nonnegative(),
    paidMinutes: z.number().int().nonnegative(),
    regularMinutes: z.number().int().nonnegative().default(0),
    overtimeMinutes: z.number().int().nonnegative().default(0),
    regularCategoryMinutes: z.number().int().nonnegative().optional(),
    epMinutes: z.number().int().nonnegative().optional(),
    truepMinutes: z.number().int().nonnegative().optional(),
    unclassifiedCategoryMinutes: z.number().int().nonnegative().optional(),
    timeOffMinutes: z.number().int().nonnegative().default(0),
    salaryDefaultMinutes: z.number().int().nonnegative().default(0),
  }),
  rows: z.array(timekeepingReviewRowSchema),
  pendingCorrections: z.array(pendingCorrectionSchema),
  exceptionResolutionHistory: z.array(timekeepingExceptionResolutionSchema).optional().default([]),
  reconciliation: payrollReconciliationSchema.optional(),
})

const payrollAssignmentCorrectionResultSchema = z.object({
  occurrenceKey: z.string(),
  originalWeekStartsOn: z.string().nullable(),
  assignedWeekStartsOn: z.string(),
  assignmentStatus: z.literal('corrected'),
  reason: z.string(),
  correctedBy: z.string().uuid(),
  correctedAt: z.string(),
})

const payrollRecalculationResultSchema = z.object({
  dryRun: z.boolean(),
  fromDate: z.string(),
  throughDate: z.string(),
  rowCount: z.number().int().nonnegative(),
  changedCount: z.number().int().nonnegative(),
  unchangedCount: z.number().int().nonnegative(),
  unresolvedCount: z.number().int().nonnegative(),
  lockedSkippedCount: z.number().int().nonnegative(),
  paidMinutes: z.number().int().nonnegative(),
  regularMinutes: z.number().int().nonnegative(),
  overtimeMinutes: z.number().int().nonnegative(),
  policyVersion: z.string(),
  configurationVersion: z.number().int().positive(),
  reconciliationPassed: z.boolean(),
  runId: z.string().uuid(),
  runAt: z.string(),
})

const correctionReviewResultSchema = z.object({
  id: z.string().uuid(),
  timeEventId: z.string().uuid(),
  approved: z.boolean(),
  approvedAt: z.string().nullable(),
  declinedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
})

const payrollExportBatchSchema = z.object({
  id: z.string().uuid(),
  fromDate: z.string(),
  throughDate: z.string(),
  createdAt: z.string(),
  createdBy: z.string().uuid(),
  createdByName: z.string().nullable(),
  rowCount: z.number().int().positive(),
  grossMinutes: z.number().int().nonnegative(),
  paidMinutes: z.number().int().nonnegative(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  note: z.string().min(1),
  duplicate: z.boolean().optional(),
})

const payrollExportDetailSchema = z.object({
  batch: payrollExportBatchSchema,
  exceptionResolutionHistory: z.array(timekeepingExceptionResolutionSchema).optional().default([]),
  rows: z.array(timekeepingReviewRowSchema),
})

const payrollAccountabilityEventSchema = z.object({
  id: z.string().uuid(),
  sourceTable: z.enum(['attendance_accountability_events', 'call_off_reports', 'time_off_requests']),
  eventType: z.enum(['called_in_sick', 'call_off', 'vacation', 'no_call_no_show', 'late_arrival', 'early_departure', 'other']),
  status: z.string(),
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  username: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  operationalDate: z.string(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  timeZone: z.string(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  note: z.string(),
  createdAt: z.string(),
})

const attendanceReportResultSchema = z.object({
  id: z.string().uuid(),
  callOffId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  username: z.string(),
  eventType: z.enum(['called_in_sick', 'call_off']),
  status: z.string(),
  operationalDate: z.string(),
  shiftId: z.string().uuid().nullable(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  timeZone: z.string(),
  siteName: z.string().nullable(),
  siteCode: z.string().nullable(),
  postName: z.string().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  note: z.string(),
  createdAt: z.string(),
  created: z.boolean().optional().default(true),
  alreadyRecorded: z.boolean().optional().default(false),
  dispatchNotified: z.boolean().optional().default(false),
  dispatchError: z.string().nullable().optional(),
})

const attendanceReconciliationDiscrepancySchema = z.enum([
  'call_off_reported',
  'planned_understaffing',
  'understaffed_or_uncovered',
  'missing_recorded_time',
  'scheduled_employee_missing',
  'replacement_or_unplanned_worker',
  'incomplete_punch_sequence',
  'multiple_work_segments',
  'worked_time_variance',
])

const attendanceReconciliationActionSchema = z.enum([
  'confirmed_replacement',
  'confirmed_call_off',
  'confirmed_uncovered',
  'approved_variance',
  'dismissed_false_positive',
  'reopened',
])

const attendanceClientCreditStatusSchema = z.enum([
  'not_required',
  'review_required',
  'approved_credit',
  'no_credit',
])

const attendanceReconciliationPersonSchema = z.object({
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  username: z.string().nullable(),
})

const attendanceReconciliationScheduledEmployeeSchema = attendanceReconciliationPersonSchema.extend({
  assignmentStatus: assignmentStatusSchema,
})

const attendanceReconciliationActualEmployeeSchema = attendanceReconciliationPersonSchema.extend({
  eventCount: z.number().int().nonnegative(),
  segmentCount: z.number().int().nonnegative(),
  sequenceComplete: z.boolean(),
  firstClockIn: z.string().nullable(),
  lastClockOut: z.string().nullable(),
  paidMinutes: z.number().int().nonnegative(),
  breakMinutes: z.number().int().nonnegative(),
  unpaidGapMinutes: z.number().int().nonnegative(),
  eventTimeline: z.array(timekeepingEventTimelineItemSchema),
  workedSegments: z.array(timekeepingWorkedSegmentSchema),
  unpaidGaps: z.array(timekeepingUnpaidGapSchema),
})

const attendanceReconciliationCallOffSchema = z.object({
  id: z.string().uuid(),
  employeeId: z.string().uuid(),
  employeeName: z.string(),
  eventType: z.enum(['called_in_sick', 'call_off', 'no_call_no_show']),
  status: z.string(),
  note: z.string(),
  reportedAt: z.string(),
})

const attendanceReconciliationResolutionSchema = z.object({
  id: z.string().uuid(),
  action: attendanceReconciliationActionSchema,
  clientCreditStatus: attendanceClientCreditStatusSchema,
  reason: z.string(),
  resolvedBy: z.string().uuid(),
  resolvedByName: z.string().nullable(),
  resolvedAt: z.string(),
})

const attendanceReconciliationRowSchema = z.object({
  shiftId: z.string().uuid(),
  scheduleId: z.string().uuid(),
  operationalDate: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  headcountRequired: z.number().int().positive(),
  requiresArmed: z.boolean(),
  scheduledMinutesPerPosition: z.number().int().nonnegative(),
  scheduledCoverageMinutes: z.number().int().nonnegative(),
  actualPaidMinutes: z.number().int().nonnegative(),
  varianceMinutes: z.number().int(),
  scheduledEmployeeCount: z.number().int().nonnegative(),
  actualEmployeeCount: z.number().int().nonnegative(),
  scheduledMissingCount: z.number().int().nonnegative(),
  unexpectedActualCount: z.number().int().nonnegative(),
  siteId: z.string().uuid().nullable(),
  siteCode: z.string().nullable(),
  siteName: z.string().nullable(),
  postId: z.string().uuid().nullable(),
  postName: z.string().nullable(),
  eventId: z.string().uuid().nullable(),
  eventName: z.string().nullable(),
  locationName: z.string(),
  scheduledEmployees: z.array(attendanceReconciliationScheduledEmployeeSchema),
  actualEmployees: z.array(attendanceReconciliationActualEmployeeSchema),
  callOffs: z.array(attendanceReconciliationCallOffSchema),
  discrepancyCodes: z.array(attendanceReconciliationDiscrepancySchema),
  requiresTimeCorrection: z.boolean(),
  occurrenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  reviewStatus: z.union([z.literal('unresolved'), attendanceReconciliationActionSchema]),
  resolution: attendanceReconciliationResolutionSchema.nullable(),
})

const dailyAttendanceReviewSchema = z.object({
  serverTimestamp: z.string(),
  fromDate: z.string(),
  throughDate: z.string(),
  operationalTimeZone: z.literal('America/Denver'),
  graceMinutes: z.number().int().positive(),
  rows: z.array(attendanceReconciliationRowSchema),
  summary: z.object({
    total: z.number().int().nonnegative(),
    unresolved: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
  }),
})

const attendanceReconciliationDecisionResultSchema = z.object({
  id: z.string().uuid(),
  shiftId: z.string().uuid(),
  operationalDate: z.string(),
  occurrenceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  action: attendanceReconciliationActionSchema,
  clientCreditStatus: attendanceClientCreditStatusSchema,
  reason: z.string(),
  resolvedBy: z.string().uuid(),
  resolvedAt: z.string(),
})

export type TimeEventKind = z.infer<typeof timeEventKindSchema>
export type TimekeepingShift = z.infer<typeof timekeepingShiftSchema>
export type TimekeepingEvent = z.infer<typeof timekeepingEventSchema>
export type EarlyClockInBlockedDetails = z.infer<typeof earlyClockInBlockedResponseSchema>
export type SupervisorRecordedTimeEvent = z.infer<typeof supervisorRecordedTimeEventSchema>
export type TimekeepingDashboard = z.infer<typeof timekeepingDashboardSchema>
export type TimekeepingState = 'off_clock' | 'working' | 'on_break'
export type PayrollException = z.infer<typeof payrollExceptionSchema>
export type TimekeepingExceptionDetail = z.infer<typeof timekeepingExceptionDetailSchema>
export type TimekeepingExceptionResolution = z.infer<typeof timekeepingExceptionResolutionSchema>
export type TimekeepingExceptionResolutionAction = z.infer<typeof timekeepingExceptionResolutionActionSchema>
export type TimekeepingReview = z.infer<typeof timekeepingReviewSchema>
export type TimekeepingReviewRow = z.infer<typeof timekeepingReviewRowSchema>
export type PendingCorrection = z.infer<typeof pendingCorrectionSchema>
export type PayrollExportBatch = z.infer<typeof payrollExportBatchSchema>
export type PayrollExportDetail = z.infer<typeof payrollExportDetailSchema>
export type TimeMaintenance = z.infer<typeof timeMaintenanceSchema>
export type TimeMaintenanceEmployee = z.infer<typeof timeMaintenanceEmployeeSchema>
export type TimeMaintenanceEvent = z.infer<typeof timeMaintenanceEventSchema>
export type TimeMaintenanceShiftOption = z.infer<typeof timeMaintenanceShiftOptionSchema>
export type TimeMaintenanceLocationOption = z.infer<typeof timeMaintenanceLocationOptionSchema>
export type TeamAttendanceSummary = z.infer<typeof teamAttendanceSummarySchema>
export type TeamAttendanceSummaryRow = z.infer<typeof teamAttendanceSummaryRowSchema>
export type LiveTimeRoster = z.infer<typeof liveTimeRosterSchema>
export type LiveTimeRosterRow = z.infer<typeof liveTimeRosterRowSchema>
export type PayrollRules = z.infer<typeof payrollRulesSchema>
export type PayrollPeriodContext = z.infer<typeof payrollPeriodContextSchema>
export type PayrollAssignmentCorrectionResult = z.infer<typeof payrollAssignmentCorrectionResultSchema>
export type PayrollRecalculationResult = z.infer<typeof payrollRecalculationResultSchema>
export type PayrollAccountabilityEvent = z.infer<typeof payrollAccountabilityEventSchema>
export type PayrollWeekAllocation = z.infer<typeof payrollWeekAllocationSchema>
export type AttendanceReportResult = z.infer<typeof attendanceReportResultSchema>
export type WorkType = z.infer<typeof workTypeSchema>
export type PayrollCategory = z.infer<typeof payrollCategorySchema>
export type AttendanceReconciliationDiscrepancy = z.infer<typeof attendanceReconciliationDiscrepancySchema>
export type AttendanceReconciliationAction = z.infer<typeof attendanceReconciliationActionSchema>
export type AttendanceClientCreditStatus = z.infer<typeof attendanceClientCreditStatusSchema>
export type AttendanceReconciliationRow = z.infer<typeof attendanceReconciliationRowSchema>
export type DailyAttendanceReview = z.infer<typeof dailyAttendanceReviewSchema>

export interface PayrollEmployeeSummary {
  employeeId: string
  employeeName: string
  username: string
  role: TimekeepingReviewRow['role']
  employmentType: TimekeepingReviewRow['employmentType']
  firstDate: string
  lastDate: string
  workedShiftCount: number
  locationCount: number
  grossMinutes: number
  breakMinutes: number
  paidMinutes: number
  regularCategoryMinutes: number
  epMinutes: number
  truepMinutes: number
  unclassifiedCategoryMinutes: number
  regularMinutes: number
  overtimeMinutes: number
  postMinutes: number
  trainingMinutes: number
  readyCount: number
  exceptionCount: number
  payrollReady: boolean
  notes: string[]
}

export interface OperationalOccurrenceRange {
  fromDate: string
  throughDate: string
}

export interface PayrollCategoryMinuteAllocation {
  regularCategoryMinutes: number
  epMinutes: number
  truepMinutes: number
  unclassifiedCategoryMinutes: number
}

export function payrollCategoryLabel(category: PayrollCategory | null | undefined): string {
  if (category === 'ep') return 'EP'
  if (category === 'truep') return 'TRUEP'
  if (category === 'regular') return 'Regular'
  return 'Legacy / unclassified'
}

export function payrollCategoryAllocation(
  row: Pick<TimekeepingReviewRow, 'rowKind' | 'paidMinutes' | 'payrollCategory' | 'mixedPayrollCategories'>,
): PayrollCategoryMinuteAllocation {
  if (row.rowKind !== 'time_event') {
    return {
      regularCategoryMinutes: 0,
      epMinutes: 0,
      truepMinutes: 0,
      unclassifiedCategoryMinutes: 0,
    }
  }
  if (row.mixedPayrollCategories) {
    return {
      regularCategoryMinutes: 0,
      epMinutes: 0,
      truepMinutes: 0,
      unclassifiedCategoryMinutes: row.paidMinutes,
    }
  }
  return {
    regularCategoryMinutes: row.payrollCategory === 'regular' ? row.paidMinutes : 0,
    epMinutes: row.payrollCategory === 'ep' ? row.paidMinutes : 0,
    truepMinutes: row.payrollCategory === 'truep' ? row.paidMinutes : 0,
    unclassifiedCategoryMinutes: row.payrollCategory ? 0 : row.paidMinutes,
  }
}

export const CLOCK_IN_EARLY_WINDOW_MINUTES = 5
const CLOCK_IN_WINDOW_BEFORE_MS = CLOCK_IN_EARLY_WINDOW_MINUTES * 60 * 1000

export function clockInWindowOpensAt(shift: Pick<TimekeepingShift, 'startsAt'>): string {
  const startTime = new Date(shift.startsAt).getTime()
  if (!Number.isFinite(startTime)) return shift.startsAt
  return new Date(startTime - CLOCK_IN_WINDOW_BEFORE_MS).toISOString()
}

export function minutesUntilClockInOpens(
  shift: Pick<TimekeepingShift, 'startsAt'>,
  serverTimestamp: string,
): number {
  const opensAt = new Date(clockInWindowOpensAt(shift)).getTime()
  const serverTime = new Date(serverTimestamp).getTime()
  if (!Number.isFinite(opensAt) || !Number.isFinite(serverTime)) return 0
  return Math.max(0, Math.ceil((opensAt - serverTime) / 60_000))
}

export function formatClockInWaitDuration(shiftStartsAt: string, serverTimestamp: string): string {
  return formatClockInDurationUntil(shiftStartsAt, serverTimestamp)
}

export function formatClockInDurationUntil(targetTimestamp: string, serverTimestamp: string): string {
  const targetTime = new Date(targetTimestamp).getTime()
  const serverTime = new Date(serverTimestamp).getTime()
  if (!Number.isFinite(targetTime) || !Number.isFinite(serverTime)) return 'a little while'

  const remainingMilliseconds = targetTime - serverTime
  if (remainingMilliseconds > 0 && remainingMilliseconds < 60_000) return 'less than 1 minute'

  const totalMinutes = Math.max(1, Math.ceil(remainingMilliseconds / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const parts: string[] = []
  if (hours) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`)
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`)
  return parts.join(' ')
}

export class EarlyClockInBlockedError extends Error {
  readonly code = 'EARLY_CLOCK_IN_BLOCKED'
  readonly details: EarlyClockInBlockedDetails

  constructor(details: EarlyClockInBlockedDetails) {
    super('Clock-in is not available yet.')
    this.name = 'EarlyClockInBlockedError'
    this.details = details
  }
}

export function isEarlyClockInBlockedError(error: unknown): error is EarlyClockInBlockedError {
  return error instanceof EarlyClockInBlockedError
}

export function parseRecordTimeEventResponse(value: unknown): TimekeepingEvent {
  const blocked = earlyClockInBlockedResponseSchema.safeParse(value)
  if (blocked.success) throw new EarlyClockInBlockedError(blocked.data)
  return parseTimekeepingEvent(value)
}

export interface ClockableShiftChoices {
  shifts: TimekeepingShift[]
  hiddenCount: number
  outsideWindowCount: number
  duplicateCount: number
}

async function authenticatedApiHeaders(): Promise<Headers> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error || !data.session?.access_token) throw new Error('Your secure session is not available.')

  return appendProtectedSessionHeaders({
    authorization: `Bearer ${data.session.access_token}`,
    'content-type': 'application/json',
  })
}

async function parseAttendanceReportResponse(response: Response): Promise<AttendanceReportResult> {
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof payload?.detail === 'string'
      ? payload.detail
      : typeof payload?.error === 'string'
        ? payload.error.replaceAll('_', ' ')
        : 'The attendance report could not be saved.'
    throw new Error(message)
  }
  return attendanceReportResultSchema.parse(payload)
}

export const verifiedTimekeepingBaseline = {
  operationalTimeZone: 'America/Denver',
  punchWindow: 'Assigned shifts open for clock-in five minutes before start and remain available through the scheduled end.',
  guarantees: [
    'Official punch time comes from the secure server.',
    'Device time is stored only as supporting audit evidence.',
    'Punches are append-only, and corrections require a recorded reason.',
    'Employees must complete the active time session before starting another one.',
  ],
} as const

export function parseTimekeepingDashboard(value: unknown): TimekeepingDashboard {
  return timekeepingDashboardSchema.parse(value)
}

export function parseTimekeepingEvent(value: unknown): TimekeepingEvent {
  return timekeepingEventSchema.parse(value)
}

export function parseTimekeepingReview(value: unknown): TimekeepingReview {
  return timekeepingReviewSchema.parse(value)
}

export function parsePayrollWeekAllocation(value: unknown): PayrollWeekAllocation {
  return payrollWeekAllocationSchema.parse(value)
}

export function parseTimeMaintenance(value: unknown): TimeMaintenance {
  return timeMaintenanceSchema.parse(value)
}

export function sortTimeMaintenanceEmployees(
  employees: TimeMaintenanceEmployee[],
): TimeMaintenanceEmployee[] {
  return [...employees].sort((left, right) => (
    left.displayName.localeCompare(right.displayName, 'en-US', { sensitivity: 'base' })
      || left.username.localeCompare(right.username, 'en-US', { sensitivity: 'base' })
  ))
}

export function parseTeamAttendanceSummary(value: unknown): TeamAttendanceSummary {
  return teamAttendanceSummarySchema.parse(value)
}

export function parsePayrollRules(value: unknown): PayrollRules {
  return payrollRulesSchema.parse(value)
}

export function parsePayrollPeriodContext(value: unknown): PayrollPeriodContext {
  return payrollPeriodContextSchema.parse(value)
}

export function parsePayrollExportBatch(value: unknown): PayrollExportBatch {
  return payrollExportBatchSchema.parse(value)
}

export function parsePayrollExportHistory(value: unknown): PayrollExportBatch[] {
  return z.array(payrollExportBatchSchema).parse(value)
}

export function parsePayrollExportDetail(value: unknown): PayrollExportDetail {
  return payrollExportDetailSchema.parse(value)
}

export function activeTimeState(lastEvent: TimekeepingEvent | null): TimekeepingState {
  if (!lastEvent || lastEvent.kind === 'clock_out') return 'off_clock'
  if (lastEvent.kind === 'break_start') return 'on_break'
  return 'working'
}

export function nextTimeEventKinds(state: TimekeepingState): TimeEventKind[] {
  if (state === 'off_clock') return ['clock_in']
  if (state === 'on_break') return ['break_end']
  return ['break_start', 'clock_out']
}

function shiftChoiceKey(shift: TimekeepingShift): string {
  return [
    shift.startsAt,
    shift.endsAt,
    shift.timeZone,
    shift.siteCode ?? '',
    shift.siteName ?? '',
    shift.postName ?? '',
    shift.eventName ?? '',
    shift.locationName ?? '',
    shift.requiresArmed ? 'armed' : 'unarmed',
    shift.isOvertime ? 'ot' : 'standard',
  ].join('|')
}

function isAssignedTimeWindow(shift: TimekeepingShift): boolean {
  return (shift.status === 'assigned' || shift.status === 'confirmed')
    && shift.assignmentType !== 'dispatch_phone_duty'
    && Date.parse(shift.endsAt) > Date.parse(shift.startsAt)
}

function isInsideClockInWindow(shift: TimekeepingShift, serverTimestamp: string): boolean {
  const serverTime = new Date(serverTimestamp).getTime()
  const startTime = new Date(shift.startsAt).getTime()
  const endTime = new Date(shift.endsAt).getTime()
  return isAssignedTimeWindow(shift) && startTime <= serverTime + CLOCK_IN_WINDOW_BEFORE_MS && endTime > serverTime
}

export const SAME_SHIFT_RESUME_WINDOW_MS = 6 * 60 * 60 * 1000

function isInsideSameShiftResumeWindow(
  shift: TimekeepingShift,
  serverTimestamp: string,
  resumeShiftId: string | null,
): boolean {
  if (!resumeShiftId || shift.shiftId !== resumeShiftId || !isAssignedTimeWindow(shift)) return false
  const serverTime = new Date(serverTimestamp).getTime()
  const endTime = new Date(shift.endsAt).getTime()
  if (!Number.isFinite(serverTime) || !Number.isFinite(endTime)) return false
  return serverTime >= endTime && serverTime <= endTime + SAME_SHIFT_RESUME_WINDOW_MS
}

export function nextUpcomingClockInShift(
  shifts: TimekeepingShift[],
  serverTimestamp: string,
): TimekeepingShift | null {
  const serverTime = new Date(serverTimestamp).getTime()
  if (!Number.isFinite(serverTime)) return null
  return [...shifts]
    .filter((shift) => isAssignedTimeWindow(shift) && Date.parse(shift.startsAt) > serverTime + CLOCK_IN_WINDOW_BEFORE_MS)
    .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime())[0] ?? null
}

export function getClockableShiftChoices(
  shifts: TimekeepingShift[],
  serverTimestamp: string,
  resumeShiftId: string | null = null,
): ClockableShiftChoices {
  const current = shifts.filter((shift) => isInsideClockInWindow(shift, serverTimestamp))
  // A previous segment is only an explicit Resume fallback, never a competing new clock-in.
  const insideWindow = current.length ? current : shifts.filter(
    (shift) => isInsideSameShiftResumeWindow(shift, serverTimestamp, resumeShiftId),
  )
  const outsideWindowCount = shifts.length - insideWindow.length
  const seen = new Set<string>()
  const deduped: TimekeepingShift[] = []

  for (const shift of [...insideWindow].sort((left, right) => {
    const leftStart = new Date(left.startsAt).getTime()
    const rightStart = new Date(right.startsAt).getTime()
    if (leftStart !== rightStart) return leftStart - rightStart
    return new Date(left.endsAt).getTime() - new Date(right.endsAt).getTime()
  })) {
    const key = shiftChoiceKey(shift)
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(shift)
  }

  const duplicateCount = insideWindow.length - deduped.length
  return {
    shifts: deduped,
    hiddenCount: outsideWindowCount + duplicateCount,
    outsideWindowCount,
    duplicateCount,
  }
}

/** Keep all self-service clock controls on the same trusted dashboard snapshot.
 * Upcoming assignments (also used for call-offs) are information, not punch targets. */
export function selfClockInPlan(
  dashboard: Pick<TimekeepingDashboard, 'eligibleShifts' | 'lastEvent' | 'serverTimestamp'>,
  requestedShiftId: string | null = null,
) {
  const { eligibleShifts, lastEvent, serverTimestamp } = dashboard
  const offClock = activeTimeState(lastEvent) === 'off_clock'
  const priorId = lastEvent?.kind === 'clock_out' && !lastEvent.voided ? lastEvent.shiftId : null
  const choices = getClockableShiftChoices(offClock ? eligibleShifts : [], serverTimestamp, priorId)
  const target = choices.shifts.length === 1
    ? choices.shifts[0]
    : choices.shifts.find((shift) => shift.shiftId === requestedShiftId) ?? null
  const resume = Boolean(target && target.shiftId === priorId)
  const previousSegment = resume && target && !isInsideClockInWindow(target, serverTimestamp) ? target : null
  const missing = offClock && (!choices.shifts.length || previousSegment !== null)
  // A shift may still be resumable while the next shift is not yet open.
  // Show that next shift as information only, never as a selectable target.
  const upcoming = offClock ? nextUpcomingClockInShift(eligibleShifts, serverTimestamp) : null
  return { choices, target, resume, previousSegment, missing, upcoming }
}

export function applyRecordedTimeEventToDashboard(
  dashboard: TimekeepingDashboard,
  event: TimekeepingEvent,
): TimekeepingDashboard {
  const recordedEvent: TimekeepingEvent = {
    ...event,
    voided: event.voided ?? false,
  }
  const recentEvents = [
    recordedEvent,
    ...dashboard.recentEvents.filter((recentEvent) => recentEvent.id !== recordedEvent.id),
  ].slice(0, 10)

  return {
    ...dashboard,
    lastEvent: recordedEvent,
    recentEvents,
    serverTimestamp: recordedEvent.effectiveAt ?? recordedEvent.recordedAt,
  }
}

function requestKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function optionTextKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}

function optionDateKey(value: string, timeZone: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).format(date)
}

function shiftOptionIdentity(option: TimeMaintenanceShiftOption): string {
  const dateKey = optionDateKey(option.startsAt, option.timeZone)
  const siteKey = optionTextKey(option.siteCode || option.siteName || option.locationName)
  const postKey = optionTextKey(option.postName)
  const eventKey = optionTextKey(option.eventName)
  const locationKey = optionTextKey(option.locationName)
  const kind = option.eventName ? 'event' : 'post'

  return [
    dateKey,
    kind,
    siteKey,
    postKey,
    eventKey,
    locationKey,
    option.requiresArmed ? 'armed' : 'unarmed',
  ].join('|')
}

function shiftOptionRank(option: TimeMaintenanceShiftOption): number {
  let rank = 0
  if (option.scheduleStatus === 'published') rank -= 100_000
  if (option.selectedEmployeeAssigned) rank -= 10_000
  rank -= option.scheduleRevision * 100
  return rank
}

export function dedupeTimeMaintenanceShiftOptions(options: TimeMaintenanceShiftOption[]): TimeMaintenanceShiftOption[] {
  const selected = new Map<string, TimeMaintenanceShiftOption>()

  for (const option of options) {
    const key = shiftOptionIdentity(option)
    const existing = selected.get(key)
    if (!existing) {
      selected.set(key, option)
      continue
    }

    const rankDiff = shiftOptionRank(option) - shiftOptionRank(existing)
    if (rankDiff < 0 || (rankDiff === 0 && option.startsAt.localeCompare(existing.startsAt) < 0)) {
      selected.set(key, option)
    }
  }

  return [...selected.values()].sort((left, right) => {
    const leftDate = optionDateKey(left.startsAt, left.timeZone)
    const rightDate = optionDateKey(right.startsAt, right.timeZone)
    if (leftDate !== rightDate) return leftDate.localeCompare(rightDate)
    const leftName = [left.siteCode, left.siteName, left.postName ?? left.eventName, left.locationName].filter(Boolean).join(' ')
    const rightName = [right.siteCode, right.siteName, right.postName ?? right.eventName, right.locationName].filter(Boolean).join(' ')
    const nameCompare = leftName.localeCompare(rightName, undefined, { sensitivity: 'base' })
    if (nameCompare !== 0) return nameCompare
    return left.startsAt.localeCompare(right.startsAt)
  })
}

export function shiftOptionsForOperationalDate(
  options: TimeMaintenanceShiftOption[],
  operationalDate: string,
): TimeMaintenanceShiftOption[] {
  return options.filter((option) => option.operationalDate === operationalDate)
}

export async function getTimekeepingDashboard(operationalDate?: string): Promise<TimekeepingDashboard> {
  const { data, error } = await getSupabaseClient().rpc('get_timekeeping_dashboard', {
    target_operational_date: operationalDate ?? null,
  })
  if (error) throw new Error('Timekeeping could not be loaded for this account.')
  return parseTimekeepingDashboard(data)
}

export async function recordTimeEvent(input: {
  kind: TimeEventKind
  shiftId?: string | null
  idempotencyKey?: string
}): Promise<TimekeepingEvent> {
  const { data, error } = await getSupabaseClient().rpc('record_time_event', {
    target_kind: input.kind,
    target_shift_id: input.shiftId ?? null,
    target_client_recorded_at: new Date().toISOString(),
    target_idempotency_key: input.idempotencyKey ?? requestKey(),
  })
  if (error) throw new Error(error.message || 'The time event could not be recorded.')
  return parseRecordTimeEventResponse(data)
}

export async function requestTimeEventCorrection(input: {
  timeEventId: string
  replacementTime?: string | null
  voided?: boolean
  reason: string
}): Promise<z.infer<typeof correctionResultSchema>> {
  const { data, error } = await getSupabaseClient().rpc('request_time_event_correction', {
    target_time_event_id: input.timeEventId,
    target_replacement_time: input.replacementTime ?? null,
    target_voided: input.voided ?? false,
    target_reason: input.reason,
  })
  if (error) throw new Error(error.message || 'The time correction could not be requested.')
  return correctionResultSchema.parse(data)
}

export async function getTrainingPayrollPreview(input: { fromDate: string; throughDate: string }): Promise<TimekeepingReview> {
  const { data, error } = await supabaseWithIdentityVerification(() => getSupabaseClient().rpc('preview_training_payroll', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  }), 'general')
  if (error) throw Object.assign(new Error(error.message || 'Test preview unavailable.'), { code: error.code })
  return normalizeTimekeepingReview(data)
}

export async function getTimekeepingReview(input: {
  fromDate: string
  throughDate: string
}): Promise<TimekeepingReview> {
  if (!validTimeReviewPeriod(input.fromDate, input.throughDate)) {
    throw new RangeError('Choose a valid date range of up to 46 days.')
  }
  const reviewResult = await supabaseWithIdentityVerification(() => getSupabaseClient().rpc('get_timekeeping_review_v2', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  }), 'general')
  const { data, error } = reviewResult
  if (error) {
    throw Object.assign(
      new Error(error.message || 'Supervisor time review could not be loaded.'),
      { code: error.code, status: reviewResult.status },
    )
  }
  return normalizeTimekeepingReview(data)
}

function normalizeTimekeepingReview(data: unknown): TimekeepingReview {
  const review = parseTimekeepingReview(data)

  return {
    ...review,
    rows: review.rows.map((row) => {
      const isWorkedTime = row.rowKind === 'time_event'
      const payrollCategoryResolved = !isWorkedTime
        || row.payrollCategoryResolved !== false
      const livePayrollCategory = !isWorkedTime
        ? null
        : payrollCategoryResolved
        ? row.payrollCategory ?? 'regular'
        : null
      return {
        ...row,
        mixedPayrollCategories: row.mixedPayrollCategories ?? false,
        payrollNotes: scopedPayrollNotes(row),
        payrollCategory: livePayrollCategory,
        payrollCategoryLabel: !isWorkedTime
          ? row.payrollCategoryLabel ?? 'Not applicable'
          : payrollCategoryResolved
          ? (row.payrollCategory ? row.payrollCategoryLabel : null)
            ?? payrollCategoryLabel(livePayrollCategory)
          : row.payrollCategoryLabel ?? payrollCategoryLabel(null),
        payrollCategoryResolved,
      }
    }),
  }
}

export async function getPendingTimeEventCorrections(input: {
  fromDate: string
  throughDate: string
  training?: boolean
}): Promise<PendingCorrection[]> {
  const { data, error } = await getSupabaseClient().rpc(input.training ? 'get_training_pending_time_event_corrections' : 'get_pending_time_event_corrections', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  })
  if (error) throw new Error(error.message || 'Pending punch correction requests could not be loaded.')
  return z.array(pendingCorrectionSchema).parse(data)
}

export async function correctTimeRecordWorkType(input: {
  timeEventId: string
  workType: WorkType
  reason: string
}): Promise<z.infer<typeof workTypeCorrectionResultSchema>> {
  const { data, error } = await getSupabaseClient().rpc('correct_time_event_work_type', {
    target_reason: input.reason,
    target_time_event_id: input.timeEventId,
    target_work_type: input.workType,
  })
  if (error) throw new Error(error.message || 'The work classification could not be corrected.')
  return workTypeCorrectionResultSchema.parse(data)
}

export async function correctTimeRecordPayrollCategory(input: {
  timeEventId: string
  payrollCategory: PayrollCategory
  reason: string
}): Promise<z.infer<typeof payrollCategoryCorrectionResultSchema>> {
  const { data, error } = await getSupabaseClient().rpc('correct_time_event_payroll_category', {
    target_payroll_category: input.payrollCategory,
    target_reason: input.reason,
    target_time_event_id: input.timeEventId,
  })
  if (error) throw new Error(error.message || 'The payroll category could not be corrected.')
  return payrollCategoryCorrectionResultSchema.parse(data)
}

export async function getLiveTimeRoster(): Promise<LiveTimeRoster> {
  const { data, error } = await getSupabaseClient().rpc('get_live_time_roster')
  if (error) throw new Error(error.message || 'The current clocked-in roster could not be loaded.')
  return liveTimeRosterSchema.parse(data)
}

export async function getTeamAttendanceSummary(input: {
  fromDate: string
  throughDate: string
}): Promise<TeamAttendanceSummary> {
  const parameters = {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  }
  const [summaryResult, totalsResult] = await Promise.all([
    getSupabaseClient().rpc('get_team_attendance_summary', parameters),
    getSupabaseClient().rpc('get_team_attendance_totals', parameters),
  ])
  if (summaryResult.error) throw new Error(summaryResult.error.message || 'Team Attendance could not be loaded.')
  if (totalsResult.error) throw new Error(totalsResult.error.message || 'Team Attendance totals could not be loaded.')

  const summary = parseTeamAttendanceSummary(summaryResult.data)
  const totals = teamAttendanceTotalsSchema.parse(totalsResult.data)
  const totalsByEmployee = new Map(totals.rows.map((row) => [row.employeeId, row]))

  return {
    ...summary,
    rows: summary.rows.map((row) => ({
      ...row,
      ...totalsByEmployee.get(row.employeeId),
    })),
  }
}

function summarizeTimekeepingRows(rows: TimekeepingReviewRow[], pendingCorrections: PendingCorrection[]): TimekeepingReview['summary'] {
  return rows.reduce<TimekeepingReview['summary']>((summary, row) => {
    summary.rowCount += 1
    if (row.payrollReady && !row.mixedPayrollCategories) summary.readyCount += 1
    else summary.exceptionCount += 1
    summary.grossMinutes += row.grossMinutes
    summary.paidMinutes += row.paidMinutes
    const categoryMinutes = payrollCategoryAllocation(row)
    summary.regularCategoryMinutes = (summary.regularCategoryMinutes ?? 0) + categoryMinutes.regularCategoryMinutes
    summary.epMinutes = (summary.epMinutes ?? 0) + categoryMinutes.epMinutes
    summary.truepMinutes = (summary.truepMinutes ?? 0) + categoryMinutes.truepMinutes
    summary.unclassifiedCategoryMinutes = (summary.unclassifiedCategoryMinutes ?? 0) + categoryMinutes.unclassifiedCategoryMinutes
    summary.regularMinutes += row.regularMinutes
    summary.overtimeMinutes += row.overtimeMinutes
    summary.timeOffMinutes += row.timeOffMinutes
    summary.salaryDefaultMinutes += row.salaryDefaultMinutes
    return summary
  }, {
    exceptionCount: 0,
    grossMinutes: 0,
    epMinutes: 0,
    unclassifiedCategoryMinutes: 0,
    overtimeMinutes: 0,
    paidMinutes: 0,
    pendingCorrectionCount: pendingCorrections.length,
    readyCount: 0,
    regularCategoryMinutes: 0,
    regularMinutes: 0,
    rowCount: 0,
    salaryDefaultMinutes: 0,
    timeOffMinutes: 0,
    truepMinutes: 0,
  })
}

export async function getOwnTimekeepingReview(input: {
  employeeId: string
  fromDate: string
  throughDate: string
}): Promise<TimekeepingReview> {
  const { data, error } = await getSupabaseClient().rpc('get_my_timekeeping_review', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  })
  if (error) {
    throw Object.assign(
      new Error(error.message || 'Your time review could not be loaded.'),
      { code: error.code },
    )
  }
  const review = normalizeTimekeepingReview(data)
  const rows = review.rows.filter((row) => row.employeeId === input.employeeId)
  const pendingCorrections = review.pendingCorrections.filter((correction) => correction.employeeId === input.employeeId)

  return {
    ...review,
    pendingCorrections,
    rows,
    summary: summarizeTimekeepingRows(rows, pendingCorrections),
  }
}

export async function getPayrollRules(): Promise<PayrollRules> {
  const { data, error } = await getSupabaseClient().rpc('get_payroll_rules')
  if (error) throw new Error(error.message || 'Payroll rules could not be loaded. MFA is required.')
  return parsePayrollRules(data)
}

export async function getPayrollPeriodContext(): Promise<PayrollPeriodContext> {
  const { data, error } = await getSupabaseClient().rpc('get_payroll_period_context')
  if (error) throw new Error(error.message || 'The current payroll period could not be loaded.')
  return parsePayrollPeriodContext(data)
}

export async function correctPayrollBatchAssignment(input: {
  occurrenceKey: string
  occurrenceFingerprint: string
  employeeId: string
  shiftId: string | null
  firstClockIn: string | null
  originalWeekStartsOn: string | null
  assignedWeekStartsOn: string
  reason: string
}): Promise<PayrollAssignmentCorrectionResult> {
  const { data, error } = await getSupabaseClient().rpc('correct_payroll_batch_assignment', {
    target_assigned_week_start: input.assignedWeekStartsOn,
    target_employee_id: input.employeeId,
    target_first_clock_in: input.firstClockIn,
    target_occurrence_fingerprint: input.occurrenceFingerprint,
    target_occurrence_key: input.occurrenceKey,
    target_original_week_start: input.originalWeekStartsOn,
    target_reason: input.reason,
    target_shift_id: input.shiftId,
  })
  if (error) throw new Error(error.message || 'The payroll batch assignment could not be corrected.')
  return payrollAssignmentCorrectionResultSchema.parse(data)
}

export async function recalculateOpenPayrollBatchAssignments(input: {
  fromDate: string
  throughDate: string
  dryRun?: boolean
}): Promise<PayrollRecalculationResult> {
  const { data, error } = await getSupabaseClient().rpc('recalculate_open_payroll_batch_assignments', {
    target_dry_run: input.dryRun ?? true,
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  })
  if (error) throw new Error(error.message || 'Open payroll assignments could not be recalculated.')
  return payrollRecalculationResultSchema.parse(data)
}

export async function getPayrollAccountabilityEvents(input: {
  fromDate: string
  throughDate: string
}): Promise<PayrollAccountabilityEvent[]> {
  const { data, error } = await getSupabaseClient().rpc('get_payroll_accountability_events', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  })
  if (error) throw new Error(error.message || 'Payroll accountability events could not be loaded.')
  return z.array(payrollAccountabilityEventSchema).parse(data)
}

export async function getDailyAttendanceReview(input: {
  fromDate: string
  throughDate: string
  includeResolved?: boolean
}): Promise<DailyAttendanceReview> {
  const { data, error } = await getSupabaseClient().rpc('get_daily_attendance_review', {
    target_from_date: input.fromDate,
    target_include_resolved: input.includeResolved ?? false,
    target_through_date: input.throughDate,
  })
  if (error) throw new Error(error.message || 'Daily Attendance Review could not be loaded. MFA is required.')
  return dailyAttendanceReviewSchema.parse(data)
}

export async function resolveDailyAttendanceReview(input: {
  shiftId: string
  occurrenceFingerprint: string
  action: AttendanceReconciliationAction
  clientCreditStatus: AttendanceClientCreditStatus
  reason: string
}): Promise<z.infer<typeof attendanceReconciliationDecisionResultSchema>> {
  const { data, error } = await getSupabaseClient().rpc('resolve_daily_attendance_review', {
    target_action: input.action,
    target_client_credit_status: input.clientCreditStatus,
    target_occurrence_fingerprint: input.occurrenceFingerprint,
    target_reason: input.reason,
    target_shift_id: input.shiftId,
  })
  if (error) throw new Error(error.message || 'The attendance review decision could not be saved.')
  return attendanceReconciliationDecisionResultSchema.parse(data)
}

export async function reportAttendanceIssue(input: {
  eventType: 'called_in_sick' | 'call_off'
  note: string
  operationalDate?: string | null
  shiftId?: string | null
}): Promise<AttendanceReportResult> {
  const response = await fetchWithIdentityVerification(async () => fetch('/api/v1/time/attendance/report', {
    body: JSON.stringify({
      eventType: input.eventType,
      note: input.note,
      operationalDate: input.operationalDate ?? null,
      shiftId: input.shiftId ?? null,
    }),
    headers: await authenticatedApiHeaders(),
    method: 'POST',
  }))
  return parseAttendanceReportResponse(response)
}

export async function getTimeMaintenance(input: {
  fromDate: string
  throughDate: string
  employeeId?: string | null
}): Promise<TimeMaintenance> {
  const client = getSupabaseClient()
  const [maintenanceResult, workTypeResult, payrollCategoryResult] = await Promise.all([
    client.rpc('get_time_maintenance', {
      target_employee_id: input.employeeId ?? null,
      target_from_date: input.fromDate,
      target_through_date: input.throughDate,
    }),
    client.rpc('get_time_work_type_map', {
      target_from_date: input.fromDate,
      target_through_date: input.throughDate,
    }),
    client.rpc('get_time_payroll_category_map', {
      target_from_date: input.fromDate,
      target_through_date: input.throughDate,
    }),
  ])
  if (maintenanceResult.error) throw new Error(maintenanceResult.error.message || 'Time maintenance could not be loaded. MFA is required.')
  if (workTypeResult.error) throw new Error(workTypeResult.error.message || 'Work classifications could not be loaded.')
  if (payrollCategoryResult.error) throw new Error(payrollCategoryResult.error.message || 'Payroll categories could not be loaded.')

  let maintenance: TimeMaintenance
  try {
    maintenance = parseTimeMaintenance(maintenanceResult.data)
  } catch {
    throw new Error('Time maintenance returned an unreadable record. Refresh the page. If the issue continues, contact an administrator.')
  }
  const workTypes = z.array(timeWorkTypeMapItemSchema).parse(workTypeResult.data ?? [])
  const payrollCategories = z.array(timePayrollCategoryMapItemSchema).parse(payrollCategoryResult.data ?? [])
  const workTypeByOccurrence = new Map(workTypes.map((item) => [
    `${item.employeeId}|${item.shiftId ?? ''}|${item.operationalDate}`,
    item,
  ]))
  const payrollCategoryByEventId = new Map(payrollCategories.flatMap((item) =>
    item.eventIds.map((eventId) => [eventId, item] as const)))
  const payrollCategoryByLegacyOccurrence = new Map(payrollCategories
    .filter((item) => !item.payrollOccurrenceKey && item.eventIds.length === 0)
    .map((item) => [
      `${item.employeeId}|${item.shiftId ?? ''}|${item.operationalDate}`,
      item,
    ]))
  const denverDate = (timestamp: string) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'America/Denver',
      year: 'numeric',
    }).formatToParts(new Date(timestamp))
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    return `${values.year}-${values.month}-${values.day}`
  }

  return {
    ...maintenance,
    events: maintenance.events.map((event) => {
      const mapped = workTypeByOccurrence.get(`${event.employeeId}|${event.shiftId ?? ''}|${denverDate(event.effectiveAt)}`)
      const payrollCategory = payrollCategoryByEventId.get(event.id)
        ?? payrollCategoryByLegacyOccurrence.get(`${event.employeeId}|${event.shiftId ?? ''}|${event.operationalDate}`)
      return {
        ...event,
        ...(mapped ? { payCode: mapped.payCode, workType: mapped.workType, workTypeLabel: mapped.label } : {}),
        ...(payrollCategory ? {
          payrollCategory: payrollCategory.payrollCategory,
          payrollCategoryLabel: payrollCategory.payrollCategoryLabel,
        } : {}),
      }
    }),
  }
}

export async function getTimeMaintenanceShiftOptions(input: {
  fromDate: string
  throughDate: string
  employeeId?: string | null
}): Promise<TimeMaintenanceShiftOption[]> {
  const { data, error } = await getSupabaseClient().rpc('get_time_maintenance_shift_options', {
    target_employee_id: input.employeeId ?? null,
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
  })
  if (error) throw new Error(error.message || 'Site/Post shift options could not be loaded. MFA is required.')
  return dedupeTimeMaintenanceShiftOptions(z.array(timeMaintenanceShiftOptionSchema).parse(data))
}

export async function getTimeMaintenanceLocationOptions(): Promise<TimeMaintenanceLocationOption[]> {
  const { data, error } = await getSupabaseClient().rpc('get_time_maintenance_location_options')
  if (error) throw new Error(error.message || 'Active Site/Post options could not be loaded. MFA is required.')
  return z.array(timeMaintenanceLocationOptionSchema).parse(data)
}

export async function reviewTimeEventCorrection(input: {
  correctionId: string
  training?: boolean
  approved: boolean
  note: string | null
}): Promise<z.infer<typeof correctionReviewResultSchema>> {
  const { data, error } = await getSupabaseClient().rpc('review_time_event_correction', {
    ...(input.training ? { target_training: true } : {}),
    target_correction_id: input.correctionId,
    target_approved: input.approved,
    target_decision_note: input.note,
  })
  if (error) {
    if (input.approved && /^This punch already exists or overlaps other time\.(?: Refresh the timecard and correct the existing punch\.)?$/.test(error.message)) {
      throw new Error('This punch already exists or overlaps other time. Review the punches immediately before and after it, including seconds. Do not retry the same change. If more than one punch is wrong, have an authorized time manager correct the entire shift in Team Attendance.')
    }
    throw new Error(error.message || 'The correction decision could not be recorded.')
  }
  return correctionReviewResultSchema.parse(data)
}

export async function resolveTimekeepingException(input: {
  employeeId: string
  shiftId: string | null
  operationalDate: string
  exceptionCode: PayrollException
  occurrenceFingerprint: string
  action: TimekeepingExceptionResolutionAction
  reason: string
}): Promise<TimekeepingExceptionResolution> {
  const { data, error } = await getSupabaseClient().rpc('resolve_timekeeping_exception', {
    target_action: input.action,
    target_employee_id: input.employeeId,
    target_exception_code: input.exceptionCode,
    target_occurrence_fingerprint: input.occurrenceFingerprint,
    target_operational_date: input.operationalDate,
    target_reason: input.reason,
    target_shift_id: input.shiftId,
  })
  if (error) throw new Error(error.message || 'The payroll exception decision could not be saved.')
  return timekeepingExceptionResolutionSchema.parse(data)
}

export async function supervisorRecordTimeEvent(input: {
  employeeId: string
  kind: TimeEventKind
  effectiveAt: string
  shiftId?: string | null
  locationName?: string | null
  timeZone?: string | null
  reason: string
}): Promise<SupervisorRecordedTimeEvent> {
  const { data, error } = await getSupabaseClient().rpc('supervisor_record_time_event_with_location', {
    target_effective_at: input.effectiveAt,
    target_employee_id: input.employeeId,
    target_idempotency_key: requestKey(),
    target_kind: input.kind,
    target_location_name: input.locationName ?? null,
    target_reason: input.reason,
    target_shift_id: input.shiftId ?? null,
    target_time_zone: input.timeZone ?? 'America/Denver',
  })
  if (error) throw new Error(error.message || 'The time event could not be added.')
  return supervisorRecordedTimeEventSchema.parse(data)
}

export async function supervisorCorrectTimeEvent(input: {
  timeEventId: string
  expectedAt?: string
  expectedKind?: TimeEventKind
  replacementTime?: string | null
  replacementKind?: TimeEventKind | null
  voided?: boolean
  reason: string
}): Promise<z.infer<typeof correctionResultSchema>> {
  const params = {
    target_reason: input.reason,
    target_replacement_kind: input.replacementKind ?? null,
    target_replacement_time: input.replacementTime ?? null,
    target_time_event_id: input.timeEventId,
    target_voided: input.voided ?? false,
  }
  const { data, error } = input.expectedAt && input.expectedKind
    ? await getSupabaseClient().rpc('supervisor_correct_time_event_checked', {
        ...params, target_expected_time: input.expectedAt, target_expected_kind: input.expectedKind,
      })
    : await getSupabaseClient().rpc('supervisor_correct_time_event_details', params)
  if (error) throw new Error(error.message || 'The time event could not be corrected.')
  return correctionResultSchema.parse(data)
}

type TimecardRepair = {
  eventId: string
  expectedShiftId: string | null
  expectedAt: string
  newAt?: string | null
  reason: string
}

function repairParams(input: TimecardRepair) {
  return {
    target_event_id: input.eventId,
    target_expected_at: input.expectedAt,
    target_expected_shift_id: input.expectedShiftId,
    target_new_at: input.newAt ?? null,
    target_reason: input.reason,
  }
}

export async function reconcileTimecardPunch(input: TimecardRepair & { shiftId: string; expectedKind: TimeEventKind }) {
  const { data, error } = await getSupabaseClient().rpc('reconcile_timecard_punch', {
    ...repairParams(input), target_shift_id: input.shiftId, target_expected_kind: input.expectedKind,
  })
  if (error || data !== true) throw new Error(error?.message || 'The punch could not be linked.')
  return true
}

export async function restoreTimecardPunch(input: TimecardRepair) {
  const { data, error } = await getSupabaseClient().rpc('restore_timecard_punch', repairParams(input))
  if (error || data !== true) throw new Error(error?.message || 'The punch could not be restored.')
  return true
}

export async function supervisorUpdateTimeEventLocation(input: {
  timeEventId: string
  locationName: string
  timeZone?: string | null
  reason: string
}): Promise<{
  id: string
  timeEventId: string
  locationName: string
  timeZone: string
  reason: string
}> {
  const { data, error } = await getSupabaseClient().rpc('supervisor_update_time_event_location', {
    target_location_name: input.locationName,
    target_reason: input.reason,
    target_time_event_id: input.timeEventId,
    target_time_zone: input.timeZone ?? 'America/Denver',
  })
  if (error) throw new Error(error.message || 'The punch location could not be updated.')
  return z.object({
    id: z.string().uuid(),
    timeEventId: z.string().uuid(),
    locationName: z.string(),
    timeZone: z.string(),
    reason: z.string(),
  }).parse(data)
}

export async function supervisorUpdateTimeEventSitePost(input: {
  timeEventId: string
  shiftId: string
  reason: string
}): Promise<{
  timeEventId: string
  shiftId: string
  affectedEventCount: number
  locationName: string
  siteName: string | null
  siteCode: string | null
  postName: string | null
  eventName: string | null
  reason: string
}> {
  const { data, error } = await getSupabaseClient().rpc('supervisor_update_time_event_site_post', {
    target_reason: input.reason,
    target_shift_id: input.shiftId,
    target_time_event_id: input.timeEventId,
  })
  if (error) throw new Error(error.message || 'The punch Site/Post could not be updated.')
  return z.object({
    affectedEventCount: z.number().int().positive(),
    eventName: z.string().nullable(),
    locationName: z.string(),
    postName: z.string().nullable(),
    reason: z.string(),
    shiftId: z.string().uuid(),
    siteCode: z.string().nullable(),
    siteName: z.string().nullable(),
    timeEventId: z.string().uuid(),
  }).parse(data)
}

export async function createPayrollExportBatch(input: {
  fromDate: string
  throughDate: string
  note: string
}): Promise<PayrollExportBatch> {
  const { data, error } = await getSupabaseClient().rpc('create_payroll_export_batch', {
    target_from_date: input.fromDate,
    target_through_date: input.throughDate,
    target_note: input.note,
  })
  if (error) throw new Error(error.message || 'Payroll export could not be locked.')
  return parsePayrollExportBatch(data)
}

export async function getPayrollExportHistory(limit = 20): Promise<PayrollExportBatch[]> {
  const { data, error } = await getSupabaseClient().rpc('get_payroll_export_history', {
    target_limit: limit,
  })
  if (error) throw new Error('Payroll export history could not be loaded. MFA is required.')
  return parsePayrollExportHistory(data)
}

export async function getPayrollExportBatchDetail(batchId: string): Promise<PayrollExportDetail> {
  const { data, error } = await getSupabaseClient().rpc('get_payroll_export_batch_detail', {
    target_batch_id: batchId,
  })
  if (error) throw new Error(error.message || 'Locked payroll export could not be loaded.')
  return parsePayrollExportDetail(data)
}

export function payrollHours(minutes: number): string {
  return (minutes / 60).toFixed(2)
}

function payrollDate(value: string | null | undefined): string {
  if (!value) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return value
  return `${match[2]}/${match[3]}/${match[1]}`
}

function payrollDateTime(value: string | null | undefined, timeZone: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const civilian = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).format(date)
  const military = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone,
  }).format(date)
  return `${civilian} (${military})`
}

function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value)
  const text = /^[=+\-@]/.test(raw.trimStart()) ? `'${raw}` : raw
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function payrollLocationKey(row: TimekeepingReviewRow): string {
  return [
    row.siteCode,
    row.siteName,
    row.postName ?? row.eventName,
    row.locationName,
  ].filter(Boolean).join('|') || row.locationName
}

function payrollLocationLabel(row: TimekeepingReviewRow): string {
  return [
    row.siteCode,
    row.siteName,
    row.postName ?? row.eventName,
  ].filter(Boolean).join(' / ') || row.locationName
}

export function payrollWorkedRows(rows: TimekeepingReviewRow[]): TimekeepingReviewRow[] {
  return rows.filter((row) => row.rowKind === 'time_event')
}

export function payrollExportRows(rows: TimekeepingReviewRow[]): TimekeepingReviewRow[] {
  return payrollWorkedRows(rows).filter((row) =>
    Boolean(row.firstClockIn)
    && Boolean(row.lastClockOut)
    && row.payrollReady
    && !hasPunchConflict(row)
    && row.exceptionCodes.length === 0
    && !row.mixedPayrollCategories
    && row.paidMinutes > 0,
  )
}

export function summarizePayrollRowsByEmployee(rows: TimekeepingReviewRow[]): PayrollEmployeeSummary[] {
  return summarizeWorkedRowsByEmployee(payrollWorkedRows(rows), (row) => ({
    breakMinutes: row.breakMinutes,
    grossMinutes: row.grossMinutes,
    overtimeMinutes: row.overtimeMinutes,
    paidMinutes: row.paidMinutes,
    regularMinutes: row.regularMinutes,
    categoryMinutes: payrollCategoryAllocation(row),
    workedShiftCount: 1,
  }))
}

/**
 * Summarizes complete canonical timecard occurrences by their operational
 * workday. Payroll review rows can carry only the allocation slice that falls
 * inside the selected payroll range; the occurrence fields retain the whole
 * overnight timecard. Time Maintenance uses this view so a next-day clock-out
 * is not cut off at midnight and an inbound slice from the prior workday is not
 * counted as a new occurrence in the selected operational range.
 */
export function summarizeOperationalRowsByEmployee(
  rows: TimekeepingReviewRow[],
  range: OperationalOccurrenceRange,
): PayrollEmployeeSummary[] {
  const occurrenceRows: TimekeepingReviewRow[] = []
  const keyedOccurrenceIndexes = new Map<string, number>()

  for (const row of payrollWorkedRows(rows)) {
    if (row.operationalDate < range.fromDate || row.operationalDate > range.throughDate) continue

    const occurrenceKey = row.payrollOccurrenceKey.trim()
    if (!occurrenceKey) {
      occurrenceRows.push(row)
      continue
    }

    const existingIndex = keyedOccurrenceIndexes.get(occurrenceKey)
    if (existingIndex === undefined) {
      keyedOccurrenceIndexes.set(occurrenceKey, occurrenceRows.length)
      occurrenceRows.push(row)
      continue
    }

    // Prefer the representation that carries canonical occurrence totals if a
    // legacy payload repeats one occurrence as multiple allocation rows.
    if (
      occurrenceRows[existingIndex]?.occurrencePaidMinutes === undefined
      && row.occurrencePaidMinutes !== undefined
    ) {
      occurrenceRows[existingIndex] = row
    }
  }

  return summarizeWorkedRowsByEmployee(occurrenceRows, (row) => {
    const paidMinutes = row.occurrencePaidMinutes ?? row.paidMinutes
    const hasOccurrenceCategoryTotals = row.occurrenceRegularCategoryMinutes !== undefined
      && row.occurrenceEpMinutes !== undefined
      && row.occurrenceTruepMinutes !== undefined
      && row.occurrenceUnclassifiedCategoryMinutes !== undefined
    const categoryMinutes = hasOccurrenceCategoryTotals
      ? {
          epMinutes: row.occurrenceEpMinutes ?? 0,
          regularCategoryMinutes: row.occurrenceRegularCategoryMinutes ?? 0,
          truepMinutes: row.occurrenceTruepMinutes ?? 0,
          unclassifiedCategoryMinutes: row.occurrenceUnclassifiedCategoryMinutes ?? 0,
        }
      : payrollCategoryAllocation({
          mixedPayrollCategories: row.mixedPayrollCategories,
          paidMinutes,
          payrollCategory: row.payrollCategory,
          rowKind: row.rowKind,
        })
    const completedSegmentCount = row.workedSegments.length > 0
      ? row.workedSegments.filter((segment) => Boolean(segment.endsAt)).length
      : row.firstClockIn && row.lastClockOut ? 1 : 0

    return {
      breakMinutes: row.occurrenceBreakMinutes ?? row.breakMinutes,
      grossMinutes: row.occurrenceGrossMinutes ?? row.grossMinutes,
      overtimeMinutes: row.occurrenceOvertimeMinutes ?? row.overtimeMinutes,
      paidMinutes,
      regularMinutes: row.occurrenceRegularMinutes ?? row.regularMinutes,
      categoryMinutes,
      workedShiftCount: completedSegmentCount,
    }
  })
}

interface WorkedRowSummaryMinutes {
  breakMinutes: number
  categoryMinutes: PayrollCategoryMinuteAllocation
  grossMinutes: number
  overtimeMinutes: number
  paidMinutes: number
  regularMinutes: number
  workedShiftCount: number
}

function summarizeWorkedRowsByEmployee(
  rows: TimekeepingReviewRow[],
  minutesForRow: (row: TimekeepingReviewRow) => WorkedRowSummaryMinutes,
): PayrollEmployeeSummary[] {
  const summaries = new Map<string, PayrollEmployeeSummary & { locationKeys: Set<string>; noteKeys: Set<string> }>()

  for (const row of rows) {
    const rowMinutes = minutesForRow(row)
    const existing = summaries.get(row.employeeId)
    const summary = existing ?? {
      breakMinutes: 0,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      employmentType: row.employmentType,
      exceptionCount: 0,
      firstDate: row.operationalDate,
      grossMinutes: 0,
      lastDate: row.operationalDate,
      locationCount: 0,
      locationKeys: new Set<string>(),
      noteKeys: new Set<string>(),
      notes: [],
      epMinutes: 0,
      overtimeMinutes: 0,
      paidMinutes: 0,
      payrollReady: true,
      postMinutes: 0,
      readyCount: 0,
      regularCategoryMinutes: 0,
      regularMinutes: 0,
      role: row.role,
      trainingMinutes: 0,
      truepMinutes: 0,
      unclassifiedCategoryMinutes: 0,
      username: row.username,
      workedShiftCount: 0,
    }

    summary.breakMinutes += rowMinutes.breakMinutes
    summary.grossMinutes += rowMinutes.grossMinutes
    summary.paidMinutes += rowMinutes.paidMinutes
    summary.regularMinutes += rowMinutes.regularMinutes
    summary.overtimeMinutes += rowMinutes.overtimeMinutes
    summary.regularCategoryMinutes += rowMinutes.categoryMinutes.regularCategoryMinutes
    summary.epMinutes += rowMinutes.categoryMinutes.epMinutes
    summary.truepMinutes += rowMinutes.categoryMinutes.truepMinutes
    summary.unclassifiedCategoryMinutes += rowMinutes.categoryMinutes.unclassifiedCategoryMinutes
    if (row.workType === 'training') summary.trainingMinutes += rowMinutes.paidMinutes
    else summary.postMinutes += rowMinutes.paidMinutes
    summary.workedShiftCount += rowMinutes.workedShiftCount
    summary.firstDate = row.operationalDate < summary.firstDate ? row.operationalDate : summary.firstDate
    summary.lastDate = row.operationalDate > summary.lastDate ? row.operationalDate : summary.lastDate
    summary.locationKeys.add(payrollLocationKey(row))

    if (row.payrollReady && row.exceptionCodes.length === 0 && !row.mixedPayrollCategories) {
      summary.readyCount += 1
    } else {
      summary.exceptionCount += 1
      summary.payrollReady = false
    }

    const categoryNotes = row.mixedPayrollCategories
      ? ['Conflicting payroll categories must be resolved.']
      : row.payrollCategory
        ? []
        : ['Legacy locked row has no payroll category.']
    for (const note of [...row.exceptionCodes.map((code) => code.replaceAll('_', ' ')), ...scopedPayrollNotes(row), ...categoryNotes]) {
      const cleanNote = note.trim()
      if (!cleanNote || summary.noteKeys.has(cleanNote)) continue
      summary.noteKeys.add(cleanNote)
      summary.notes.push(cleanNote)
    }

    summaries.set(row.employeeId, summary)
  }

  return [...summaries.values()]
    .map(({ locationKeys, noteKeys: _noteKeys, ...summary }) => ({
      ...summary,
      locationCount: locationKeys.size,
    }))
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName, undefined, { sensitivity: 'base' }))
}

export function reviewRowsToPayrollSummaryCsv(rows: TimekeepingReviewRow[]): string {
  const headers = [
    'Employee',
    'Username',
    'Role',
    'Employment',
    'First Worked Date',
    'Last Worked Date',
    'Worked Shifts',
    'Locations Worked',
    'Gross Hours',
    'Break Minutes',
    'Paid Training Hours (included in Total Worked)',
    'Total Worked Hours',
    'Regular Hours',
    'EP Hours',
    'TRUEP Hours',
    'Legacy Unclassified Hours',
    'Non-Overtime Hours',
    'Overtime Hours (included in category totals)',
    'Payroll Ready',
    'Rows Ready',
    'Rows Needing Review',
    'Notes',
  ]

  const lines = summarizePayrollRowsByEmployee(rows).map((summary) => [
    summary.employeeName,
    summary.username,
    summary.role,
    summary.employmentType,
    payrollDate(summary.firstDate),
    payrollDate(summary.lastDate),
    summary.workedShiftCount,
    summary.locationCount,
    payrollHours(summary.grossMinutes),
    summary.breakMinutes,
    payrollHours(summary.trainingMinutes),
    payrollHours(summary.paidMinutes),
    payrollHours(summary.regularCategoryMinutes),
    payrollHours(summary.epMinutes),
    payrollHours(summary.truepMinutes),
    payrollHours(summary.unclassifiedCategoryMinutes),
    payrollHours(summary.regularMinutes),
    payrollHours(summary.overtimeMinutes),
    summary.payrollReady ? 'yes' : 'no',
    summary.readyCount,
    summary.exceptionCount,
    summary.notes.join('|'),
  ].map(csvEscape).join(','))

  return [headers.map(csvEscape).join(','), ...lines].join('\n')
}

export function reviewRowsToPayrollCsv(rows: TimekeepingReviewRow[]): string {
  const headers = [
    'Row Type',
    'Employee',
    'Username',
    'Date',
    'Week Start',
    'Week End',
    'Location',
    'Clock In',
    'Clock Out',
    'Gross Hours',
    'Break Minutes',
    'Total Worked Hours',
    'Payroll Category',
    'Regular Hours',
    'EP Hours',
    'TRUEP Hours',
    'Legacy Unclassified Hours',
    'Non-Overtime Hours',
    'Overtime Hours (included in category totals)',
    'Overtime',
    'Payroll Ready',
    'Exceptions',
    'Shift Notes',
    'Notes',
    'Canonical Occurrence',
    'Allocation Key',
    'Occurrence Gross Hours',
    'Occurrence Break Minutes',
    'Occurrence Unpaid Gap Minutes',
    'Occurrence Paid Hours',
  ]
  const lines = payrollExportRows(rows).flatMap((row) => {
    const fallbackCategoryMinutes = payrollCategoryAllocation(row)
    const fallbackWeekStartsOn = row.payrollBatchWeekStartsOn ?? row.weekStartsOn ?? ''
    const fallbackWeekEndsOn = row.payrollBatchWeekEndsOn ?? row.weekEndsOn ?? ''
    const allocations: PayrollWeekAllocation[] = row.payrollWeekAllocations?.length ? row.payrollWeekAllocations : [{
      allocationKey: `${row.payrollOccurrenceKey || `${row.employeeId}:${row.operationalDate}`}|${fallbackWeekStartsOn || 'unresolved'}`,
      breakMinutes: row.breakMinutes,
      epMinutes: fallbackCategoryMinutes.epMinutes,
      grossMinutes: row.grossMinutes,
      overtimeMinutes: row.overtimeMinutes,
      paidMinutes: row.paidMinutes,
      regularCategoryMinutes: fallbackCategoryMinutes.regularCategoryMinutes,
      regularMinutes: row.regularMinutes,
      truepMinutes: fallbackCategoryMinutes.truepMinutes,
      unclassifiedCategoryMinutes: fallbackCategoryMinutes.unclassifiedCategoryMinutes,
      unpaidGapMinutes: row.unpaidGapMinutes,
      weekEndsOn: fallbackWeekEndsOn,
      weekStartsOn: fallbackWeekStartsOn,
    }]
    const occurrencePaidMinutes = row.occurrencePaidMinutes ?? row.paidMinutes

    return allocations.filter((allocation) => allocation.paidMinutes > 0).map((allocation) => [
      row.rowKind,
      row.employeeName,
      row.username,
      payrollDate(row.operationalDate),
      payrollDate(allocation.weekStartsOn),
      payrollDate(allocation.weekEndsOn),
      payrollLocationLabel(row),
      payrollDateTime(row.firstClockIn, row.timeZone),
      payrollDateTime(row.lastClockOut, row.timeZone),
      payrollHours(allocation.grossMinutes),
      allocation.breakMinutes,
      payrollHours(allocation.paidMinutes),
      row.payrollCategoryLabel ?? payrollCategoryLabel(row.payrollCategory),
      payrollHours(allocation.regularCategoryMinutes),
      payrollHours(allocation.epMinutes),
      payrollHours(allocation.truepMinutes),
      payrollHours(allocation.unclassifiedCategoryMinutes),
      payrollHours(allocation.regularMinutes),
      payrollHours(allocation.overtimeMinutes),
      allocation.overtimeMinutes > 0 ? 'yes' : 'no',
      row.payrollReady ? 'yes' : 'no',
      row.exceptionCodes.join('|'),
      row.shiftNotes ?? '',
      [
        ...(allocations.length > 1 || occurrencePaidMinutes !== allocation.paidMinutes
          ? [`Derived payroll-week allocation from one ${payrollHours(occurrencePaidMinutes)}-hour canonical timecard.`]
          : []),
        ...scopedPayrollNotes(row, allocation),
      ].join('|'),
      row.payrollOccurrenceKey,
      allocation.allocationKey,
      payrollHours(row.occurrenceGrossMinutes ?? row.grossMinutes),
      row.occurrenceBreakMinutes ?? row.breakMinutes,
      row.occurrenceUnpaidGapMinutes ?? row.unpaidGapMinutes,
      payrollHours(occurrencePaidMinutes),
    ].map(csvEscape).join(','))
  })

  return [headers.map(csvEscape).join(','), ...lines].join('\n')
}
