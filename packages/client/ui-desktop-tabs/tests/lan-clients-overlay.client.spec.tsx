// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopBrowserBridge, DesktopBrowserLeaseId } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import { LanClientsOverlay } from '../src/client/LanClientsOverlay.tsx'
import { en } from '../src/client/locales.ts'
import type { DesktopTabsState, LanClientStatus } from '../src/client/lan-connections.ts'

afterEach(cleanup)

const state: DesktopTabsState = {
  connections: [{ id: 'lan-a', name: 'Office PC', url: 'http://10.0.0.20:3080/' }],
  openIds: ['lan-a'],
  activeLanId: 'lan-a',
  seeds: { 'lan-a': 'http://10.0.0.20:3080/?token=memory-only' },
  statuses: {},
}

function mount(browser: DesktopBrowserBridge | undefined, activePanelId = 'lan-client') {
  const setClientStatus = vi.fn((_id: string, _status: LanClientStatus | undefined) => {})
  const props: Parameters<typeof LanClientsOverlay>[0] = {
    t: (key: keyof typeof en) => en[key],
    useTabs: (selector: (snapshot: DesktopTabsState) => unknown) => selector(state),
    usePanelInfo: (selector: (info: { activePanelId: string }) => unknown) => selector({ activePanelId }),
    browser,
    setClientStatus,
  } as never
  const view = render(<LanClientsOverlay {...props} />)
  return { ...view, setClientStatus }
}

describe('LanClientsOverlay', () => {
  it('creates an isolated webview with the persistent partition and loads the login seed', async () => {
    const lease = 'lease-a' as DesktopBrowserLeaseId
    const release = vi.fn(async () => {})
    const acquirePersistent = vi.fn(async () => ({ lease, partition: 'persist:dsh-client-tabs-test' }))
    const { unmount, setClientStatus } = mount({ acquire: vi.fn(), acquirePersistent, release, onOpenRequested: vi.fn() })
    await waitFor(() => { expect(acquirePersistent).toHaveBeenCalledWith('http://10.0.0.20:3080/') })
    const webview = document.querySelector('webview') as HTMLElement & { loadURL: ReturnType<typeof vi.fn> }
    expect(webview.getAttribute('partition')).toBe('persist:dsh-client-tabs-test')
    expect(webview.getAttribute('src')).toBe('about:blank#lease-a')
    expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'loading')
    webview.loadURL = vi.fn(async () => {})
    webview.dispatchEvent(new Event('dom-ready'))
    await waitFor(() => { expect(webview.loadURL).toHaveBeenCalledWith('http://10.0.0.20:3080/?token=memory-only') })
    webview.dispatchEvent(new Event('did-finish-load'))
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
    expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'online')
    unmount()
    await waitFor(() => { expect(release).toHaveBeenCalledWith(lease) })
  })

  it('hides the overlay while another client-level tab is active', async () => {
    const { setClientStatus } = mount(undefined, 'lan-service')
    const overlay = document.querySelector('[data-lan-client-overlay]')
    expect(overlay?.getAttribute('data-active')).toBeNull()
    expect(overlay?.getAttribute('aria-hidden')).toBe('true')
    await waitFor(() => { expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'offline') })
  })

  it('reports offline when a guest load fails', async () => {
    const lease = 'lease-a' as DesktopBrowserLeaseId
    const acquirePersistent = vi.fn(async () => ({ lease, partition: 'persist:dsh-client-tabs-test' }))
    const { setClientStatus } = mount({ acquire: vi.fn(), acquirePersistent, release: vi.fn(async () => {}), onOpenRequested: vi.fn() })
    await waitFor(() => { expect(acquirePersistent).toHaveBeenCalled() })
    const webview = document.querySelector('webview') as HTMLElement & { loadURL: ReturnType<typeof vi.fn> }
    webview.loadURL = vi.fn(async () => {})
    webview.dispatchEvent(new Event('dom-ready'))
    await waitFor(() => { expect(webview.loadURL).toHaveBeenCalled() })
    webview.dispatchEvent(Object.assign(new Event('did-fail-load'), { isMainFrame: true, errorCode: -106 }))
    await waitFor(() => { expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'offline') })
    expect(screen.getByRole('alert').textContent).toContain('This remote DSH could not be loaded')
  })

  it('marks a loaded guest offline after repeated failed probes and online again after recovery', async () => {
    vi.useFakeTimers()
    try {
      const lease = 'lease-a' as DesktopBrowserLeaseId
      const acquirePersistent = vi.fn(async () => ({ lease, partition: 'persist:dsh-client-tabs-test' }))
      const { setClientStatus, unmount } = mount({
        acquire: vi.fn(),
        acquirePersistent,
        release: vi.fn(async () => {}),
        onOpenRequested: vi.fn(),
      })
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      await act(async () => { await Promise.resolve() })
      const webview = document.querySelector('webview') as HTMLElement & { loadURL: ReturnType<typeof vi.fn>; executeJavaScript: ReturnType<typeof vi.fn> }
      expect(webview).toBeTruthy()
      webview.loadURL = vi.fn(async () => {})
      const executeJavaScript = vi.fn(async () => false)
      webview.executeJavaScript = executeJavaScript
      await act(async () => {
        webview.dispatchEvent(new Event('dom-ready'))
        await vi.advanceTimersByTimeAsync(0)
      })
      await act(async () => { webview.dispatchEvent(new Event('did-finish-load')) })
      expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'online')
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(setClientStatus).not.toHaveBeenCalledWith('lan-a', 'offline')
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(setClientStatus).toHaveBeenCalledWith('lan-a', 'offline')
      expect(screen.getByRole('alert')).toBeTruthy()
      executeJavaScript.mockResolvedValue(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(setClientStatus).toHaveBeenLastCalledWith('lan-a', 'online')
      expect(screen.queryByRole('alert')).toBeNull()
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})
