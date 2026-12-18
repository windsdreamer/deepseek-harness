/** Persisted LAN DSH connections and their in-memory login seeds. */
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** localStorage entry holding host names and open tabs; never credentials. */
export const LAN_CONNECTIONS_STORAGE_KEY = 'dsh.desktop.lan-connections.v1'
const NAME_LIMIT = 48
const MAX_CONNECTIONS = 64

/** One named LAN DSH host. */
export interface LanConnection {
  readonly id: string
  readonly name: string
  readonly url: string
}

/** Connection state of an open LAN DSH guest tab. */
export type LanClientStatus = 'loading' | 'online' | 'offline'

/** Serializable tab state plus login seeds that remain in memory only. */
export interface DesktopTabsState {
  readonly connections: readonly LanConnection[]
  readonly openIds: readonly string[]
  readonly activeLanId: string | null
  readonly seeds: Readonly<Record<string, string>>
  /** In-memory guest connection state keyed by connection id; never persisted. */
  readonly statuses: Readonly<Record<string, LanClientStatus>>
}

/** Result of adding or renaming a connection. */
export type LanConnectionResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly reason: 'invalid-address' | 'empty-name' | 'duplicate-name' | 'too-many' }

interface PersistedTabs {
  readonly version: 1
  readonly connections: readonly LanConnection[]
  readonly openIds: readonly string[]
}

function cleanText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function normalizeName(value: string): string | undefined {
  const name = cleanText(value)
  return name.length === 0 || Array.from(name).length > NAME_LIMIT ? undefined : name
}

function normalizeUrl(value: string): URL | undefined {
  try {
    const url = new URL(value.trim())
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '') return undefined
    return url
  } catch {
    return undefined
  }
}

function originOf(url: URL): string {
  return `${url.origin}/`
}

function defaultName(url: URL): string {
  return url.port === '' ? url.hostname : `${url.hostname}:${url.port}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function restore(storage: Storage | undefined): DesktopTabsState {
  const empty: DesktopTabsState = { connections: [], openIds: [], activeLanId: null, seeds: {}, statuses: {} }
  if (storage === undefined) return empty
  let saved: unknown
  try {
    const raw = storage.getItem(LAN_CONNECTIONS_STORAGE_KEY)
    if (raw === null) return empty
    saved = JSON.parse(raw)
  } catch (_invalidStorage) {
    return empty
  }
  if (!isRecord(saved) || saved.version !== 1 || !Array.isArray(saved.connections) || !Array.isArray(saved.openIds)) return empty
  const connections: LanConnection[] = []
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const item of saved.connections.slice(0, MAX_CONNECTIONS)) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id.length === 0 || ids.has(item.id)
      || typeof item.name !== 'string' || typeof item.url !== 'string') continue
    const name = normalizeName(item.name)
    const url = normalizeUrl(item.url)
    if (name === undefined || url === undefined || names.has(name.toLocaleLowerCase())) continue
    ids.add(item.id)
    names.add(name.toLocaleLowerCase())
    connections.push({ id: item.id, name, url: originOf(url) })
  }
  const openIds = saved.openIds.filter((id, index, all): id is string => typeof id === 'string'
    && ids.has(id) && all.indexOf(id) === index)
  return { connections, openIds, activeLanId: null, seeds: {}, statuses: {} }
}

/**
 * Owns the named LAN-host list, open tabs, transient login seeds, and
 * in-memory guest statuses. The persisted document stores names and addresses
 * only; a login link stays in this instance and is not written to localStorage.
 */
export class DesktopTabsController {
  readonly store: SnapshotStore<DesktopTabsState>
  private readonly storage: Storage | undefined

  /**
   * @param storage - Persistent local storage; omitted or unavailable storage runs in memory.
   */
  constructor(storage: Storage | undefined = browserStorage()) {
    this.storage = storage
    this.store = createSnapshotStore(restore(storage))
  }

  /** @returns the current state. */
  getSnapshot = (): DesktopTabsState => this.store.getSnapshot()

  /**
   * Add a named connection and open it as a tab.
   * @param rawName - User-visible tab name; blank falls back to the host.
   * @param rawAddress - DSH address, optionally a login link with a token.
   * @returns the new id or a localized-error reason.
   */
  add(rawName: string, rawAddress: string): LanConnectionResult {
    const url = normalizeUrl(rawAddress)
    if (url === undefined) return { ok: false, reason: 'invalid-address' }
    const state = this.getSnapshot()
    if (state.connections.length >= MAX_CONNECTIONS) return { ok: false, reason: 'too-many' }
    const name = cleanText(rawName) === '' ? defaultName(url) : normalizeName(rawName)
    if (name === undefined) return { ok: false, reason: 'empty-name' }
    if (state.connections.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      return { ok: false, reason: 'duplicate-name' }
    }
    const id = globalThis.crypto.randomUUID()
    const urlString = originOf(url)
    const seed = url.search === '' && url.hash === '' ? undefined : url.href
    this.store.set({
      connections: [...state.connections, { id, name, url: urlString }],
      openIds: [...state.openIds, id],
      activeLanId: id,
      seeds: seed === undefined ? state.seeds : { ...state.seeds, [id]: seed },
      statuses: state.statuses,
    })
    this.persist()
    return { ok: true, id }
  }

  /**
   * Rename any saved connection, open or closed.
   * @param id - Connection identity.
   * @param rawName - New non-empty unique name.
   * @returns Success or the validation reason.
   */
  rename(id: string, rawName: string): LanConnectionResult {
    const state = this.getSnapshot()
    if (!state.connections.some(item => item.id === id)) return { ok: false, reason: 'empty-name' }
    const name = normalizeName(rawName)
    if (name === undefined) return { ok: false, reason: 'empty-name' }
    if (state.connections.some(item => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      return { ok: false, reason: 'duplicate-name' }
    }
    this.store.set({ ...state, connections: state.connections.map(item => item.id === id ? { ...item, name } : item) })
    this.persist()
    return { ok: true, id }
  }

  /**
   * Open an existing saved connection in its named tab.
   * @param id - Connection identity.
   * @returns false when the connection no longer exists.
   */
  open(id: string): boolean {
    const state = this.getSnapshot()
    if (!state.connections.some(item => item.id === id)) return false
    this.store.set({
      ...state,
      openIds: state.openIds.includes(id) ? state.openIds : [...state.openIds, id],
      activeLanId: id,
    })
    this.persist()
    return true
  }

  /**
   * Close an open tab without deleting its saved connection, name, or login seed.
   * @param id - Connection identity.
   * @returns the state after closing.
   */
  close(id: string): DesktopTabsState {
    const state = this.getSnapshot()
    const index = state.openIds.indexOf(id)
    if (index < 0) return state
    const openIds = state.openIds.filter(item => item !== id)
    const activeLanId = state.activeLanId === id ? openIds[0] ?? null : state.activeLanId
    const statuses = Object.fromEntries(Object.entries(state.statuses).filter(([key]) => key !== id))
    this.store.set({ ...state, openIds, activeLanId, statuses })
    this.persist()
    return this.getSnapshot()
  }

  /**
   * Remove a saved connection from the list and destroy its open tab.
   * @param id - Connection identity.
   */
  remove(id: string): void {
    const state = this.getSnapshot()
    if (!state.connections.some(item => item.id === id)) return
    const openIds = state.openIds.filter(item => item !== id)
    const seeds = Object.fromEntries(Object.entries(state.seeds).filter(([key]) => key !== id))
    const statuses = Object.fromEntries(Object.entries(state.statuses).filter(([key]) => key !== id))
    this.store.set({
      connections: state.connections.filter(item => item.id !== id),
      openIds,
      activeLanId: state.activeLanId === id ? openIds[0] ?? null : state.activeLanId,
      seeds,
      statuses,
    })
    this.persist()
  }

  /**
   * Record the observed connection state of an open LAN guest.
   * @param id - Connection identity; only open connections accept a state.
   * @param status - New state, or undefined to clear it.
   */
  setClientStatus(id: string, status: LanClientStatus | undefined): void {
    const state = this.getSnapshot()
    if (status === undefined) {
      if (state.statuses[id] === undefined) return
      const statuses = Object.fromEntries(Object.entries(state.statuses).filter(([key]) => key !== id))
      this.store.set({ ...state, statuses })
      return
    }
    if (!state.openIds.includes(id) || state.statuses[id] === status) return
    this.store.set({ ...state, statuses: { ...state.statuses, [id]: status } })
  }

  /**
   * Make an open LAN tab current.
   * @param id - Connection identity.
   */
  activate(id: string): void {
    const state = this.getSnapshot()
    if (!state.openIds.includes(id) || state.activeLanId === id) return
    this.store.set({ ...state, activeLanId: id })
  }

  private persist(): void {
    if (this.storage === undefined) return
    const state = this.getSnapshot()
    const document: PersistedTabs = { version: 1, connections: state.connections, openIds: state.openIds }
    try {
      this.storage.setItem(LAN_CONNECTIONS_STORAGE_KEY, JSON.stringify(document))
    } catch (_storageUnavailable) {
      // The in-memory tab list still works when browser storage refuses a write.
    }
  }
}

function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch (_storageBlocked) {
    return undefined
  }
}
