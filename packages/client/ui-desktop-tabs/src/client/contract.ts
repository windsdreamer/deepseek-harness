/** Shared tab identities and injected operations for the Desktop client chrome. */
import type { ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { DesktopBrowserBridge } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import type { DesktopTabsState, LanClientStatus, LanConnectionResult } from './lan-connections.ts'
import type { LanServiceViewState } from './lan-service.ts'

/** Key of the local main panel that hosts the remote-service view. */
export const REMOTE_SERVICE_PANEL_ID = 'lan-service' as MainPanelId

/** Key of the local main panel hosting the add/rename/manage form. */
export const LAN_CONNECTIONS_PANEL_ID = 'lan-connections' as MainPanelId

/** Key of the main-panel placeholder behind a mounted LAN client. */
export const LAN_CLIENT_PANEL_ID = 'lan-client' as MainPanelId

/** Operations injected into the client-level tab strip. */
export interface DesktopTabsInjected {
  /** Reactive named connections, open tab ids, transient login seeds, cached remote-service state, and browser connection state. */
  readonly hooks: {
    readonly tabs: ObservableSnapshot<DesktopTabsState>
    readonly service: ObservableSnapshot<LanServiceViewState>
    readonly connection: ObservableSnapshot<ConnectionState | undefined>
  }
  /** Show the original local DSH application. */
  readonly showCurrent: () => void
  /** Show the Desktop-owned remote-service panel. */
  readonly showRemoteService: () => void
  /** Open the local form for adding and naming LAN DSH connections. */
  readonly showLanConnections: () => void
  /** Make an open LAN host tab current. */
  readonly showLanTab: (id: string) => void
  /** Close a LAN host tab, keeping its saved name and connection. */
  readonly closeLanTab: (id: string) => void
}

/** Remote-service operations and cached state injected into the panel. */
export interface LanServicePanelInjected {
  /** Cached status and failure retained across panel mounts. */
  readonly hooks: { readonly service: ObservableSnapshot<LanServiceViewState> }
  /** Refresh the observed remote-service status. */
  readonly refresh: () => Promise<void>
  /** Persist the desired remote mode and update the cached status. */
  readonly setRemoteMode: (enabled: boolean) => Promise<void>
  /** Copy the current LAN login link to the clipboard. */
  readonly copyLoginLink: () => Promise<boolean>
}

/** Operations and shared state injected into the LAN connections manager. */
export interface LanConnectionsPanelInjected {
  readonly hooks: { readonly tabs: ObservableSnapshot<DesktopTabsState> }
  readonly addConnection: (name: string, address: string) => LanConnectionResult
  readonly renameConnection: (id: string, name: string) => LanConnectionResult
  readonly removeConnection: (id: string) => void
  readonly openConnection: (id: string) => void
}

/** Reusable guest bridge and shared state injected into the LAN client overlay. */
export interface LanClientsInjected {
  readonly hooks: { readonly tabs: ObservableSnapshot<DesktopTabsState> }
  readonly browser: DesktopBrowserBridge | undefined
  /** Record the observed connection state of an open LAN guest. */
  readonly setClientStatus: (id: string, status: LanClientStatus | undefined) => void
}
