/** Local controls for the DSH Web listener owned by the Desktop main process. */
import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DesktopLanServiceError, DesktopLanServiceStatus } from '../types.ts'
import type { LanServicePanelInjected } from './contract.ts'
import css from './LanServicePanel.module.css'

/** Full props of the remote-service main panel. */
export type LanServicePanelProps =
  PropsRuntime<'main'>
  & InjectFace<LanServicePanelInjected>
  & PropsLocale<'desktopTabs'>

function failureMessage(t: LanServicePanelProps['t'], error: DesktopLanServiceError): string {
  switch (error.code) {
    case 'unavailable':
      return t('lan.unavailable')
    case 'timeout':
      return t('lan.timeout')
    case 'rejected':
      return error.message === undefined ? t('lan.rejected') : `${t('lan.rejected')} ${error.message}`
    default:
      return t('lan.invalidResponse')
  }
}

/**
 * Show the observed state and persist the remote-mode intent. The Desktop
 * main process coordinates firewall changes, while the current Desktop Host
 * owns the additional LAN listener and performs no visible administration.
 * @param props - Local bridge and remote-service copy.
 * @returns The remote-service page in the main content area.
 */
export function LanServicePanel({ t, bridge }: LanServicePanelProps) {
  const [status, setStatus] = useState<DesktopLanServiceStatus>()
  const [failure, setFailure] = useState<DesktopLanServiceError>()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const refresh = async (): Promise<void> => {
      const result = await bridge.status()
      if (!alive.current) return
      if (result.ok) {
        setStatus(result.value)
        setFailure(undefined)
      } else {
        setStatus(undefined)
        setFailure(result.error)
      }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 5000)
    return () => {
      alive.current = false
      clearInterval(timer)
    }
  }, [bridge])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => { setCopied(false) }, 2000)
    return () => { clearTimeout(timer) }
  }, [copied])

  const toggle = async (): Promise<void> => {
    if (status === undefined || busy) return
    setBusy(true)
    setFailure(undefined)
    const result = await bridge.setRemoteMode(!status.remoteMode)
    if (!alive.current) return
    if (result.ok) setStatus(result.value)
    else setFailure(result.error)
    setBusy(false)
  }

  const copyLoginLink = async (): Promise<void> => {
    const result = await bridge.copyLoginLink()
    if (!alive.current) return
    if (result.ok) {
      setCopied(true)
      setFailure(undefined)
    } else {
      setFailure(result.error)
    }
  }

  const firewallOpen = status !== undefined && status.firewall.exists && status.firewall.enabled
  const applying = status !== undefined && (status.remoteMode
    ? !status.listening || !firewallOpen
    : status.listening || status.firewall.exists)

  return (
    <div className={css.page} data-lan-service-panel="">
      <div className={css.content}>
        <header className={css.header}>
          <div>
            <h1 className={css.title}>{t('lan.title')}</h1>
            <p className={css.description}>{t('lan.description')}</p>
          </div>
          <div className={css.actions}>
            {status?.listening === true && (
              <button type="button" className={css.refresh} disabled={busy} onClick={() => { void copyLoginLink() }}>
                {copied ? t('lan.linkCopied') : t('lan.copyLink')}
              </button>
            )}
            <button
              type="button"
              className={css.refresh}
              aria-label={t('lan.refresh')}
              disabled={busy}
              onClick={() => {
                setFailure(undefined)
                void bridge.status().then((result) => {
                  if (!alive.current) return
                  if (result.ok) setStatus(result.value)
                  else { setStatus(undefined); setFailure(result.error) }
                })
              }}
            >
              {t('lan.refresh')}
            </button>
          </div>
        </header>

        {status === undefined && failure === undefined && (
          <p className={css.loading} role="status">{t('lan.loading')}</p>
        )}
        {failure !== undefined && (
          <p className={css.error} role="alert">{failureMessage(t, failure)}</p>
        )}

        {status !== undefined && (
          <>
            <section className={css.control}>
              <div>
                <h2 className={css.controlTitle}>{t('lan.remoteAccess')}</h2>
                <p className={css.mode}>{status.remoteMode ? t('lan.modeOn') : t('lan.modeOff')}</p>
              </div>
              <button
                type="button"
                role="switch"
                className={css.switch}
                aria-label={t('lan.remoteAccess')}
                aria-checked={status.remoteMode}
                disabled={busy}
                onClick={() => { void toggle() }}
                data-lan-remote-switch=""
              >
                <span className={css.knob} />
              </button>
            </section>
            {applying && <p className={css.applying} role="status">{t('lan.applying')}</p>}
            {!status.serviceRunning && (
              <p className={css.hint}>{t('lan.serviceStoppedHint')}</p>
            )}
            <dl className={css.facts}>
              <div className={css.fact}>
                <dt>{t('lan.service')}</dt>
                <dd data-lan-service-state={status.serviceRunning ? 'running' : 'stopped'}>
                  {status.serviceRunning ? t('lan.serviceRunning') : t('lan.serviceStopped')}
                </dd>
              </div>
              <div className={css.fact}>
                <dt>{t('lan.address')}</dt>
                <dd>
                  <code>{status.bindIp}:{status.port}</code>
                  <span className={css.detail}>{status.listening ? t('lan.listening') : t('lan.notListening')}</span>
                </dd>
              </div>
              <div className={css.fact}>
                <dt>{t('lan.firewall')}</dt>
                <dd data-lan-firewall-state={firewallOpen ? 'open' : 'closed'}>
                  {firewallOpen ? t('lan.firewallOpen') : t('lan.firewallClosed')}
                </dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </div>
  )
}
