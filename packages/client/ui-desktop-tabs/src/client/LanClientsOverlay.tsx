/** Kept-alive remote DSH clients and the local overlay that shows the selected one. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DesktopBrowserLeaseId, DesktopBrowserReservation } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { LAN_CLIENT_PANEL_ID } from './contract.ts'
import type { LanClientsInjected } from './contract.ts'
import type { LanClientStatus, LanConnection } from './lan-connections.ts'
import css from './LanClientsOverlay.module.css'

const LAN_PROBE_INTERVAL = 5000
const LAN_PROBE_TIMEOUT = 3000
const LAN_PROBE_FAILURES = 2

interface GuestWebview extends HTMLElement {
  loadURL(url: string): Promise<void>
  reload(): void
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>
}

interface LoadFailureEvent extends Event {
  readonly isMainFrame: boolean
  readonly errorCode: number
}

function probeSource(url: string): string {
  return [
    '(() => {',
    'const controller = new AbortController()',
    `const timer = setTimeout(() => controller.abort(), ${LAN_PROBE_TIMEOUT})`,
    `return fetch(${JSON.stringify(url)}, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: controller.signal })`,
    '  .then(() => true, () => false)',
    '  .finally(() => clearTimeout(timer))',
    '})()',
  ].join('\n')
}

/** Main-panel placeholder hidden behind the LAN client overlay. */
export function LanClientBackdrop(): null {
  return null
}

/** Full props of the kept-alive LAN client overlay. */
export type LanClientsOverlayProps =
  PropsRuntime<'shell.overlay'>
  & InjectFace<LanClientsInjected>
  & PropsLocale<'desktopTabs'>

/**
 * Keep one isolated Electron guest alive for every open LAN tab and cover the
 * original DSH layout only while a LAN client tab is selected.
 * @param props - Shared tab state, preload guest bridge, and copy.
 * @returns A body portal below the tab strip, or null when no LAN tab is open.
 */
export function LanClientsOverlay({ t, useTabs, usePanelInfo, browser, setClientStatus }: LanClientsOverlayProps) {
  const state = useTabs(snapshot => snapshot)
  const panelId = usePanelInfo(info => info.activePanelId)
  if (typeof document === 'undefined' || state.openIds.length === 0) return null
  const overlayActive = panelId === LAN_CLIENT_PANEL_ID
  const open = state.openIds.flatMap((id) => {
    const connection = state.connections.find(candidate => candidate.id === id)
    return connection === undefined ? [] : [{ connection, seed: state.seeds[id] }]
  })
  return createPortal(
    <div
      className={css.overlay}
      data-lan-client-overlay=""
      data-active={overlayActive ? 'true' : undefined}
      aria-hidden={!overlayActive}
    >
      {open.map(({ connection, seed }) => (
        <LanClientView
          key={connection.id}
          connection={connection}
          seed={seed}
          browser={browser}
          setClientStatus={setClientStatus}
          active={overlayActive && state.activeLanId === connection.id}
          t={t}
        />
      ))}
    </div>,
    document.body,
  )
}

function LanClientView({ connection, seed, browser, setClientStatus, active, t }: {
  readonly connection: LanConnection
  readonly seed: string | undefined
  readonly browser: LanClientsInjected['browser']
  readonly setClientStatus: LanClientsInjected['setClientStatus']
  readonly active: boolean
  readonly t: LanClientsOverlayProps['t']
}) {
  const host = useRef<HTMLDivElement | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<LanClientStatus>('loading')

  useEffect(() => {
    setClientStatus(connection.id, status)
  }, [connection.id, setClientStatus, status])

  useEffect(() => {
    const container = host.current
    if (container === null) return
    let disposed = false
    let lease: DesktopBrowserLeaseId | undefined
    let element: GuestWebview | undefined
    let probeTimer: ReturnType<typeof setInterval> | undefined
    let probeFailures = 0
    let loadFailed = false
    setStatus('loading')

    const startProbe = (guest: GuestWebview): void => {
      if (probeTimer !== undefined || typeof guest.executeJavaScript !== 'function') return
      const source = probeSource(connection.url)
      const noteFailure = (): void => {
        probeFailures += 1
        if (probeFailures >= LAN_PROBE_FAILURES) setStatus('offline')
      }
      probeTimer = setInterval(() => {
        if (disposed) return
        void guest.executeJavaScript(source).then((reachable) => {
          if (disposed) return
          if (reachable === true) {
            probeFailures = 0
            if (!loadFailed) setStatus(previous => previous === 'online' ? previous : 'online')
            return
          }
          noteFailure()
        }, () => {
          if (!disposed) noteFailure()
        })
      }, LAN_PROBE_INTERVAL)
    }

    const release = (): void => {
      if (lease !== undefined) {
        const owned = lease
        lease = undefined
        void browser?.release(owned).catch(() => { /* A destroyed window can already have released the guest. */ })
      }
    }

    const connect = async (): Promise<void> => {
      if (browser?.acquirePersistent === undefined) {
        if (!disposed) setStatus('offline')
        return
      }
      let reservation: DesktopBrowserReservation
      try {
        reservation = await browser.acquirePersistent(connection.url)
      } catch (_guestUnavailable) {
        if (!disposed) setStatus('offline')
        return
      }
      if (disposed) {
        await browser.release(reservation.lease).catch(() => {})
        return
      }
      lease = reservation.lease
      const guest = document.createElement('webview') as GuestWebview
      element = guest
      guest.className = css.webview as string
      guest.dataset.lanClientGuest = connection.id
      guest.setAttribute('aria-label', connection.name)
      guest.setAttribute('name', reservation.lease)
      guest.setAttribute('partition', reservation.partition)
      guest.setAttribute('src', `about:blank#${reservation.lease}`)
      const abort = new AbortController()
      let started = false
      guest.addEventListener('dom-ready', () => {
        if (disposed || started) return
        started = true
        void guest.loadURL(seed ?? connection.url).catch((error: unknown) => {
          if (disposed) return
          if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ERR_ABORTED') return
          loadFailed = true
          setStatus('offline')
        })
      }, { signal: abort.signal })
      guest.addEventListener('did-finish-load', () => {
        if (disposed) return
        if (loadFailed) return
        setStatus('online')
        startProbe(guest)
      }, { signal: abort.signal })
      guest.addEventListener('did-fail-load', (event) => {
        const failure = event as LoadFailureEvent
        if (!disposed && failure.isMainFrame && failure.errorCode !== -3) {
          loadFailed = true
          setStatus('offline')
        }
      }, { signal: abort.signal })
      guest.addEventListener('render-process-gone', () => {
        if (!disposed) {
          loadFailed = true
          setStatus('offline')
        }
      }, { signal: abort.signal })
      container.replaceChildren(guest)
      guest.addEventListener('destroyed', () => { abort.abort() }, { once: true })
    }

    void connect()

    return () => {
      disposed = true
      if (probeTimer !== undefined) clearInterval(probeTimer)
      element?.remove()
      release()
    }
  }, [attempt, browser, connection.id, connection.url, seed])

  const reload = (): void => {
    if (status === 'offline') {
      setAttempt(value => value + 1)
      return
    }
    try {
      const guest = host.current?.querySelector('webview') as GuestWebview | null
      guest?.reload()
    } catch (_guestUnavailable) {
      setAttempt(value => value + 1)
    }
  }

  return (
    <section
      className={css.view}
      data-lan-client={connection.id}
      data-lan-client-status={status}
      data-active={active ? 'true' : undefined}
      aria-label={connection.name}
      aria-hidden={!active}
    >
      <div ref={host} className={css.host} />
      {status === 'loading' && <p className={css.state} role="status">{t('lan.client.loading')}</p>}
      {status === 'offline' && (
        <div className={css.state} role="alert">
          <p>{t('lan.client.failed')}</p>
          <button type="button" className={css.retry} onClick={reload}>{t('lan.client.retry')}</button>
        </div>
      )}
    </section>
  )
}
