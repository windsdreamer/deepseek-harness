// @vitest-environment jsdom

import type { ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopTabs } from '../src/client/DesktopTabs.tsx'
import { en } from '../src/client/locales.ts'
import type { DesktopTabsState } from '../src/client/lan-connections.ts'
import type { LanServiceViewState } from '../src/client/lan-service.ts'
import type { DesktopLanServiceStatus } from '../src/types.ts'

afterEach(cleanup)

const empty: DesktopTabsState = { connections: [], openIds: [], activeLanId: null, seeds: {}, statuses: {} }
const idleService: LanServiceViewState = { status: undefined, failure: undefined, busy: false }

function serviceStatus(overrides: Partial<DesktopLanServiceStatus> = {}): DesktopLanServiceStatus {
  return {
    remoteMode: false,
    listening: false,
    bindIp: '192.168.1.20',
    port: 3080,
    firewall: { kind: 'managed', exists: false, enabled: false },
    serviceRunning: true,
    ...overrides,
  }
}

function mount(
  activePanelId: string | null,
  state: DesktopTabsState = empty,
  options: { connection?: ConnectionState | undefined; service?: LanServiceViewState } = {},
) {
  const showCurrent = vi.fn()
  const showRemoteService = vi.fn()
  const showLanConnections = vi.fn()
  const showLanTab = vi.fn()
  const closeLanTab = vi.fn()
  const renderSlot = vi.fn((key: string) => key === 'desktop.tabs.leading' ? <div data-testid="tabs-leading" /> : null)
  const connection = 'connection' in options ? options.connection : 'connected'
  const service = options.service ?? idleService
  const props: Parameters<typeof DesktopTabs>[0] = {
    t: (key: keyof typeof en, parameters?: { name?: string }) => en[key].replace('{name}', parameters?.name ?? '{name}'),
    useTabs: (selector: (snapshot: DesktopTabsState) => unknown) => selector(state),
    useService: (selector: (snapshot: LanServiceViewState) => unknown) => selector(service),
    useConnection: (selector: (snapshot: ConnectionState | undefined) => unknown) => selector(connection),
    usePanelInfo: (selector: (info: { activePanelId: string | null }) => unknown) => selector({ activePanelId }),
    showCurrent,
    showRemoteService,
    showLanConnections,
    showLanTab,
    closeLanTab,
    renderSlot,
  } as never
  render(<DesktopTabs {...props} />)
  return { showCurrent, showRemoteService, showLanConnections, showLanTab, closeLanTab, renderSlot }
}

describe('DesktopTabs', () => {
  it('shows the current client and remote service tabs with the current client selected first', () => {
    mount(null)
    const list = screen.getByRole('tablist', { name: 'Client tabs' })
    const current = screen.getByRole('tab', { name: 'Current client' })
    const remote = screen.getByRole('tab', { name: 'Remote service' })
    expect(list.contains(current)).toBe(true)
    expect(list.contains(remote)).toBe(true)
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(remote.getAttribute('aria-selected')).toBe('false')
    expect(current.getAttribute('data-desktop-tab')).toBe('current')
  })

  it('renders the leading slot before the client tabs', () => {
    const { renderSlot } = mount(null)
    expect(renderSlot).toHaveBeenCalledWith('desktop.tabs.leading', {})
    const leading = screen.getByTestId('tabs-leading')
    const list = screen.getByRole('tablist', { name: 'Client tabs' })
    expect(leading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('selects the remote service tab when its main panel is active', () => {
    const { showCurrent, showRemoteService } = mount('lan-service')
    const current = screen.getByRole('tab', { name: 'Current client' })
    const remote = screen.getByRole('tab', { name: 'Remote service' })
    expect(current.getAttribute('aria-selected')).toBe('false')
    expect(remote.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(current)
    fireEvent.click(remote)
    expect(showCurrent).toHaveBeenCalledOnce()
    expect(showRemoteService).toHaveBeenCalledOnce()
  })

  it('mirrors the browser connection state on the current client tab', () => {
    const cases: Array<[ConnectionState | undefined, string, string]> = [
      ['connected', 'online', 'Online'],
      ['connecting', 'loading', 'Connecting'],
      [undefined, 'loading', 'Connecting'],
      ['disconnected', 'offline', 'Offline'],
    ]
    for (const [connection, status, title] of cases) {
      mount(null, empty, { connection })
      const tab = screen.getByRole('tab', { name: 'Current client' })
      expect(tab.getAttribute('data-tab-status')).toBe(status)
      expect(tab.getAttribute('title')).toBe(title)
      expect(document.getElementById(tab.getAttribute('aria-describedby') ?? '')?.textContent).toBe(title)
      cleanup()
    }
  })

  it('derives the remote service tab status from loading, applying, and observed states', () => {
    const cases: Array<[LanServiceViewState, string, string]> = [
      [idleService, 'loading', 'Connecting'],
      [{ status: undefined, failure: { code: 'unavailable' }, busy: false }, 'offline', 'Offline'],
      [{ status: serviceStatus({ remoteMode: true, listening: false }), failure: undefined, busy: false }, 'loading', 'Connecting'],
      [{ status: serviceStatus({ remoteMode: true, listening: true, firewall: { kind: 'system', enabled: false } }), failure: undefined, busy: false }, 'online', 'Online'],
      [{ status: serviceStatus({ remoteMode: true, listening: true, firewall: { kind: 'system', enabled: false } }), failure: undefined, busy: true }, 'loading', 'Connecting'],
      [{ status: serviceStatus({ remoteMode: false, listening: false }), failure: undefined, busy: false }, 'offline', 'Offline'],
    ]
    for (const [service, status, title] of cases) {
      mount(null, empty, { service })
      const tab = screen.getByRole('tab', { name: 'Remote service' })
      expect(tab.getAttribute('data-tab-status')).toBe(status)
      expect(tab.getAttribute('title')).toBe(title)
      expect(document.getElementById(tab.getAttribute('aria-describedby') ?? '')?.textContent).toBe(title)
      cleanup()
    }
  })

  it('renders open LAN connections as named tabs and keeps closed saved connections out of the strip', () => {
    const state: DesktopTabsState = {
      connections: [
        { id: 'lan-a', name: 'Design PC', url: 'http://10.0.0.20:3080/' },
        { id: 'lan-b', name: 'Test PC', url: 'http://10.0.0.21:3080/' },
        { id: 'lan-c', name: 'Closed PC', url: 'http://10.0.0.22:3080/' },
        { id: 'lan-d', name: 'Pending PC', url: 'http://10.0.0.23:3080/' },
      ],
      openIds: ['lan-a', 'lan-b', 'lan-d'],
      activeLanId: 'lan-b',
      seeds: {},
      statuses: { 'lan-a': 'online', 'lan-b': 'offline' },
    }
    const { showLanTab, closeLanTab, showLanConnections } = mount('lan-client', state)
    const first = screen.getByRole('tab', { name: 'Design PC' })
    const second = screen.getByRole('tab', { name: 'Test PC' })
    expect(first.getAttribute('aria-selected')).toBe('false')
    expect(second.getAttribute('aria-selected')).toBe('true')
    const pending = screen.getByRole('tab', { name: 'Pending PC' })
    expect(first.getAttribute('data-lan-status')).toBe('online')
    expect(first.getAttribute('title')).toBe('Online')
    expect(document.getElementById(first.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Online')
    expect(second.getAttribute('data-lan-status')).toBe('offline')
    expect(second.getAttribute('title')).toBe('Offline')
    expect(document.getElementById(second.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Offline')
    expect(pending.getAttribute('data-lan-status')).toBe('loading')
    expect(pending.getAttribute('title')).toBe('Connecting')
    expect(screen.queryByRole('tab', { name: 'Closed PC' })).toBeNull()
    fireEvent.click(first)
    expect(showLanTab).toHaveBeenCalledWith('lan-a')
    fireEvent.click(screen.getByRole('button', { name: 'Close Test PC' }))
    expect(closeLanTab).toHaveBeenCalledWith('lan-b')
    fireEvent.click(screen.getByRole('button', { name: 'Add LAN DSH' }))
    expect(showLanConnections).toHaveBeenCalledOnce()
  })
})
