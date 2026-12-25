// The database verifies ownership before pagination. Keep older clients' cached
// notice shapes out of both the personal inbox and reconnect toasts as well.
export function personalNotice<T extends {
  sourceType: string
  sourceId: string | null
  actionPath: string | null
}>(notice: T): T {
  if (notice.sourceType === 'corrective_action') {
    const guided = notice.actionPath === '/hr/my-tasks'
    return {
      ...notice,
      senderName: 'Human Resources',
      title: 'Protected employment notice',
      body: 'Review your private employment record in My Actions. Acknowledging receipt does not mean agreement.',
      sourceId: guided ? notice.sourceId : null,
      actionPath: guided ? '/hr/my-tasks' : '/actions?checkpoint=required',
      actionLabel: 'Review and respond',
    }
  }
  if (notice.sourceType === 'accountability_writeup') {
    return {
      ...notice,
      senderName: 'Human Resources',
      title: 'Attendance record updated',
      body: 'Your attendance record was updated. Contact Human Resources if you have questions.',
      sourceId: null,
      actionPath: null,
      actionLabel: null,
    }
  }
  return notice
}
