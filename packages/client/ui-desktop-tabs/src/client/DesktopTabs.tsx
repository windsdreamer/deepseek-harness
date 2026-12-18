/** Desktop client top-level tab bar, including dynamic named LAN DSH hosts. */
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the frame's shell.header slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  LAN_CLIENT_PANEL_ID,
  LAN_CONNECTIONS_PANEL_ID,
  REMOTE_SERVICE_PANEL_ID,
  type DesktopTabsInjected,
} from './contract.ts'
import type { LanClientStatus } from './lan-connections.ts'
import css from './DesktopTabs.module.css'

/** Full props of the shell.header occupant. */
export type DesktopTabsProps =
  PropsRuntime<'shell.header'>
  & InjectFace<DesktopTabsInjected>
  & PropsLocale<'desktopTabs'>

function statusText(t: DesktopTabsProps['t'], status: LanClientStatus): string {
  switch (status) {
    case 'loading':
      return t('lan.statusConnecting')
    case 'online':
      return t('lan.statusOnline')
    case 'offline':
      return t('lan.statusOffline')
  }
}

/**
 * Render the client-level tab strip. The current client and remote-service
 * tabs are pinned; every open LAN connection has its own named, closable tab.
 * @param props - The shell.header runtime and tab copy.
 * @returns The tab bar, centered in the window caption row on Windows/Linux
 * or in the header row on macOS.
 */
export function DesktopTabs({
  t, useTabs, usePanelInfo, showCurrent, showRemoteService, showLanConnections, showLanTab, closeLanTab,
}: DesktopTabsProps) {
  const state = useTabs(snapshot => snapshot)
  const activePanelId = usePanelInfo(info => info.activePanelId)
  const remoteActive = activePanelId === REMOTE_SERVICE_PANEL_ID
  const managerActive = activePanelId === LAN_CONNECTIONS_PANEL_ID
  const lanPanelActive = activePanelId === LAN_CLIENT_PANEL_ID
  const tabs = [
    { id: 'current', label: t('tab.current'), selected: !remoteActive && !managerActive && !lanPanelActive, show: showCurrent },
    { id: 'remoteService', label: t('tab.remoteService'), selected: remoteActive, show: showRemoteService },
  ] as const
  const open = state.openIds.flatMap((id) => {
    const connection = state.connections.find(candidate => candidate.id === id)
    return connection === undefined ? [] : [connection]
  })
  return (
    <div className={css.root} data-desktop-tabs="" data-window-drag>
      <div className={css.strip} role="tablist" aria-label={t('tabs.label')}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`dsh-desktop-tab-${tab.id}`}
            className={`${css.tab} ${tab.selected ? css.active : ''}`}
            aria-selected={tab.selected}
            tabIndex={tab.selected ? 0 : -1}
            data-desktop-tab={tab.id}
            onClick={tab.show}
          >
            <span className={css.label}>{tab.label}</span>
          </button>
        ))}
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
                tabIndex={selected ? 0 : -1}
                data-desktop-tab={connection.id}
                onClick={() => { showLanTab(connection.id) }}
              >
                <span className={css.status} data-lan-status={status} aria-hidden="true" />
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
  )
}
