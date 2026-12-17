// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopBrowserBridge, DesktopBrowserLeaseId } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import { LanClientsOverlay } from '../src/client/LanClientsOverlay.tsx'
import { en } from '../src/client/locales.ts'
import type { DesktopTabsState } from '../src/client/lan-connections.ts'

afterEach(cleanup)

const state: DesktopTabsState = {
  connections: [{ id: 'lan-a', name: 'Office PC', url: 'http://10.0.0.20:3080/' }],
  openIds: ['lan-a'],
  activeLanId: 'lan-a',
  seeds: { 'lan-a': 'http://10.0.0.20:3080/?token=memory-only' },
}

function mount(browser: DesktopBrowserBridge | undefined, activePanelId = 'lan-client') {
  const props: Parameters<typeof LanClientsOverlay>[0] = {
    t: (key: keyof typeof en) => en[key],
    useTabs: (selector: (snapshot: DesktopTabsState) => unknown) => selector(state),
    usePanelInfo: (selector: (info: { activePanelId: string }) => unknown) => selector({ activePanelId }),
    browser,
  } as never
  return render(<LanClientsOverlay {...props} />)
}

describe('LanClientsOverlay', () => {
  it('creates an isolated webview with the persistent partition and loads the login seed', async () => {
    const lease = 'lease-a' as DesktopBrowserLeaseId
    const release = vi.fn(async () => {})
    const acquirePersistent = vi.fn(async () => ({ lease, partition: 'persist:dsh-client-tabs-test' }))
    const { unmount } = mount({ acquire: vi.fn(), acquirePersistent, release, onOpenRequested: vi.fn() })
    await waitFor(() => { expect(acquirePersistent).toHaveBeenCalledWith('http://10.0.0.20:3080/') })
    const webview = document.querySelector('webview') as HTMLElement & { loadURL: ReturnType<typeof vi.fn> }
    expect(webview.getAttribute('partition')).toBe('persist:dsh-client-tabs-test')
    expect(webview.getAttribute('src')).toBe('about:blank#lease-a')
    webview.loadURL = vi.fn(async () => {})
    webview.dispatchEvent(new Event('dom-ready'))
    await waitFor(() => { expect(webview.loadURL).toHaveBeenCalledWith('http://10.0.0.20:3080/?token=memory-only') })
    webview.dispatchEvent(new Event('did-finish-load'))
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
    unmount()
    await waitFor(() => { expect(release).toHaveBeenCalledWith(lease) })
  })

  it('hides the overlay while another client-level tab is active', () => {
    mount(undefined, 'lan-service')
    const overlay = document.querySelector('[data-lan-client-overlay]')
    expect(overlay?.getAttribute('data-active')).toBeNull()
    expect(overlay?.getAttribute('aria-hidden')).toBe('true')
  })
})
