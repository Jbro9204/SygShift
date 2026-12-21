import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { bindRecoveryOwner, createScopedRecovery, disabledRecovery } from '../lib/scopedRecovery'

export const RecoveryContext = createContext(disabledRecovery)

export function useRecoveryBinding(owner: string, pathname: string) {
  useLayoutEffect(() => {
    if (owner) bindRecoveryOwner(owner)
  }, [owner])
  return useMemo(() => createScopedRecovery(owner, pathname), [owner, pathname])
}

export function useScopedRecovery() {
  return useContext(RecoveryContext)
}

// Only persist the typed query; never cache results, an employee selection
// or an action. Read during initialization so an empty render cannot erase it.
export function useRecoveredSearch(key: string, enabled = true, allow?: (value: string) => boolean) {
  const binding = useScopedRecovery()
  const recovery = enabled ? binding : disabledRecovery
  const id = 'search:' + key
  const scope = recovery.scopeKey + ':' + id
  function initial() {
    const raw = recovery.read<unknown>(id)
    return { scope, value: typeof raw === 'string' && raw.length <= 512 && (!allow || allow(raw)) ? raw : '' }
  }
  const [state, setState] = useState(initial)
  if (state.scope !== scope) setState(initial())
  const change = useCallback((value: string) => {
    setState({ scope, value })
    if (value.trim() && value.length <= 512 && (!allow || allow(value))) recovery.write(id, value)
    else recovery.remove(id)
  }, [scope, recovery, id, allow])
  return [state.scope === scope ? state.value : '', change] as const
}
