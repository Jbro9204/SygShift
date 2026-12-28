import { createContext } from 'react'

// No network request or session contents beyond the current shell's effective permissions.
// Missing, blocked or unverified access must leave every existing local workflow usable.
export const RelatedWorkPermissions = createContext<readonly string[]>([])
