// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopTabs } from '../src/client/DesktopTabs.tsx'
import { en } from '../src/client/locales.ts'
import type { DesktopTabsState } from '../src/client/lan-connections.ts'

afterEach(cleanup)

const empty: DesktopTabsState = { connections: [], openIds: [], activeLanId: null, seeds: {}, statuses: {} }

function mount(activePanelId: string | null, state: DesktopTabsState = empty) {
  const showCurrent = vi.fn()
  const showRemoteService = vi.fn()
  const showLanConnections = vi.fn()
  const showLanTab = vi.fn()
  const closeLanTab = vi.fn()
  const props: Parameters<typeof DesktopTabs>[0] = {
    t: (key: keyof typeof en, parameters?: { name?: string }) => en[key].replace('{name}', parameters?.name ?? '{name}'),
    useTabs: (selector: (snapshot: DesktopTabsState) => unknown) => selector(state),
    usePanelInfo: (selector: (info: { activePanelId: string | null }) => unknown) => selector({ activePanelId }),
    showCurrent,
    showRemoteService,
    showLanConnections,
    showLanTab,
    closeLanTab,
  } as never
  render(<DesktopTabs {...props} />)
  return { showCurrent, showRemoteService, showLanConnections, showLanTab, closeLanTab }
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
