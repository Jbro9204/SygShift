import { describe, expect, it } from 'vitest'
import { activeCredentialRenewalCount, credentialNeedsVerification, groupLicensingRecordsByEmployee } from './licensingWorklist'

describe('licensing worklist grouping', () => {
  it('shows each employee once while preserving every matching credential record', () => {
    const employees = [
      { displayName: 'Randy Hurst', employeeId: 'employee-randy' },
      { displayName: 'Jade Baptist', employeeId: 'employee-jade' },
    ]
    const records = [
      { credential: 'Armed endorsement', employeeId: 'employee-randy' },
      { credential: 'Standard guard license', employeeId: 'employee-randy' },
      { credential: 'Driver license', employeeId: 'employee-randy' },
      { credential: 'Standard guard license', employeeId: 'employee-jade' },
    ]

    const groups = groupLicensingRecordsByEmployee(employees, records)

    expect(groups.map((group) => group.employee.displayName)).toEqual(['Jade Baptist', 'Randy Hurst'])
    expect(groups.find((group) => group.employee.employeeId === 'employee-randy')?.records).toHaveLength(3)
  })

  it('counts only active renewal workflows', () => {
    expect(activeCredentialRenewalCount([
      { renewalStatus: 'not_started' },
      { renewalStatus: 'started' },
      { renewalStatus: 'awaiting_issuing_authority' },
      { renewalStatus: 'completed' },
      { renewalStatus: 'approved' },
      { renewalStatus: 'rejected' },
      { renewalStatus: null },
    ])).toBe(2)
  })

  it('keeps started, submitted and issuing-authority renewals out of the credential verification count', () => {
    const records = ['started', 'submitted', 'awaiting_issuing_authority', 'not_started', null]
      .map(renewalStatus => ({ status: 'Under Review', renewalStatus }))
    expect(activeCredentialRenewalCount(records)).toBe(3)
    expect(records.filter(credentialNeedsVerification)).toEqual(records.slice(3))
  })
})
