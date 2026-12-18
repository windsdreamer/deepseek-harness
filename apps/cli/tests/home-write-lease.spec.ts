import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireHomeWriteLease } from '../src/home-write-lease.ts'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function home(): { directory: string; lease: string } {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-home-lease-'))
  directories.push(directory)
  return { directory, lease: join(directory, '.host-writer.lock') }
}

function deadPid(): number {
  for (let pid = 2_000_000; pid < 2_100_000; pid += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return pid
    }
  }
  throw new Error('no unused PID available for the lease test')
}

describe('acquireHomeWriteLease', () => {
  it('owns the home until released and prevents a second live Host', () => {
    const { directory, lease } = home()
    const release = acquireHomeWriteLease(directory)
    expect(readFileSync(lease, 'utf8')).toContain(`"pid":${String(process.pid)}`)
    expect(() => acquireHomeWriteLease(directory)).toThrow(/another DSH Host/)
    release()
    expect(existsSync(lease)).toBe(false)
    expect(() => {
      const releaseAgain = acquireHomeWriteLease(directory)
      releaseAgain()
    }).not.toThrow()
  })

  it('replaces a lease whose recorded process is gone', () => {
    const { directory, lease } = home()
    writeFileSync(lease, JSON.stringify({ version: 1, pid: deadPid() }), 'utf8')
    const release = acquireHomeWriteLease(directory)
    expect(readFileSync(lease, 'utf8')).toContain(`"pid":${String(process.pid)}`)
    release()
  })

  it('does not delete a malformed lease without an operator decision', () => {
    const { directory, lease } = home()
    writeFileSync(lease, 'not-json', 'utf8')
    expect(() => acquireHomeWriteLease(directory)).toThrow(/does not identify a running DSH Host/)
    expect(existsSync(lease)).toBe(true)
  })
})
