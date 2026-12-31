/** Desktop client top-level tabs: local client, remote service, and named LAN DSH clients. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { DesktopBrowserBridge } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import type { DesktopLanServiceBridge } from '../types.ts'
import {
  LAN_CLIENT_PANEL_ID,
  LAN_CONNECTIONS_PANEL_ID,
  REMOTE_SERVICE_PANEL_ID,
  type DesktopTabsInjected,
  type LanConnectionsPanelInjected,
  type LanClientsInjected,
} from './contract.ts'
import { DesktopTabsController, type LanClientStatus } from './lan-connections.ts'
import { LanServiceController } from './lan-service.ts'
import { DesktopTabs } from './DesktopTabs.tsx'
import { LanClientBackdrop, LanClientsOverlay } from './LanClientsOverlay.tsx'
import { LanConnectionsPanel } from './LanConnectionsPanel.tsx'
import { LanServicePanel } from './LanServicePanel.tsx'
import { en, ja, es, fr, de, ru, pt, zh, type DesktopTabsKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Desktop client tab bar copy. */
    desktopTabs: DesktopTabsKey
  }

  interface SlotMap {
    /**
     * Optional entries to the left of the client-level tab strip. Rendered
     * beside the fixed Current client and Remote service tabs, so a plugin can
     * show its own status there without replacing the strip.
     */
    'desktop.tabs.leading': { kind: 'list'; scope: 'root' }
  }
}

/** Services required by the desktop tabs plugin. */
export const inject = ['slots', 'locale', 'layout', 'connection']

/**
 * Register the top-level tabs and remote-service panel only when the packed
 * Desktop preload provides the local service bridge. Web pages, including DSH
 * instances reached over the LAN, keep their original layout.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const desktop = (globalThis as typeof globalThis & {
    dshDesktop?: { readonly lanService?: DesktopLanServiceBridge; readonly browser?: DesktopBrowserBridge }
  }).dshDesktop
  const bridge = desktop?.lanService
  if (bridge === undefined) return
  ctx.effect(() => ctx.locale.register('desktopTabs', { zh, en, ja, es, fr, de, ru, pt }), 'ui-desktop-tabs: dictionaries')
  const tabs = new DesktopTabsController()
  const service = new LanServiceController(bridge)
  void service.refresh()
  ctx.effect(() => () => { service.dispose() }, 'ui-desktop-tabs: remote service')

  const showLanTab = (id: string): void => {
    if (tabs.open(id)) ctx.layout.selectPanel(LAN_CLIENT_PANEL_ID)
  }
  const showLanConnections = (): void => {
    ctx.layout.selectPanel(LAN_CONNECTIONS_PANEL_ID)
  }
  const closeLanTab = (id: string): void => {
    const state = tabs.close(id)
    if (state.activeLanId === null && ctx.layout.panelInfo.getSnapshot().activePanelId === LAN_CLIENT_PANEL_ID) {
      ctx.layout.selectPanel(null)
    }
  }
  const removeConnection = (id: string): void => {
    tabs.remove(id)
    if (tabs.getSnapshot().activeLanId === null && ctx.layout.panelInfo.getSnapshot().activePanelId === LAN_CLIENT_PANEL_ID) {
      ctx.layout.selectPanel(null)
    }
  }
  const addConnection = (name: string, address: string): ReturnType<typeof tabs.add> => {
    const result = tabs.add(name, address)
    if (result.ok) ctx.layout.selectPanel(LAN_CLIENT_PANEL_ID)
    return result
  }
  const openConnection = (id: string): void => { showLanTab(id) }

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: REMOTE_SERVICE_PANEL_ID,
    locale: 'desktopTabs',
    inject: () => ({
      hooks: { service: service.store },
      refresh: () => service.refresh(),
      setRemoteMode: (enabled: boolean) => service.setRemoteMode(enabled),
      copyLoginLink: () => service.copyLoginLink(),
    }),
  }, LanServicePanel))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: LAN_CONNECTIONS_PANEL_ID,
    locale: 'desktopTabs',
    inject: (): LanConnectionsPanelInjected => ({
      hooks: { tabs: tabs.store },
      addConnection,
      renameConnection: (id, name) => tabs.rename(id, name),
      removeConnection,
      openConnection,
    }),
  }, LanConnectionsPanel))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: LAN_CLIENT_PANEL_ID,
  }, LanClientBackdrop))
  ctx.slots.inject('shell.header', () => ctx.slots.register({
    name: 'shell.header',
    children: { 'desktop.tabs.leading': { kind: 'list', scope: 'root' } },
    locale: 'desktopTabs',
    inject: (): DesktopTabsInjected => ({
      hooks: { tabs: tabs.store, service: service.store, connection: ctx.connection.state },
      showCurrent: () => { ctx.layout.selectPanel(null) },
      showRemoteService: () => { ctx.layout.selectPanel(REMOTE_SERVICE_PANEL_ID) },
      showLanConnections,
      showLanTab,
      closeLanTab,
    }),
  }, DesktopTabs))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'desktop-lan-clients',
    locale: 'desktopTabs',
    inject: (): LanClientsInjected => ({
      hooks: { tabs: tabs.store },
      browser: desktop?.browser,
      setClientStatus: (id: string, status: LanClientStatus | undefined) => { tabs.setClientStatus(id, status) },
    }),
  }, LanClientsOverlay))
}
