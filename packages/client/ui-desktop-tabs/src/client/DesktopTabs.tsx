/** Desktop client top-level tab bar, including dynamic named LAN DSH hosts. */
import type { ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the frame's shell.header slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  LAN_CLIENT_PANEL_ID,
  LAN_CONNECTIONS_PANEL_ID,
  REMOTE_SERVICE_PANEL_ID,
  type DesktopTabsInjected,
} from './contract.ts'
import type { LanClientStatus } from './lan-connections.ts'
import { isLanServiceApplying, type LanServiceViewState } from './lan-service.ts'
import css from './DesktopTabs.module.css'

/** Full props of the shell.header occupant. */
export type DesktopTabsProps =
  PropsRuntime<'shell.header'>
  & PropsRenderSlots<'desktop.tabs.leading'>
  & InjectFace<DesktopTabsInjected>
  & PropsLocale<'desktopTabs'>

type TabStatus = LanClientStatus

function statusText(t: DesktopTabsProps['t'], status: TabStatus): string {
  switch (status) {
    case 'loading':
      return t('lan.statusConnecting')
    case 'online':
      return t('lan.statusOnline')
    case 'offline':
      return t('lan.statusOffline')
  }
}

function currentClientStatus(state: ConnectionState | undefined): TabStatus {
  switch (state) {
    case 'connected':
      return 'online'
    case 'disconnected':
      return 'offline'
    case 'connecting':
    case undefined:
      return 'loading'
  }
}

function remoteServiceStatus(view: LanServiceViewState): TabStatus {
  if (view.busy) return 'loading'
  const { status } = view
  if (status === undefined) return view.failure === undefined ? 'loading' : 'offline'
  if (isLanServiceApplying(status)) return 'loading'
  return status.remoteMode && status.listening ? 'online' : 'offline'
}

/**
 * Render one tab's status light.
 * @param props.status - Current connection state.
 * @returns The colored dot shown left of the tab label.
 */
function StatusLight({ status }: { status: TabStatus }) {
  return <span className={css.status} data-tab-status={status} aria-hidden="true" />
}

/**
 * Render the client-level tab strip. The current client and remote-service
 * tabs are pinned; every open LAN connection has its own named, closable tab.
 * @param props - The shell.header runtime and tab copy.
 * @returns The tab bar, centered in the window caption row on Windows/Linux
 * or in the header row on macOS.
 */
export function DesktopTabs({
  t, useTabs, useService, useConnection, usePanelInfo, showCurrent, showRemoteService, showLanConnections, showLanTab, closeLanTab,
  renderSlot,
}: DesktopTabsProps) {
  const state = useTabs(snapshot => snapshot)
  const service = useService(snapshot => snapshot)
  const connection = useConnection(snapshot => snapshot)
  const activePanelId = usePanelInfo(info => info.activePanelId)
  const remoteActive = activePanelId === REMOTE_SERVICE_PANEL_ID
  const managerActive = activePanelId === LAN_CONNECTIONS_PANEL_ID
  const lanPanelActive = activePanelId === LAN_CLIENT_PANEL_ID
  const currentStatus = currentClientStatus(connection)
  const remoteStatus = remoteServiceStatus(service)
  const tabs = [
    { id: 'current', label: t('tab.current'), selected: !remoteActive && !managerActive && !lanPanelActive, show: showCurrent, status: currentStatus },
    { id: 'remoteService', label: t('tab.remoteService'), selected: remoteActive, show: showRemoteService, status: remoteStatus },
  ] as const
  const open = state.openIds.flatMap((id) => {
    const connection = state.connections.find(candidate => candidate.id === id)
    return connection === undefined ? [] : [connection]
  })
  return (
    <div className={css.root} data-desktop-tabs="" data-window-drag>
      <div className={css.bar}>
        <div className={css.leading}>{renderSlot('desktop.tabs.leading', {})}</div>
        <div className={css.strip} role="tablist" aria-label={t('tabs.label')}>
          {tabs.map((tab) => {
            const statusId = `dsh-desktop-tab-status-${tab.id}`
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`dsh-desktop-tab-${tab.id}`}
                className={`${css.tab} ${tab.selected ? css.active : ''}`}
                aria-selected={tab.selected}
                aria-label={tab.label}
                aria-describedby={statusId}
                title={statusText(t, tab.status)}
                data-tab-status={tab.status}
                tabIndex={tab.selected ? 0 : -1}
                data-desktop-tab={tab.id}
                onClick={tab.show}
              >
                <StatusLight status={tab.status} />
                <span className={css.label}>{tab.label}</span>
                <span id={statusId} className={css.visuallyHidden}>{statusText(t, tab.status)}</span>
              </button>
            )
          })}
          {open.map((connection) => {
            const selected = lanPanelActive && state.activeLanId === connection.id
            const status = state.statuses[connection.id] ?? 'loading'
            const statusId = `dsh-desktop-tab-status-${connection.id}`
            return (
              <div key={connection.id} className={css.lanTab} role="presentation">
                <button
                  type="button"
                  role="tab"
                  id={`dsh-desktop-tab-${connection.id}`}
                  className={`${css.tab} ${selected ? css.active : ''}`}
                  aria-selected={selected}
                  aria-label={connection.name}
                  aria-describedby={statusId}
                  title={statusText(t, status)}
                  data-lan-status={status}
                  data-tab-status={status}
                  tabIndex={selected ? 0 : -1}
                  data-desktop-tab={connection.id}
                  onClick={() => { showLanTab(connection.id) }}
                >
                  <StatusLight status={status} />
                  <span className={css.label}>{connection.name}</span>
                  <span id={statusId} className={css.visuallyHidden}>{statusText(t, status)}</span>
                </button>
                <button
                  type="button"
                  className={css.close}
                  aria-label={t('tab.closeLan', { name: connection.name })}
                  title={t('tab.closeLan', { name: connection.name })}
                  onClick={() => { closeLanTab(connection.id) }}
                >
                  ×
                </button>
              </div>
            )
          })}
          <button
            type="button"
            className={`${css.add} ${managerActive ? css.addActive : ''}`}
            aria-label={t('lan.add')}
            title={t('lan.add')}
            data-desktop-tab-add=""
            onClick={showLanConnections}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}
