/** Local manager for adding, naming, and reopening LAN DSH connections. */
import { useEffect, useState, type SyntheticEvent } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { LanConnectionsPanelInjected } from './contract.ts'
import type { LanConnection, LanConnectionResult } from './lan-connections.ts'
import css from './LanConnectionsPanel.module.css'

/** Full props of the local LAN connections main panel. */
export type LanConnectionsPanelProps =
  PropsRuntime<'main'>
  & InjectFace<LanConnectionsPanelInjected>
  & PropsLocale<'desktopTabs'>

function errorText(t: LanConnectionsPanelProps['t'], result: Extract<LanConnectionResult, { ok: false }>): string {
  switch (result.reason) {
    case 'invalid-address':
      return t('lan.manager.invalidAddress')
    case 'duplicate-name':
      return t('lan.manager.duplicateName')
    case 'too-many':
      return t('lan.manager.tooMany')
    case 'empty-name':
      return t('lan.manager.nameRequired')
  }
}

/**
 * Add a named host from its HTTP(S) address or login link, then manage every
 * saved host from one local page. The login link input is cleared after submit
 * and never appears in the saved-host list.
 * @param props - Local connection operations and shared tab state.
 * @returns The LAN connection manager.
 */
export function LanConnectionsPanel({
  t, useTabs, addConnection, renameConnection, removeConnection, openConnection,
}: LanConnectionsPanelProps) {
  const state = useTabs(snapshot => snapshot)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [failure, setFailure] = useState<string>()

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault()
    const result = addConnection(name, address)
    if (!result.ok) {
      setFailure(errorText(t, result))
      return
    }
    setFailure(undefined)
    setName('')
    setAddress('')
  }

  return (
    <div className={css.page} data-lan-connections-panel="">
      <div className={css.content}>
        <header className={css.header}>
          <h1 className={css.title}>{t('lan.manager.title')}</h1>
          <p className={css.description}>{t('lan.manager.description')}</p>
        </header>
        <form className={css.form} onSubmit={submit}>
          <label className={css.field}>
            <span>{t('lan.manager.name')}</span>
            <input
              value={name}
              maxLength={48}
              autoComplete="off"
              placeholder={t('lan.manager.name')}
              onChange={(event) => { setName(event.currentTarget.value) }}
            />
          </label>
          <label className={css.field}>
            <span>{t('lan.manager.address')}</span>
            <input
              value={address}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder={t('lan.manager.addressPlaceholder')}
              onChange={(event) => { setAddress(event.currentTarget.value) }}
            />
          </label>
          <button type="submit" className={css.primary}>{t('lan.add')}</button>
        </form>
        <p className={css.hint}>{t('lan.manager.loginHint')}</p>
        {failure !== undefined && <p className={css.error} role="alert">{failure}</p>}

        <section className={css.saved}>
          <h2 className={css.sectionTitle}>{t('lan.manager.saved')}</h2>
          {state.connections.length === 0 && <p className={css.empty}>{t('lan.manager.empty')}</p>}
          {state.connections.length > 0 && (
            <ul className={css.list}>
              {state.connections.map(connection => (
                <ConnectionRow
                  key={connection.id}
                  connection={connection}
                  opened={state.openIds.includes(connection.id)}
                  renameConnection={renameConnection}
                  removeConnection={removeConnection}
                  openConnection={openConnection}
                  t={t}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function ConnectionRow({ connection, opened, renameConnection, removeConnection, openConnection, t }: {
  readonly connection: LanConnection
  readonly opened: boolean
  readonly renameConnection: LanConnectionsPanelInjected['renameConnection']
  readonly removeConnection: LanConnectionsPanelInjected['removeConnection']
  readonly openConnection: LanConnectionsPanelInjected['openConnection']
  readonly t: LanConnectionsPanelProps['t']
}) {
  const [draft, setDraft] = useState(connection.name)
  const [failure, setFailure] = useState<string>()
  useEffect(() => { setDraft(connection.name) }, [connection.name])

  const saveName = (): void => {
    const result = renameConnection(connection.id, draft)
    if (result.ok) setFailure(undefined)
    else setFailure(errorText(t, result))
  }

  return (
    <li className={css.row} data-lan-connection={connection.id}>
      <div className={css.rowMain}>
        <input
          className={css.nameInput}
          value={draft}
          maxLength={48}
          aria-label={`${t('lan.manager.name')}: ${connection.name}`}
          onChange={(event) => { setDraft(event.currentTarget.value) }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); saveName() }
            if (event.key === 'Escape') { setDraft(connection.name); setFailure(undefined) }
          }}
        />
        <button
          type="button"
          className={css.secondary}
          disabled={draft.trim() === connection.name}
          onClick={saveName}
        >
          {t('lan.manager.rename')}
        </button>
        <button type="button" className={css.secondary} onClick={() => { openConnection(connection.id) }}>
          {opened ? t('lan.manager.switch') : t('lan.manager.open')}
        </button>
        <button type="button" className={css.danger} onClick={() => { removeConnection(connection.id) }}>
          {t('lan.manager.remove')}
        </button>
      </div>
      <div className={css.rowMeta}>
        <code>{connection.url}</code>
      </div>
      {failure !== undefined && <p className={css.error} role="alert">{failure}</p>}
    </li>
  )
}
