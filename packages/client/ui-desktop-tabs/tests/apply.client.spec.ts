import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopTabs } from '../src/client/DesktopTabs.tsx'
import type { DesktopTabsInjected, LanConnectionsPanelInjected } from '../src/client/contract.ts'
import { LanClientBackdrop, LanClientsOverlay } from '../src/client/LanClientsOverlay.tsx'
import { LanConnectionsPanel } from '../src/client/LanConnectionsPanel.tsx'
import { LanServicePanel } from '../src/client/LanServicePanel.tsx'
import { apply, inject } from '../src/client/index.ts'

afterEach(() => { vi.unstubAllGlobals() })

interface RegisteredSlot {
  readonly name: string
  readonly key?: string
  readonly locale?: string
  readonly inject?: () => unknown
}

function context() {
  const unregister = (): void => {}
  const register = vi.fn((_options: RegisteredSlot, _component: unknown) => unregister)
  const injectSlot = vi.fn((_name: string, setup: () => () => void) => setup())
  const localeRegister = vi.fn((_namespace: string, _dictionaries: Record<string, Record<string, string>>) => unregister)
  const selectPanel = vi.fn()
  const panelInfo = { getSnapshot: () => ({ activePanelId: null }) }
  return {
    ctx: {
      effect: (callback: () => () => void) => { callback() },
      layout: { selectPanel, panelInfo },
      locale: { register: localeRegister },
      slots: { inject: injectSlot, register },
    } as never,
    register,
    injectSlot,
    localeRegister,
    selectPanel,
  }
}

const bridge = { status: vi.fn(), setRemoteMode: vi.fn() }

describe('ui-desktop-tabs apply', () => {
  it('requires slots, locale, and layout', () => {
    expect(inject).toEqual(['slots', 'locale', 'layout'])
  })

  it('stays absent from non-Desktop pages, including LAN-hosted pages', () => {
    const b = context()
    apply(b.ctx)
    expect(b.localeRegister).not.toHaveBeenCalled()
    expect(b.register).not.toHaveBeenCalled()
    expect(b.injectSlot).not.toHaveBeenCalled()
  })

  it('registers the tabs, manager, clients, and switch targets only in the Desktop shell', () => {
    vi.stubGlobal('dshDesktop', { lanService: bridge })
    const b = context()
    apply(b.ctx)
    expect(b.localeRegister).toHaveBeenCalledTimes(1)
    expect(b.localeRegister.mock.calls[0]?.[0]).toBe('desktopTabs')
    expect(Object.keys(b.localeRegister.mock.calls[0]?.[1] ?? {}).sort()).toEqual(['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'])
    expect(b.injectSlot.mock.calls.map(call => call[0])).toEqual(['main', 'main', 'main', 'shell.header', 'shell.overlay'])
    const registrations = b.register.mock.calls
    expect(registrations[0]?.[0]).toMatchObject({ name: 'main', key: 'lan-service', locale: 'desktopTabs' })
    expect(registrations[0]?.[1]).toBe(LanServicePanel)
    expect(registrations[1]?.[0]).toMatchObject({ name: 'main', key: 'lan-connections', locale: 'desktopTabs' })
    expect(registrations[1]?.[1]).toBe(LanConnectionsPanel)
    expect(registrations[2]?.[0]).toMatchObject({ name: 'main', key: 'lan-client' })
    expect(registrations[2]?.[1]).toBe(LanClientBackdrop)
    expect(registrations[3]?.[0]).toMatchObject({ name: 'shell.header', locale: 'desktopTabs' })
    expect(registrations[3]?.[1]).toBe(DesktopTabs)
    expect(registrations[4]?.[0]).toMatchObject({ name: 'shell.overlay', id: 'desktop-lan-clients', locale: 'desktopTabs' })
    expect(registrations[4]?.[1]).toBe(LanClientsOverlay)
    const show = registrations[3]?.[0].inject?.() as DesktopTabsInjected
    show.showCurrent()
    expect(b.selectPanel).toHaveBeenLastCalledWith(null)
    show.showRemoteService()
    expect(b.selectPanel).toHaveBeenLastCalledWith('lan-service')
    show.showLanConnections()
    expect(b.selectPanel).toHaveBeenLastCalledWith('lan-connections')
    const manager = registrations[1]?.[0].inject?.() as LanConnectionsPanelInjected
    const added = manager.addConnection('Office PC', 'http://10.0.0.20:3080/?token=memory-only')
    expect(added.ok).toBe(true)
    if (!added.ok) throw new Error('expected the connection to be added')
    expect(b.selectPanel).toHaveBeenLastCalledWith('lan-client')
    const state = show.hooks.tabs.getSnapshot()
    expect(state.connections).toEqual([{ id: added.id, name: 'Office PC', url: 'http://10.0.0.20:3080/' }])
    expect(state.openIds).toEqual([added.id])
    expect(state.seeds[added.id]).toBe('http://10.0.0.20:3080/?token=memory-only')
    show.closeLanTab(added.id)
    expect(show.hooks.tabs.getSnapshot().connections).toHaveLength(1)
    expect(show.hooks.tabs.getSnapshot().openIds).toEqual([])
  })
})
