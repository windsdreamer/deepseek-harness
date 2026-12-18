import { describe, expect, it, vi } from 'vitest'
import { LanServiceController } from '../src/client/lan-service.ts'
import type {
  DesktopLanServiceBridge,
  DesktopLanServiceErrorCode,
  DesktopLanServiceResult,
  DesktopLanServiceStatus,
} from '../src/types.ts'

function status(remoteMode = true): DesktopLanServiceStatus {
  return {
    remoteMode,
    listening: remoteMode,
    bindIp: '10.0.0.5',
    port: 3080,
    firewall: { kind: 'managed', exists: remoteMode, enabled: remoteMode },
    serviceRunning: remoteMode,
  }
}

function failure(code: DesktopLanServiceErrorCode): DesktopLanServiceResult<never> {
  return { ok: false, error: { code } }
}

function bridge() {
  return {
    status: vi.fn(async (): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>> => ({ ok: true, value: status() })),
    setRemoteMode: vi.fn(async (_enabled: boolean): Promise<DesktopLanServiceResult<DesktopLanServiceStatus>> =>
      ({ ok: true, value: status() })),
    copyLoginLink: vi.fn(async (): Promise<DesktopLanServiceResult<null>> => ({ ok: true, value: null })),
  } satisfies DesktopLanServiceBridge
}

describe('LanServiceController', () => {
  it('publishes status and clears or records failures across refreshes', async () => {
    const fake = bridge()
    const controller = new LanServiceController(fake)
    await controller.refresh()
    expect(controller.getSnapshot()).toEqual({ status: status(), failure: undefined, busy: false })

    fake.status.mockResolvedValueOnce(failure('timeout'))
    await controller.refresh()
    expect(controller.getSnapshot().status).toBeUndefined()
    expect(controller.getSnapshot().failure).toEqual({ code: 'timeout' })

    fake.status.mockResolvedValueOnce({ ok: true, value: status(false) })
    await controller.refresh()
    expect(controller.getSnapshot()).toEqual({ status: status(false), failure: undefined, busy: false })
  })

  it('tracks toggle busy state, keeps status on failure, and clears busy', async () => {
    const fake = bridge()
    const controller = new LanServiceController(fake)
    await controller.refresh()
    let resolveToggle!: (result: DesktopLanServiceResult<DesktopLanServiceStatus>) => void
    fake.setRemoteMode.mockImplementationOnce(async () => await new Promise<DesktopLanServiceResult<DesktopLanServiceStatus>>((resolve) => {
      resolveToggle = resolve
    }))
    const pending = controller.setRemoteMode(false)
    await Promise.resolve()
    expect(controller.getSnapshot().busy).toBe(true)
    resolveToggle({ ok: false, error: { code: 'rejected' } })
    await pending
    expect(controller.getSnapshot()).toMatchObject({ status: status(), failure: { code: 'rejected' }, busy: false })
  })

  it('maps a rejected bridge call to invalid-response', async () => {
    const fake = bridge()
    fake.status.mockRejectedValueOnce(new Error('ipc down'))
    fake.setRemoteMode.mockRejectedValueOnce(new Error('ipc down'))
    fake.copyLoginLink.mockRejectedValueOnce(new Error('ipc down'))
    const controller = new LanServiceController(fake)
    await controller.refresh()
    expect(controller.getSnapshot().failure).toEqual({ code: 'invalid-response' })
    expect(await controller.copyLoginLink()).toBe(false)
    expect(controller.getSnapshot().failure).toEqual({ code: 'invalid-response' })
    await controller.setRemoteMode(true)
    expect(controller.getSnapshot()).toMatchObject({ failure: { code: 'invalid-response' }, busy: false })
  })

  it('reports the clipboard outcome and clears the previous failure on success', async () => {
    const fake = bridge()
    const controller = new LanServiceController(fake)
    fake.copyLoginLink.mockResolvedValueOnce(failure('unavailable'))
    expect(await controller.copyLoginLink()).toBe(false)
    expect(controller.getSnapshot().failure).toEqual({ code: 'unavailable' })
    expect(await controller.copyLoginLink()).toBe(true)
    expect(controller.getSnapshot().failure).toBeUndefined()
  })

  it('stops publishing after disposal', async () => {
    const fake = bridge()
    const controller = new LanServiceController(fake)
    controller.dispose()
    await controller.refresh()
    expect(controller.getSnapshot()).toEqual({ status: undefined, failure: undefined, busy: false })
  })
})
