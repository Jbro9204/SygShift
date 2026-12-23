import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

// Both production stores use major 17. Only use local binaries; never connect
// to a running service to select or verify a test runtime.
export function releaseDatabaseTools(env = process.env, readVersion = tool =>
  execFileSync(tool, ['--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true })) {
  const windows = process.platform === 'win32'
  const extension = windows ? '.exe' : ''
  const tool = (dir, name) => join(dir, name + extension)
  const candidates = windows ? [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA,'Guardianship-QA','PostgreSQL','17','pgsql','bin'),
    join(env.ProgramFiles || 'C:/Program Files','PostgreSQL','17','bin'),
    ...(env.PATH || env.Path || '').split(';').filter(dir => /[\\/]PostgreSQL[\\/]17[\\/](?:pgsql[\\/])?bin[\\/]?$/i.test(dir)),
  ] : ['/usr/lib/postgresql/17/bin', '/opt/homebrew/opt/postgresql@17/bin']
  const found = env.POSTGRES_BIN || candidates.find(dir => dir && existsSync(tool(dir, 'postgres')))
  if (!found) throw new Error('PostgreSQL 17 required for release QA. Set POSTGRES_BIN to a local v17 bin directory.')
  const directory = resolve(found)
  for (const name of ['postgres','pg_ctl','initdb','psql']) {
    const version = readVersion(tool(directory, name)).trim()
    if (!/\(PostgreSQL\) 17(?:\.|$)/.test(version)) {
      throw new Error('Expected PostgreSQL 17 for ' + name + '; found ' + version)
    }
  }
  return directory
}
