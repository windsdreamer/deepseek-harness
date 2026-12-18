/** One live DSH Host per harness home protects whole-file state from concurrent writers. */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LEASE_FILE = '.host-writer.lock'

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists under another user; only ESRCH proves it is gone.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function readOwner(pidPath: string): { pid: number } | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(pidPath, 'utf8'))
    if (typeof value === 'object' && value !== null && 'pid' in value
      && typeof value.pid === 'number' && Number.isSafeInteger(value.pid) && value.pid > 0) {
      return { pid: value.pid }
    }
  } catch (_unreadableLease) {
    // A malformed lease is reported below rather than silently deleted.
  }
  return undefined
}

/**
 * Acquire the single-writer lease for one harness home. It stays held until
 * the returned release function runs. The file records the owning PID so a
 * process killed without teardown does not block later starts forever.
 * @param home - resolved harness home whose mutable state is owned by this Host.
 * @returns idempotent release function to call during shutdown.
 * @throws when a live DSH Host already owns this home, or a malformed lease needs inspection.
 */
export function acquireHomeWriteLease(home: string): () => void {
  mkdirSync(home, { recursive: true })
  const path = join(home, LEASE_FILE)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(path, JSON.stringify({ version: 1, pid: process.pid, startedAt: new Date().toISOString() }) + '\n', {
        encoding: 'utf8', flag: 'wx', mode: 0o600,
      })
      let released = false
      return () => {
        if (released) return
        released = true
        if (readOwner(path)?.pid === process.pid) rmSync(path, { force: true })
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      // Windows may report EPERM for exclusive-create contention; a present lease confirms that case.
      if (code !== 'EEXIST' && !(code === 'EPERM' && existsSync(path))) throw error
      const owner = readOwner(path)
      if (owner === undefined) {
        throw new Error(`dsh: ${path} exists but does not identify a running DSH Host; remove it only after confirming no DSH is running`)
      }
      if (processIsAlive(owner.pid)) {
        throw new Error(`dsh: another DSH Host (PID ${String(owner.pid)}) is already using ${home}; quit it before starting another`)
      }
      rmSync(path, { force: true })
    }
  }
  throw new Error(`dsh: could not acquire the harness-home writer lease at ${path}`)
}
