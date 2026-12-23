import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  formatPatrolDateTime, getFloatingPatrolPostScope, getFloatingPatrolScope, saveFloatingPatrolPostScope,
  saveFloatingPatrolScope, type FloatingChange, type FloatingPatrolPostScope, type FloatingPatrolScope,
  type PatrolScheduleCandidate, type PatrolWorkspace,
} from '../data/patrol'
import { findPatrolScheduleCandidate, patrolScheduleCandidateValue } from '../patrolOperations'

type PolicyPost = { id: string; label: string; schedulingOnly?: boolean }

function schedulingPosts(workspace: PatrolWorkspace): PolicyPost[] {
  const byId = new Map<string, PolicyPost>()
  for (const item of workspace.locations) {
    if (item.clientId && item.postId && item.postName) {
      byId.set(item.postId, { id: item.postId, label: `${item.siteName} · ${item.postName}` })
    }
  }
  for (const item of workspace.operationalPosts ?? []) {
    const code = item.siteCode ? ` (${item.siteCode})` : ''
    byId.set(item.postId, { id: item.postId, label: `${item.siteName} · ${item.postName}${code} · Scheduling only`, schedulingOnly: true })
  }
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label))
}

const postSearchKey = (value: string) => value.toLowerCase().replace(/[\s·_–-]+/gu, ' ').trim()
type PropertyTarget = { assignment: PatrolScheduleCandidate; post?: never } | { post: PolicyPost; assignment?: never }
type SavedProperties = FloatingPatrolScope | FloatingPatrolPostScope
type PropertyEdit = { source: SavedProperties; ids: string[]; counts: Record<string, string>; reviewed: boolean }

function sameProperties(saved: string[], selected: string[]) {
  return saved.length === selected.length && selected.every((id) => saved.includes(id))
}

function sameCounts(saved: SavedProperties['hitCounts'], selected: SavedProperties['hitCounts']) {
  return Object.keys(saved).length === Object.keys(selected).length
    && Object.entries(selected).every(([id, hits]) => saved[id] === hits)
}

function describeHits(override: number | undefined, source: string, siteDefault: number | undefined) {
  const hits = override ?? siteDefault
  if (hits === undefined) return 'Site default · Count unavailable'
  return `${hits} ${hits === 1 ? 'hit' : 'hits'} · ${override === undefined ? 'Site default' : source}`
}

function matchesUpdate(scope: SavedProperties, update: FloatingChange) {
  return scope.revision === (update.revision ?? 0) + 1 && scope.active === Boolean(update.siteIds.length)
    && sameProperties(scope.siteIds, update.siteIds) && sameProperties(scope.approvedSiteIds, update.siteIds)
    && sameCounts(scope.hitCounts, update.hitCounts)
}

function PropertyEditor({
  actorId, target, options, setBusy,
}: {
  actorId: string; target: PropertyTarget; options: PatrolWorkspace['locations']; setBusy: (busy: boolean) => void
}) {
  const queryClient = useQueryClient()
  const postPolicy = Boolean(target.post)
  const queryKey = target.post
    ? ['floating-patrol-post-properties', actorId, target.post.id] as const
    : ['floating-patrol-properties', actorId, target.assignment.shiftId, target.assignment.employeeId] as const
  const loadScope = (): Promise<SavedProperties> => target.post ? getFloatingPatrolPostScope(target.post.id) : getFloatingPatrolScope(target.assignment)
  const scopeQuery = useQuery({ queryKey, queryFn: loadScope, retry: false, staleTime: 0, refetchOnWindowFocus: false })
  const [edit, setEdit] = useState<PropertyEdit | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [notice, setNotice] = useState('')
  const inFlight = useRef(false)
  const available = useMemo(() => [...new Map(options.filter((location) => location.clientId)
    .map((location) => [location.siteId, location])).values()]
    .sort((left, right) => left.siteName.localeCompare(right.siteName)), [options])
  const save = useMutation({
    retry: false,
    mutationFn: async ({ update, postRevision }: { update: FloatingChange; postRevision: number | null }) => {
      let saved: SavedProperties | undefined
      let writeError: unknown
      try {
        saved = target.post
          ? await saveFloatingPatrolPostScope(target.post.id, update)
          : await saveFloatingPatrolScope(target.assignment, { ...update, postRevision })
      } catch (error) {
        writeError = error
      }
      let verified: SavedProperties
      try {
        verified = await loadScope()
      } catch {
        throw new Error('The result could not be verified. Reload the saved list before making another change.')
      }
      if (!matchesUpdate(verified, update) || (saved && !matchesUpdate(saved, update))) {
        throw writeError instanceof Error ? writeError : new Error('The saved properties or report hits did not match this request. Reload and review the current list.')
      }
      return verified
    },
    onSuccess: (verified) => {
      queryClient.setQueryData(queryKey, verified)
      setEdit(null)
      // Keep cleared overrides visible for the verified default readback.
      if (!verified.active) setFilter('all')
      else if (filter === 'overrides') setFilter('selected')
      setReason('')
      setConfirmed(false)
      setNotice(postPolicy
        ? verified.active ? 'Verified. This post now has a reusable list for eligible published assignments.' : 'Verified. This post no longer supplies a reusable list. Exact shift approvals and saved reports are unchanged.'
        : verified.active ? 'Verified. Have the guard refresh assigned shifts in Sygilant and choose the property they are visiting.'
          : 'Verified. Floating patrol locations are now removed for this shift. Existing reports are unchanged.')
      void queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] })
      if (postPolicy) void queryClient.invalidateQueries({ queryKey: ['floating-patrol-properties', actorId] })
    },
    onSettled: () => { inFlight.current = false; setBusy(false) },
  })
  const current = scopeQuery.data
  if (scopeQuery.isPending) return <p role="status">{postPolicy ? 'Checking this post’s reusable list…' : 'Checking this assignment’s approved properties…'}</p>
  if (!current) return <div className="inline-alert" role="alert"><p>{scopeQuery.error?.message ?? 'The property list could not be verified.'}</p><button className="secondary-button" disabled={scopeQuery.isFetching} onClick={() => void scopeQuery.refetch()} type="button">Retry lookup</button></div>

  if ('eligible' in current && !current.eligible) return <div className="inline-alert" role="status">{current.status === 'native_route'
    ? 'This assignment uses a scheduled patrol route. Manage its properties on the route instead.'
    : current.status === 'ended' ? 'This shift has ended. Its property approvals are read-only.'
      : 'This assignment is no longer eligible. Confirm the current published shift and employee before continuing.'}</div>

  const inherited = !postPolicy && current.revision === null && current.active && current.siteIds.length > 0
  const baseline = inherited ? current.siteIds : current.approvedSiteIds
  const ids = edit?.ids ?? baseline
  const counts = edit?.counts ?? Object.fromEntries(Object.entries(current.hitCounts).map(([id, hits]) => [id, String(hits)]))
  const invalid = ids.filter((id) => counts[id] && (!/^\d{1,2}$/.test(counts[id]) || Number(counts[id]) < 1 || Number(counts[id]) > 48))
  const hitCounts = Object.fromEntries(ids.filter((id) => counts[id]).map((id) => [id, Number(counts[id])]))
  const term = search.trim().toLowerCase()
  const visible = available.filter((location) => {
    if (filter === 'selected' && !ids.includes(location.siteId)) return false
    if (filter === 'overrides' && !current.hitCounts[location.siteId]) return false
    return `${location.siteName} ${location.siteCode ?? ''} ${location.clientName ?? ''} ${location.city ?? ''}`.toLowerCase().includes(term)
  })
  const unavailable = ids.filter((id) => !available.some((location) => location.siteId === id))
  const stale = Boolean(edit && (edit.source.revision !== current.revision
    || ('postRevision' in edit.source && 'postRevision' in current && edit.source.postRevision !== current.postRevision)
    || !sameProperties(edit.source.siteIds, current.siteIds) || !sameCounts(edit.source.hitCounts, current.hitCounts)
    || !sameProperties(edit.source.managedSiteIds, current.managedSiteIds)
    || !sameCounts(edit.source.siteDefaultHitCounts ?? {}, current.siteDefaultHitCounts ?? {})))
  const changed = Boolean(edit && (!sameProperties(baseline, ids) || !sameProperties(current.siteIds, ids)
    || !sameCounts(current.hitCounts, hitCounts) || invalid.length))
  const needsReview = !edit?.reviewed && ids.some((id) => current.approvedSiteIds.includes(id) && !current.siteIds.includes(id))
  const lock = save.isPending || scopeQuery.isFetching
  const canSave = Boolean(edit && !lock && !stale && changed && !needsReview && !invalid.length && !unavailable.length && ids.length <= 100
    && reason.trim().length >= 8 && (!postPolicy || confirmed) && !save.isError && !scopeQuery.isError)
  const change = (next: string[], values = counts, reviewed = false) => {
    const nextCounts = Object.fromEntries(next.filter((id) => values[id]).map((id) => [id, values[id]]))
    setEdit({ source: edit?.source ?? current, ids: next, counts: nextCounts, reviewed })
    setNotice('')
    setConfirmed(false)
  }
  const reload = async () => {
    const result = await scopeQuery.refetch()
    if (result.isSuccess) { setEdit(null); setReason(''); setConfirmed(false); setNotice(''); save.reset() }
  }
  return <form className="patrol-form" onSubmit={(event) => {
    event.preventDefault()
    if (!edit || inFlight.current || !canSave) return
    inFlight.current = true
    setBusy(true)
    save.mutate({
      update: { siteIds: ids, revision: edit.source.revision, reason, hitCounts },
      postRevision: 'postRevision' in edit.source ? edit.source.postRevision : null,
    })
  }}>
    <fieldset className="patrol-form patrol-form--wide patrol-route-fields" disabled={lock || save.isError || stale || scopeQuery.isError}>
      <legend>{postPolicy ? 'Properties Dispatch can use for this post' : 'Properties Dispatch can send this guard to'}</legend>
      {inherited ? <div className="inline-alert patrol-form--wide" role="status"><p>This shift uses the post’s reusable properties and report hits. Saving here replaces those defaults for this employee and shift only.</p><button className="secondary-button" type="button" onClick={() => change([])}>Block inherited access for this shift</button></div> : null}
      <label><span>Find a property</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label><span>Show properties</span><select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="all">All properties</option>
        <option value="selected">Selected ({ids.length})</option>
        <option value="overrides">Saved overrides ({Object.keys(current.hitCounts).length})</option>
      </select></label>
      <p className="patrol-form--wide" role="status">{ids.length} selected{current.active ? ` · ${current.siteIds.length} ${postPolicy ? 'approved for this post' : 'currently available to the guard'}` : ' · no active list'}</p>
      <p className="patrol-form--wide">Enter 1–48 report hits to override a property’s default. Clear the field to use the site default.
        {' '}{postPolicy ? 'Defaults shown are for today. Each shift uses its service date.' : 'A shift override applies only to this employee and shift.'}
        {' '}Existing reports and shared runs keep their saved plans.</p>
      {visible.map(({ siteId, siteName, siteCode, clientName }) => {
        const selected = ids.includes(siteId)
        const active = current.siteIds.includes(siteId)
        const managed = current.managedSiteIds.includes(siteId)
        const saved = current.hitCounts[siteId]
        const siteDefault = current.siteDefaultHitCounts?.[siteId]
        const preview = changed && (!active || invalid.includes(siteId) || saved !== hitCounts[siteId] || (inherited && saved !== undefined))
        const source = postPolicy ? 'Post override' : 'Shift override'
        const name = `${siteName}${siteCode ? ` (${siteCode})` : ''}`
        const describeId = `patrol-plan-${siteId}`
        return <div className="patrol-floating-property" key={siteId}>
          <label className="patrol-check"><input type="checkbox" checked={selected} onChange={(event) => {
            change(event.target.checked ? [...ids, siteId] : ids.filter((id) => id !== siteId))
          }} /><span><strong>{siteName}</strong>{clientName && clientName !== siteName ? ` · ${clientName}` : ''} {siteCode ? `(${siteCode})` : ''}</span></label>
          {selected && (managed
            ? <span>Fixed half-hour schedule</span>
            : <label className="patrol-floating-hits"><span>Report hits</span>
                <input type="text" aria-label={`Report hits for ${name}`} aria-describedby={describeId}
                  aria-invalid={invalid.includes(siteId)} inputMode="numeric" placeholder="Default"
                  value={counts[siteId] ?? ''} onChange={(event) => change(ids, { ...counts, [siteId]: event.target.value })} />
              </label>)}
          {selected && !managed ? <div className="patrol-floating-plan">
            <div id={describeId}>
              {active ? <span>Saved: {describeHits(saved, inherited ? 'Inherited post override' : source, siteDefault)}</span>
                : baseline.includes(siteId) ? <span>Blocked · Review required</span> : null}
              {preview ? <strong>{invalid.includes(siteId) ? 'Enter 1–48 or clear the field'
                : !active && !counts[siteId] ? 'On save: Site default · Check after approval'
                  : `On save: ${describeHits(hitCounts[siteId], source, siteDefault)}`}</strong> : null}
            </div>
            {counts[siteId] ? <button className="secondary-button" type="button" aria-label={`Use site default for ${name}${siteDefault === undefined ? '' : ` (${siteDefault})`}`}
              onClick={() => change(ids, { ...counts, [siteId]: '' })}>Use site default{siteDefault !== undefined ? ` (${siteDefault})` : ''}</button> : null}
          </div> : null}
        </div>
      })}
      {!visible.length ? <p className="patrol-form--wide">No matching properties.</p> : null}
      {ids.length > 100 ? <p className="patrol-form--wide" role="alert">Select no more than 100 properties.</p> : null}
      {invalid.length ? <p className="patrol-form--wide" role="alert">Enter whole numbers from 1 to 48 or leave report hits blank. Check: {available.filter((site) => invalid.includes(site.siteId)).map((site) => site.siteName).join(', ')}.</p> : null}
      {unavailable.length ? <p className="patrol-form--wide" role="status">Some previously approved properties are no longer available in this catalog. <button className="secondary-button" type="button" onClick={() => change(ids.filter((id) => !unavailable.includes(id)))}>Remove unavailable properties from this selection</button></p> : null}
      {needsReview ? <div className="patrol-form--wide" role="status"><p>Some saved properties are blocked. Review their current client links before approving again, or deselect them.</p>{!unavailable.length ? <button className="secondary-button" onClick={() => change(ids, counts, true)} type="button">Review saved selection for reapproval</button> : null}</div> : null}
      {changed ? <label className="patrol-form--wide"><span>{postPolicy ? 'Reason for changing this post’s list' : 'Reason for changing this assignment'}</span><input value={reason} required minLength={8} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label> : null}
      {postPolicy && changed ? <label className="patrol-form--wide patrol-check"><input type="checkbox" checked={confirmed} required onChange={(event) => setConfirmed(event.target.checked)} /><span>I confirm this change applies to eligible published shifts at this post, not just one employee.</span></label> : null}
    </fieldset>
    <div className="modal-actions patrol-form--wide">
      <button className="primary-action" type="submit" disabled={!canSave}>{save.isPending ? 'Saving and verifying…' : postPolicy ? ids.length ? 'Save reusable list' : 'Remove reusable list' : !ids.length && (current.approvedSiteIds.length || inherited) ? 'Remove floating patrol access' : 'Save approved properties'}</button>
      {save.isError || stale || scopeQuery.isError ? <button className="secondary-button" type="button" disabled={lock} onClick={() => void reload()}>Reload saved list</button> : null}
    </div>
    {save.isError || stale || scopeQuery.isError ? <p className="inline-alert patrol-form--wide" role="alert">{save.error?.message ?? scopeQuery.error?.message ?? 'This assignment changed. Reload the saved list before making another change.'}</p> : null}
    {notice ? <p className="form-feedback form-feedback--success patrol-form--wide" role="status">{notice}</p> : null}
  </form>
}

export function FloatingPatrolProperties({
  workspace, suggested,
}: {
  workspace: PatrolWorkspace; suggested?: PatrolScheduleCandidate
}) {
  const [selection, setSelection] = useState<string | null>(null)
  const [shiftSearch, setShiftSearch] = useState('')
  const [postId, setPostId] = useState('')
  const [postSearch, setPostSearch] = useState('')
  const section = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<'closed' | 'shift' | 'post'>(() => window.location.hash === '#floating-patrol-properties' ? 'shift' : 'closed')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (window.location.hash === '#floating-patrol-properties') section.current?.scrollIntoView?.({ block: 'start' })
  }, [])
  const selected = findPatrolScheduleCandidate(workspace.scheduleCandidates, selection ?? (suggested ? patrolScheduleCandidateValue(suggested) : ''))
  const canManagePost = workspace.actor.canManageAssignments && workspace.actor.canManageRoutes
  const posts = canManagePost && mode === 'post' ? schedulingPosts(workspace) : []
  const post = posts.find((option) => option.id === postId)
  const term = postSearchKey(postSearch)
  const matchingPosts = posts.filter((option) => option.id === postId || postSearchKey(option.label).includes(term))
  const shiftLabel = (candidate: PatrolScheduleCandidate) => `${candidate.employeeName} · ${candidate.siteName ?? candidate.postName ?? 'Scheduled shift'} · ${formatPatrolDateTime(candidate.startsAt, candidate.timeZone)}`
  const matchingShifts = workspace.scheduleCandidates.filter((candidate) => candidate === selected || shiftLabel(candidate).toLowerCase().includes(shiftSearch.trim().toLowerCase()))
  return <section aria-labelledby="floating-patrol-properties-heading" className="operations-panel patrol-link-panel patrol-floating-panel" id="floating-patrol-properties" ref={section}>
    <div className="patrol-section-heading"><div><p className="eyebrow">Dispatch coverage</p><h2 id="floating-patrol-properties-heading">Floating patrol properties</h2><p>Use this when Dispatch may send a guard to different properties. Publishing a shift does not approve reporting locations. For a scheduled patrol route with assigned stops, use the separate route connection below.</p></div></div>
    <div className="modal-actions">
      <button className="secondary-button" aria-expanded={mode === 'shift'} type="button" disabled={busy} onClick={() => setMode(mode === 'shift' ? 'closed' : 'shift')}>{mode === 'shift' ? 'Close shift setup' : 'Set up floating patrol'}</button>
      {canManagePost ? <button className="secondary-button" aria-expanded={mode === 'post'} type="button" disabled={busy} onClick={() => setMode(mode === 'post' ? 'closed' : 'post')}>{mode === 'post' ? 'Close reusable setup' : 'Manage reusable post lists'}</button> : null}
    </div>
    {mode === 'shift' ? <><p>Choose the current published assignment, select only approved reporting properties, then save. Wait for the Verified message before testing in Sygilant.</p>
      <div className="patrol-form">
        <label className="patrol-form--wide"><span>Find an assigned shift</span><input type="search" value={shiftSearch} disabled={busy} onChange={(event) => setShiftSearch(event.target.value)} /></label>
        <label className="patrol-form--wide"><span>Floating patrol shift and employee</span><select disabled={busy} value={selected ? patrolScheduleCandidateValue(selected) : ''} onChange={(event) => setSelection(event.target.value)}>
          <option value="">Choose a published shift and employee</option>
          {matchingShifts.map((candidate) => { const value = patrolScheduleCandidateValue(candidate); return <option key={value} value={value}>{shiftLabel(candidate)}</option> })}
        </select></label>
        {!matchingShifts.length ? <p className="patrol-form--wide" role="status">No matching published assignments. Verify the intended employee is assigned on the current published schedule.</p> : null}
      </div>
      {selected ? <PropertyEditor key={patrolScheduleCandidateValue(selected)} actorId={workspace.actor.employeeId} target={{ assignment: selected }} options={workspace.locations} setBusy={setBusy} /> : null}
    </> : null}
    {mode === 'post' && canManagePost ? <><p>Approve a list once for a scheduling post that regularly floats. It applies to eligible current and upcoming published assignments at the selected post. Exact shift settings and connected patrol routes take precedence.</p>
      <div className="patrol-form">
        <label className="patrol-form--wide"><span>Find a scheduling post</span><input type="search" value={postSearch} disabled={busy} onChange={(event) => setPostSearch(event.target.value)} /></label>
        <label className="patrol-form--wide"><span>Scheduling post</span><select disabled={busy} value={postId} onChange={(event) => setPostId(event.target.value)}><option value="">Choose a post</option>{matchingPosts.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
        {!matchingPosts.length ? <p className="patrol-form--wide" role="status">No matching active scheduling posts.</p> : null}
        {post?.schedulingOnly ? <p className="patrol-form--wide" role="status">This post groups shifts only. Choose the client properties below where guards can report.</p> : null}
      </div>
      {post ? <PropertyEditor key={post.id} actorId={workspace.actor.employeeId} target={{ post }} options={workspace.locations} setBusy={setBusy} /> : null}
    </> : null}
  </section>
}
