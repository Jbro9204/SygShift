/// <reference types="node" />

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { patrolEvidenceSignatureMatches } from '../worker/index'

const root = process.cwd()
const migration = readFileSync(join(root, 'supabase', 'migrations', '20260902110000_enterprise_patrol_operations.sql'), 'utf8')
const adminMfaBoundary = readFileSync(join(root, 'supabase', 'migrations', '20260902120000_patrol_admin_mfa_boundary.sql'), 'utf8')
const makeupAndReporting = readFileSync(join(root, 'supabase', 'migrations', '20260902130000_patrol_makeup_and_complete_reporting.sql'), 'utf8')
const evidenceBinding = readFileSync(join(root, 'supabase', 'migrations', '20260902140000_patrol_evidence_completion_binding.sql'), 'utf8')
const routeUpdatePersistence = readFileSync(join(root, 'supabase', 'migrations', '20260902214839_patrol_route_update_persistence.sql'), 'utf8')
const assignmentAmbiguityRepair = readFileSync(join(root, 'supabase', 'migrations', '20260929143310_patrol_assignment_variable_ambiguity_repair.sql'), 'utf8')
const assignmentLinkRegression = readFileSync(join(root, 'supabase', 'tests', 'patrol_assignment_link_regression.sql'), 'utf8')
const page = readFileSync(join(root, 'src', 'pages', 'PatrolPage.tsx'), 'utf8')
const data = readFileSync(join(root, 'src', 'data', 'patrol.ts'), 'utf8')
const report = readFileSync(join(root, 'src', 'reports', 'PatrolActivityReportWorkspace.tsx'), 'utf8')
const reportExport = readFileSync(join(root, 'src', 'reports', 'patrolReportExport.ts'), 'utf8')
const worker = readFileSync(join(root, 'worker', 'index.ts'), 'utf8')

describe('enterprise Patrol operations', () => {
  it('uses versioned routes, schedule-linked assignments, immutable obligations, hits, makeup, and private evidence', () => {
    for (const table of [
      'patrol_routes', 'patrol_route_versions', 'patrol_route_stops', 'patrol_stop_requirements',
      'patrol_assignments', 'patrol_hit_obligations', 'patrol_makeup_assignments', 'patrol_hits', 'patrol_hit_evidence',
    ]) expect(migration).toContain(`create table public.${table}`)
    expect(migration).toContain("join public.schedules schedule on schedule.id = shift.schedule_id and schedule.status = 'published'")
    expect(migration).toContain("classification in ('required', 'makeup', 'extra')")
    expect(migration).toContain("public = false")
  })

  it('seeds the approved spreadsheet as drafts without inventing addresses or time windows', () => {
    for (const location of ['Stone Cliff Apts', 'Malbec', 'Neon Local', 'Bear Valley Park', 'Elm Grove', 'Syracuse', 'Cherry Tree', 'Hestia', 'Parc at CC', 'Anythink', 'PERA-W']) {
      expect(migration).toContain(location)
    }
    expect(migration).toContain("'draft', 'America/Denver'")
    expect(migration).toContain("'Elm Grove', d.day_of_week, 'Night patrol', 3, 'paused'")
    expect(migration).toContain("'Anythink', 1, 'Day shift', 2, 'active'")
  })

  it('keeps guard actions narrow and management/reporting permissions independently enforced', () => {
    expect(migration).toContain("'patrol.self.view'")
    expect(migration).toContain("'patrol.hits.complete'")
    expect(migration).toContain("'patrol.evidence.upload'")
    expect(migration).toContain("'patrol.routes.manage'")
    expect(migration).toContain("'patrol.reports.export'")
    expect(migration).toContain("public.has_effective_permission('patrol.assignments.manage')")
    expect(migration).toContain("public.has_effective_permission('patrol.exceptions.manage')")
    expect(adminMfaBoundary).toContain("public.has_effective_permission('patrol.manage')")
    expect(adminMfaBoundary).toContain("public.has_effective_permission('patrol.routes.manage')")
    expect(adminMfaBoundary).not.toContain('public.is_admin()')
  })

  it('flags short observations without enforcing a minimum on extra drafts, and verifies configured locations', () => {
    const fieldVisit = readFileSync(join(root, 'supabase', 'migrations', '20261231235100_patrol_field_visit_submit_and_scope.sql'), 'utf8')
    expect(migration).toContain('private.patrol_note_is_meaningful')
    expect(migration).toContain("classification = 'extra'")
    expect(migration).toContain("resolved_location_status := case when distance_meters")
    expect(migration).toContain("'outside_geofence'")
    expect(page).toContain('Short notes save. Add detail if you can.')
    expect(page).not.toContain('Short notes save for supervisor review without completion credit.')
    const review = readFileSync(join(root, 'supabase', 'migrations', '20261231235400_patrol_hit_credit_and_timing.sql'), 'utf8')
    expect(review).toContain("'short_observation_note'")
    expect(review).toContain("'short_extra_reason'")
    expect(fieldVisit).toContain('drop constraint patrol_hits_extra_reason_check')
    expect(fieldVisit).toContain("'short_observation_note'")
    expect(fieldVisit).toContain("'short_extra_reason'")
    expect(fieldVisit).toContain("exception_code is distinct from 'location_not_configured'")
    expect(page).toContain('Verify location or explicitly decline GPS before saving.')
    expect(page).toContain('Record extra hit')
    expect(page).toContain('Location verification not configured')
  })

  it('uses private resumable media with signature checks and audited view/download access', () => {
    expect(data).toContain('new Upload(file')
    expect(data).toContain("chunkSize: 6 * 1024 * 1024")
    expect(data).toContain("'x-signature': target.signedUploadToken")
    expect(worker).toContain('createPrivateSignedUpload')
    expect(worker).toContain('patrolEvidenceSignatureMatches')
    expect(worker).toContain('service_get_patrol_evidence_access')
    expect(worker).toContain('service_get_patrol_evidence_upload_target')
    expect(evidenceBinding).toContain("evidence_record.uploaded_by <> target_actor_id")
    expect(evidenceBinding).toContain("status in ('pending_upload', 'stored')")
    expect(migration).toContain("'preview', 'download'")
    expect(page).toContain('className="patrol-evidence-library" key={hit.id}')
    expect(page).toContain('files.map(evidence =>')
    expect(page).toContain("action: 'preview', id: evidence.id")
  })

  it('keeps operational lists compact and provides complete Patrol reports', () => {
    expect(page).toContain('const pageSizes = [5, 10, 20] as const')
    expect(page).toContain('Routes & Requirements')
    expect(page).toContain('Connect route to published shift')
    expect(report).toContain('const pageSizes = [5, 10, 20] as const')
    expect(report).toContain('Internal detail')
    expect(report).toContain('Client-ready')
    expect(reportExport).toContain('downloadPatrolCsv')
    expect(reportExport).toContain('downloadPatrolXlsx')
    expect(reportExport).toContain('downloadPatrolPdf')
    expect(makeupAndReporting).toContain('get_patrol_makeup_work')
    expect(makeupAndReporting).toContain('get_patrol_report_supplement')
    expect(page).toContain('Complete makeup')
    expect(reportExport).toContain('Activity Type')
  })

  it('keeps Operations status and mutation controls aligned with actual state and permissions', () => {
    expect(page).toContain('patrolScheduleCandidateValue(candidate)')
    expect(page).toContain('findPatrolScheduleCandidate')
    expect(page).toContain('getPatrolOperationState')
    expect(page).toContain('workspace.actor.canManageAssignments ?')
    expect(page).toContain('mayAssign(item)')
    expect(page).toContain('mayAssign={() => workspace.actor.canManageExceptions}')
    expect(page).toContain('mayAssign={(item) => workspace.actor.canManageExceptions && workspace.assignments.some((assignment) => assignment.id === item.assignmentId)}')
    expect(data).not.toContain("dateStyle: 'medium', timeStyle: 'short', timeZone, timeZoneName: 'short'")
  })

  it('versions existing routes without confusing the route variable with the route-version column', () => {
    expect(routeUpdatePersistence).toContain('from public.patrol_route_versions route_version')
    expect(routeUpdatePersistence).toContain('where route_version.route_id = resolved_route_id')
    expect(routeUpdatePersistence).toContain("stop_payload ->> 'addressLine1'")
    expect(routeUpdatePersistence).not.toContain('from public.patrol_route_versions where route_id = save_patrol_route.route_id')
  })

  it('creates route assignments without confusing the local identifier with obligation columns', () => {
    expect(assignmentAmbiguityRepair).toContain('patrol_assignment_id uuid;')
    expect(assignmentAmbiguityRepair).toContain('insert into public.patrol_assignments as patrol_assignment')
    expect(assignmentAmbiguityRepair).toContain('returning patrol_assignment.id into patrol_assignment_id;')
    expect(assignmentAmbiguityRepair).toContain('on conflict on constraint patrol_hit_obligations_unique do nothing;')
    expect(assignmentAmbiguityRepair).toContain('grant execute on function public.link_patrol_route_shift(uuid, uuid, uuid) to authenticated;')
    expect(assignmentAmbiguityRepair).not.toMatch(/^\s*assignment_id uuid;$/m)
    expect(assignmentAmbiguityRepair).not.toContain('on conflict (assignment_id, requirement_id, hit_number)')
    expect(assignmentLinkRegression).toContain("'Assignment obligation regression', 2, 'active', false")
    expect(assignmentLinkRegression).toContain('first_assignment_id := public.link_patrol_route_shift')
    expect(assignmentLinkRegression).toContain('replay_assignment_id := public.link_patrol_route_shift')
    expect(assignmentLinkRegression).toContain("select 'patrol_assignment_link_regression: PASS' as result;")
    expect(assignmentLinkRegression.trimEnd()).toMatch(/rollback;$/)
  })
})

describe('patrol evidence file signatures', () => {
  it('recognizes approved image and video containers', () => {
    expect(patrolEvidenceSignatureMatches(new Uint8Array([0xff, 0xd8, 0xff, 0x00]), 'image/jpeg')).toBe(true)
    expect(patrolEvidenceSignatureMatches(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBe(true)
    expect(patrolEvidenceSignatureMatches(new TextEncoder().encode('RIFF0000WEBP'), 'image/webp')).toBe(true)
    expect(patrolEvidenceSignatureMatches(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm')).toBe(true)
    expect(patrolEvidenceSignatureMatches(new TextEncoder().encode('0000ftypisom'), 'video/mp4')).toBe(true)
  })

  it('rejects mismatched and executable content', () => {
    const executable = new TextEncoder().encode('MZThis is not patrol media')
    expect(patrolEvidenceSignatureMatches(executable, 'image/jpeg')).toBe(false)
    expect(patrolEvidenceSignatureMatches(executable, 'video/mp4')).toBe(false)
    expect(patrolEvidenceSignatureMatches(new TextEncoder().encode('RIFF0000FAIL'), 'image/webp')).toBe(false)
  })
})
