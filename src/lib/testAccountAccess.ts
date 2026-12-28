import type { AdminUser, TestAccessSnapshot } from '../data/adminUsers'
import { formatOperationalDateTime } from './time'

export function eligible(user: AdminUser) {
  return user.isTraining === true && user.status === 'active' && user.accountStatus === 'active'
    && user.account?.status === 'active' && user.account.activatedAt && !user.account.disabledAt
}

export function testAccessLabel(user: AdminUser, access?: TestAccessSnapshot) {
  const entry = access?.accounts.find(account => account.employeeId === user.id)
  if (user.role !== 'guard' || entry?.guardEligible === false) return 'Test access blocked · Guard only'
  if (!eligible(user) || entry?.state === 'blocked') return 'Test access blocked'
  if (!entry) return 'Test access unavailable'
  const end = entry.expiresAt && formatOperationalDateTime(entry.expiresAt, { includeTimeZoneName: true })
  if (entry.state === 'active') return 'Active until ' + end
  if (entry.state === 'expired') return end ? 'Expired ' + end : 'Test access expired'
  return 'Test access inactive'
}

// Use the server's clock, including on machines with a different time zone or a clock offset.
export function testAccessRefreshDelay(access?: TestAccessSnapshot) {
  if (!access) return false
  let delay = 60_000
  for (const account of access.accounts) {
    if (account.state === 'active' && account.expiresAt) {
      delay = Math.min(delay, Date.parse(account.expiresAt) - Date.parse(access.serverTime))
    }
  }
  return Math.max(1000, delay)
}
