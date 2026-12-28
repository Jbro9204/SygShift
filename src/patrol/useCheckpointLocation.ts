import { useEffect, useRef, useState } from 'react'
import { getTimekeepingDashboard } from '../data/timekeeping'
import { getPatrolWorkspace, type PatrolAssignment, type PatrolObligation, type PatrolMakeupObligation } from '../data/patrol'
import { dutyEvent, requireCurrentStop } from './checkpointPolicy'

type Status = 'idle' | 'checking' | 'captured' | 'declined' | 'unavailable'
type Position = { latitude: number; longitude: number; accuracy: number; timestamp: number; dutyId: string }
type Reading = { status: Status; message: string; position?: Position }
type Stop = PatrolObligation | PatrolMakeupObligation

const initial: Reading = { status:'idle', message:'Use GPS once for this stop while on duty, or decline. This does not start background tracking.' }
const expired: Reading = { status:'idle', message:'This reading expired. Check again or decline GPS. Your notes and attachments are still here.' }

export function useCheckpointLocation(assignment: PatrolAssignment, obligation: Stop | null, stop: Stop | null) {
  const [reading, setReading] = useState<Reading>(initial)
  const generation = useRef(0)
  const reset = () => { generation.current++; setReading(initial) }
  const decline = () => {
    generation.current++
    setReading({ status:'declined', message:'Location declined. No coordinates will be attached.' })
  }
  useEffect(() => {
    const invalidate = () => { generation.current++ }
    const pause = () => {
      if (document.visibilityState !== 'visible') {
        invalidate()
        setReading(previous => ['captured','checking'].includes(previous.status) ? expired : previous)
      }
    }
    document.addEventListener('visibilitychange', pause)
    return () => { invalidate(); document.removeEventListener('visibilitychange', pause) }
  }, [])
  useEffect(() => {
    if (!reading.position) return
    const timer = window.setTimeout(() => setReading(expired), Math.max(0, reading.position.timestamp + 90_000 - Date.now()))
    return () => window.clearTimeout(timer)
  }, [reading])

  const verify = async () => {
    if (!stop?.locationConfigured || document.visibilityState !== 'visible') return
    const operation = ++generation.current
    const current = () => operation === generation.current && document.visibilityState === 'visible'
    setReading({ status:'checking', message:'Checking duty and requesting a single position…' })
    const confirmDuty = async () => {
      const [workspace, dashboard] = await Promise.all([getPatrolWorkspace(),getTimekeepingDashboard()])
      requireCurrentStop(workspace, assignment, obligation, stop)
      return dutyEvent(dashboard,assignment)
    }
    try {
      const before = await confirmDuty()
      if (!current()) return
      if (!before || !navigator.geolocation) throw new Error()
      const result = await new Promise<GeolocationPosition>((resolve,reject) =>
        navigator.geolocation.getCurrentPosition(resolve,reject,{ enableHighAccuracy:true, maximumAge:0, timeout:15_000 }))
      if (!current()) return
      const {latitude,longitude,accuracy} = result.coords
      const timestamp = result.timestamp
      if (![latitude,longitude,accuracy,timestamp].every(Number.isFinite) || Math.abs(latitude)>90 || Math.abs(longitude)>180
        || accuracy<=0 || accuracy>100_000 || Date.now()-timestamp>30_000 || timestamp>Date.now()+1000) throw new Error()
      const after = await confirmDuty()
      if (!current()) return
      if (after !== before || Date.now()-timestamp>30_000) throw new Error()
      setReading({ status:'captured', message:'Single reading at ' + new Date(timestamp).toLocaleTimeString()
        + ' · approximate accuracy ' + Math.ceil(accuracy) + ' m. The server checks distance on save.',
      position: {latitude,longitude,accuracy,timestamp,dutyId:before} })
    } catch (error) {
      if (!current()) return
      const denied = !!error && typeof error === 'object' && 'code' in error && error.code === 1
      setReading(denied
        ? { status:'declined', message:'GPS permission denied. Allow location and retry, or continue with location marked declined.' }
        : { status:'unavailable', message:'GPS or active duty could not be verified. Retry, or continue with location marked unavailable. No coordinates will be attached.' })
    }
  }
  return { reading, reset, decline, verify }
}
