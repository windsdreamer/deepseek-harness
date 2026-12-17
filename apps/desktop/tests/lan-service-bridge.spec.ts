import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopHostLanAccessSnapshot } from '@deepseek-ai/dsh-desktop-host/types'
import { DesktopLanServiceBridge, type DesktopLanServiceHost } from '../src/lan-service-bridge.ts'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const enabled: DesktopHostLanAccessSnapshot = {
  listening: true,
  bindIp: '10.0.0.5',
  port: 3080,
  origin: 'http://10.0.0.5:3080',
  loginUrl: 'http://10.0.0.5:3080/?token=must-not-leave-main',
}
const disabled: DesktopHostLanAccessSnapshot = { listening: false, bindIp: null, port: null, origin: null, loginUrl: null }

function fixture(contents?: string, platform: NodeJS.Platform = 'win32') {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-lan-service-'))
  directories.push(directory)
  const stateFile = join(directory, 'lan-service.json')
  if (contents !== undefined) writeFileSync(stateFile, contents, 'utf8')
  const service = new DesktopLanServiceBridge({
    stateFile,
    platform,
    findAddress: async () => '10.0.0.5',
    firewall: {
      read: async () => ({ exists: true, enabled: true }),
      ensure: async () => {},
    },
  })
  return { service, stateFile }
}

function fakeHost(initial = disabled): DesktopLanServiceHost & {
  enableLanAccess: ReturnType<typeof vi.fn>
  disableLanAccess: ReturnType<typeof vi.fn>
} {
  let current = initial
  return {
    lanAccessStatus: vi.fn(async () => current),
    enableLanAccess: vi.fn(async () => current = enabled),
    disableLanAccess: vi.fn(async () => current = disabled),
  }
}

describe('DesktopLanServiceBridge', () => {
  it('projects Host listener state without exposing its login credential', async () => {
    const { service } = fixture(JSON.stringify({ version: 1, remoteMode: true }))
    service.attachHost(fakeHost(enabled))
    const result = await service.status()
    expect(result).toEqual({
      ok: true,
      value: {
        remoteMode: true,
        listening: true,
        bindIp: '10.0.0.5',
        port: 3080,
        firewall: { exists: true, enabled: true },
        serviceRunning: true,
      },
    })
    expect(JSON.stringify(result)).not.toContain('token')
    expect(await service.loginLink()).toBe(enabled.loginUrl)
  })

  it('enables the current Host listener and persists only the desired mode', async () => {
    const { service, stateFile } = fixture(undefined, 'win32')
    const host = fakeHost()
    service.attachHost(host)
    const result = await service.setRemoteMode(true)
    expect(host.enableLanAccess).toHaveBeenCalledExactlyOnceWith('10.0.0.5', 3080)
    expect(result.ok && result.value.remoteMode).toBe(true)
    expect(result.ok && result.value.listening).toBe(true)
    expect(result.ok && result.value.serviceRunning).toBe(true)
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual({ version: 1, remoteMode: true })
  })

  it('closes only the Host listener when remote mode turns off', async () => {
    const { service, stateFile } = fixture(JSON.stringify({ version: 1, remoteMode: true }))
    const host = fakeHost(enabled)
    service.attachHost(host)
    const result = await service.setRemoteMode(false)
    expect(host.disableLanAccess).toHaveBeenCalledOnce()
    expect(result.ok && result.value.remoteMode).toBe(false)
    expect(result.ok && result.value.listening).toBe(false)
    expect(result.ok && result.value.serviceRunning).toBe(false)
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual({ version: 1, remoteMode: false })
  })

  it('rejects enabling on non-Windows platforms without calling the Host', async () => {
    const { service } = fixture(undefined, 'aix')
    const host = fakeHost()
    service.attachHost(host)
    expect(await service.setRemoteMode(true)).toEqual({
      ok: false,
      error: { code: 'rejected', message: 'The remote service is supported on Windows only.' },
    })
    expect(host.enableLanAccess).not.toHaveBeenCalled()
  })

  it('restores a saved enabled state after a Host becomes ready', async () => {
    const { service } = fixture(JSON.stringify({ version: 1, remoteMode: true }), 'win32')
    const host = fakeHost()
    service.attachHost(host)
    await service.restoreHost()
    expect(host.enableLanAccess).toHaveBeenCalledExactlyOnceWith('10.0.0.5', 3080)
    expect((await service.status()).ok).toBe(true)
  })

  it('defaults invalid persisted state to off and leaves shutdown idempotent', async () => {
    const { service } = fixture('{not-json')
    await expect(service.dispose()).resolves.toBeUndefined()
  })
})
