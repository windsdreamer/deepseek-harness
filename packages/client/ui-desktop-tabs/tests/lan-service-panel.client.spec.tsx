// @vitest-environment jsdom

import { useSyncExternalStore } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanServicePanel } from '../src/client/LanServicePanel.tsx'
import { LanServiceController, type LanServiceViewState } from '../src/client/lan-service.ts'
import { en } from '../src/client/locales.ts'
import type {
  DesktopLanServiceBridge,
  DesktopLanServiceErrorCode,
  DesktopLanServiceResult,
  DesktopLanServiceStatus,
} from '../src/types.ts'

afterEach(cleanup)

function status(remoteMode = true): DesktopLanServiceStatus {
  return {
    remoteMode,
    listening: remoteMode,
    bindIp: '10.99.150.125',
    port: 3080,
    firewall: { kind: 'managed', exists: remoteMode, enabled: remoteMode },
    serviceRunning: true,
  }
}

function okStatus(value: DesktopLanServiceStatus): DesktopLanServiceResult<DesktopLanServiceStatus> {
  return { ok: true, value }
}

function failure(code: DesktopLanServiceErrorCode): DesktopLanServiceResult<never> {
  return { ok: false, error: { code } }
}

function okLink(): DesktopLanServiceResult<null> {
  return { ok: true, value: null }
}

function mount(controller: LanServiceController) {
  const props: Parameters<typeof LanServicePanel>[0] = {
    t: (key: keyof typeof en) => en[key],
    useService: (selector: (snapshot: LanServiceViewState) => unknown) =>
      selector(useSyncExternalStore(listener => controller.store.subscribe(listener), controller.getSnapshot)),
    refresh: () => controller.refresh(),
    setRemoteMode: (enabled: boolean) => controller.setRemoteMode(enabled),
    copyLoginLink: () => controller.copyLoginLink(),
  } as never
  render(<LanServicePanel {...props} />)
}

describe('LanServicePanel', () => {
  it('renders the retained status immediately when the panel reopens', async () => {
    const bridge: DesktopLanServiceBridge = {
      status: vi.fn(async () => okStatus(status(true))),
      setRemoteMode: vi.fn(async () => okStatus(status(true))),
      copyLoginLink: vi.fn(async () => okLink()),
    }
    const controller = new LanServiceController(bridge)
    await controller.refresh()
    mount(controller)
    expect(screen.queryByText('Reading remote service status…')).toBeNull()
    const toggle = screen.getByRole('switch', { name: 'Allow LAN access' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })

  it('loads the remote-service status, copies its link, and persists a toggle', async () => {
    let current = status(true)
    const statusMock = vi.fn(async () => okStatus(current))
    const setRemoteModeMock = vi.fn(async (enabled: boolean) => {
      current = status(enabled)
      return okStatus(current)
    })
    const copyLoginLinkMock = vi.fn(async () => okLink())
    const bridge: DesktopLanServiceBridge = {
      status: statusMock,
      setRemoteMode: setRemoteModeMock,
      copyLoginLink: copyLoginLinkMock,
    }
    const controller = new LanServiceController(bridge)
    mount(controller)
    const toggle = await screen.findByRole('switch', { name: 'Allow LAN access' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('10.99.150.125:3080')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy login link' }))
    await waitFor(() => { expect(copyLoginLinkMock).toHaveBeenCalledOnce() })
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    fireEvent.click(toggle)
    await waitFor(() => { expect(setRemoteModeMock).toHaveBeenCalledWith(false) })
    await waitFor(() => { expect(toggle.getAttribute('aria-checked')).toBe('false') })
  })

  it('shows an actionable failure when the local management service is unavailable', async () => {
    const bridge: DesktopLanServiceBridge = {
      status: vi.fn(async () => failure('unavailable')),
      setRemoteMode: vi.fn(async () => okStatus(status())),
      copyLoginLink: vi.fn(async () => okLink()),
    }
    const controller = new LanServiceController(bridge)
    mount(controller)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('The desktop remote service is currently unavailable')
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('reports a system-managed firewall without blocking remote mode', async () => {
    const current: DesktopLanServiceStatus = {
      ...status(true),
      firewall: { kind: 'system', enabled: true },
    }
    const bridge: DesktopLanServiceBridge = {
      status: vi.fn(async () => okStatus(current)),
      setRemoteMode: vi.fn(async () => okStatus(current)),
      copyLoginLink: vi.fn(async () => okLink()),
    }
    const controller = new LanServiceController(bridge)
    mount(controller)
    const toggle = await screen.findByRole('switch', { name: 'Allow LAN access' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Managed by the system')).toBeTruthy()
    expect(screen.getByText(/system firewall is on/u)).toBeTruthy()
    expect(screen.queryByText(/Applying the change/u)).toBeNull()
  })

  it('localizes an unsupported-platform refusal', async () => {
    const bridge: DesktopLanServiceBridge = {
      status: vi.fn(async () => okStatus(status(false))),
      setRemoteMode: vi.fn(async () => failure('unsupported')),
      copyLoginLink: vi.fn(async () => okLink()),
    }
    const controller = new LanServiceController(bridge)
    mount(controller)
    fireEvent.click(await screen.findByRole('switch', { name: 'Allow LAN access' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('The remote service is not supported on this platform.')
  })
})
