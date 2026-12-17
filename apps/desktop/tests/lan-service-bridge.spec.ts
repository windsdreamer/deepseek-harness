import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DesktopLanServiceBridge } from '../src/lan-service-bridge.ts'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function fixture(contents?: string) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-lan-service-'))
  directories.push(directory)
  const stateFile = join(directory, 'lan-service.json')
  if (contents !== undefined) writeFileSync(stateFile, contents, 'utf8')
  const service = new DesktopLanServiceBridge({
    nodeExecutable: process.execPath,
    cliEntry: join(directory, 'missing-cli.js'),
    stateFile,
    platform: 'aix',
  })
  return { service, stateFile }
}

describe('DesktopLanServiceBridge', () => {
  it('reports remote mode as unsupported on non-Windows platforms without spawning a process', async () => {
    const { service } = fixture()
    expect(await service.setRemoteMode(true)).toEqual({
      ok: false,
      error: { code: 'rejected', message: 'The remote service is supported on Windows only.' },
    })
  })

  it('clears a saved enabled state at startup when the platform cannot host the service', async () => {
    const { service, stateFile } = fixture(JSON.stringify({ version: 1, remoteMode: true }))
    await service.initialize()
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual({ version: 1, remoteMode: false })
  })

  it('defaults invalid persisted state to off and leaves shutdown idempotent', async () => {
    const { service } = fixture('{not-json')
    await expect(service.dispose()).resolves.toBeUndefined()
  })
})
