/** Local controls for the DSH Web listener owned by the Desktop main process. */
import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DesktopLanServiceError } from '../types.ts'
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
    case 'unsupported':
      return t('lan.unsupported')
    case 'rejected':
      return error.message === undefined ? t('lan.rejected') : `${t('lan.rejected')} ${error.message}`
    default:
      return t('lan.invalidResponse')
  }
}

/**
 * Show the retained observed state and persist the remote-mode intent. The
 * controller keeps the last status across panel mounts; the Desktop main
 * process coordinates firewall changes, while the current Desktop Host owns
 * the additional LAN listener and performs no visible administration.
 * @param props - Cached remote-service state, injected operations, and copy.
 * @returns The remote-service page in the main content area.
 */
export function LanServicePanel({ t, useService, refresh, setRemoteMode, copyLoginLink }: LanServicePanelProps) {
  const { status, failure, busy } = useService(snapshot => snapshot)
  const [copied, setCopied] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    void refresh()
    const timer = setInterval(() => { void refresh() }, 5000)
    return () => {
      alive.current = false
      clearInterval(timer)
    }
  }, [refresh])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => { setCopied(false) }, 2000)
    return () => { clearTimeout(timer) }
  }, [copied])

  const toggle = async (): Promise<void> => {
    if (status === undefined || busy) return
    await setRemoteMode(!status.remoteMode)
  }

  const copy = async (): Promise<void> => {
    const ok = await copyLoginLink()
    if (!alive.current) return
    if (ok) setCopied(true)
  }

  const firewall = status?.firewall
  const firewallOpen = firewall?.kind === 'managed' && firewall.enabled
  const firewallRequired = firewall?.kind === 'managed' && !firewall.enabled
  const systemFirewallOn = firewall?.kind === 'system' && firewall.enabled
  const applying = status !== undefined && (status.remoteMode
    ? !status.listening || firewallRequired
    : status.listening || (firewall?.kind === 'managed' && firewall.exists))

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
              <button type="button" className={css.refresh} disabled={busy} onClick={() => { void copy() }}>
                {copied ? t('lan.linkCopied') : t('lan.copyLink')}
              </button>
            )}
            <button
              type="button"
              className={css.refresh}
              aria-label={t('lan.refresh')}
              disabled={busy}
              onClick={() => { void refresh() }}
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
                <dd data-lan-firewall-state={status.firewall.kind === 'system' ? 'system' : firewallOpen ? 'open' : 'closed'}>
                  {status.firewall.kind === 'system'
                    ? t('lan.firewallSystem')
                    : firewallOpen ? t('lan.firewallOpen') : t('lan.firewallClosed')}
                </dd>
              </div>
            </dl>
            {systemFirewallOn && (
              <p className={css.hint}>{t('lan.firewallSystemHint')}</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
