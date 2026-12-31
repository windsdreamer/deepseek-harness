/**
 * Host half of the cross-workspace task overview.
 *
 * Folds each visible Session's turns (turn/start, first human user/message,
 * agent pause/resume, turn/end) into task records and serves a read/remove API
 * to the matching Client half. Records persist in this profile's plugin-data
 * directory, so finished history survives restarts.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const API_PREFIX = '/api/local-task-overview'
const STATE_PATH = '/state'
const REMOVE_PATH = '/remove'
const REMOVE_SESSION_PATH = '/remove-session'
const STATE_VERSION = 1
const MAX_PROMPT_CHARS = 160
const SAVE_DELAY_MS = 150
const MAX_REQUEST_BYTES = 16 * 1024
const TASK_STATUSES = new Set(['running', 'waiting', 'completed', 'failed'])

/** Cordis plugin name. */
export const name = 'local-task-overview'

/** Host services the overview needs before activating. */
export const inject = ['webServer', 'sessionQuery']

/**
 * @param {unknown} value - Candidate numeric value from a file or event.
 * @returns {boolean} Whether the value is a finite number.
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * @param {string} home - Path that may start with `~`.
 * @returns {string} Absolute-ish path with a leading `~` replaced by the home directory.
 */
function expandHome(home) {
  if (home === '~') return homedir()
  if (home.startsWith('~/') || home.startsWith('~\\')) return join(homedir(), home.slice(2))
  return home
}

/**
 * @returns {string} Directory that stores this profile's task records.
 */
function resolveDataDir() {
  const profileDir = process.env.DSH_PROFILE_DIR
  if (typeof profileDir === 'string' && profileDir.trim().length > 0) {
    return join(profileDir, 'plugin-data', 'dsh-local-task-overview')
  }
  const configuredHome = process.env.DSH_HOME
  const dshHome = typeof configuredHome === 'string' && configuredHome.trim().length > 0
    ? expandHome(configuredHome.trim())
    : join(homedir(), '.dsh')
  const profile = process.env.DSH_PROFILE
  const profileName = typeof profile === 'string' && profile.trim().length > 0 ? profile.trim() : 'default'
  return join(dshHome, 'plugin-data', 'dsh-local-task-overview', profileName)
}

/**
 * @returns {{ version: number, persistenceId: string | null, tasks: Record<string, object>, sessions: Record<string, object> }} Empty persistent state.
 */
function emptyState() {
  return { version: STATE_VERSION, persistenceId: null, tasks: {}, sessions: {} }
}

/**
 * @param {unknown} raw - Parsed JSON from the state file.
 * @returns {{ state: ReturnType<typeof emptyState>, suppressed: Set<string> }} Validated state and suppressed ids.
 */
function normalizeState(raw) {
  const state = emptyState()
  const suppressed = new Set()
  if (raw === null || typeof raw !== 'object' || raw.version !== STATE_VERSION) return { state, suppressed }
  if (typeof raw.persistenceId === 'string') state.persistenceId = raw.persistenceId
  if (raw.sessions !== null && typeof raw.sessions === 'object' && !Array.isArray(raw.sessions)) {
    for (const [sessionId, value] of Object.entries(raw.sessions)) {
      if (sessionId.length === 0 || value === null || typeof value !== 'object') continue
      state.sessions[sessionId] = {
        lastSeq: isFiniteNumber(value.lastSeq) ? Math.trunc(value.lastSeq) : -1,
        revision: typeof value.revision === 'string' ? value.revision : null,
        title: typeof value.title === 'string' && value.title.length > 0 ? value.title : null,
        openTurn: isFiniteNumber(value.openTurn) ? Math.trunc(value.openTurn) : null,
        parentSession: typeof value.parentSession === 'string' && value.parentSession.length > 0 ? value.parentSession : null,
        origin: typeof value.origin === 'string' && value.origin.length > 0 ? value.origin : null,
      }
    }
  }
  if (raw.tasks !== null && typeof raw.tasks === 'object' && !Array.isArray(raw.tasks)) {
    for (const [key, value] of Object.entries(raw.tasks)) {
      if (value === null || typeof value !== 'object') continue
      const task = normalizeTask(value)
      if (task === null) continue
      state.tasks[key] = task
    }
  }
  if (Array.isArray(raw.suppressed)) {
    for (const value of raw.suppressed) {
      if (typeof value === 'string' && value.length > 0) suppressed.add(value)
    }
  }
  return { state, suppressed }
}

/**
 * @param {unknown} raw - One stored task record.
 * @returns {object | null} Validated record, or null when the file value is unusable.
 */
function normalizeTask(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const { id, sessionId, turn, title, status, createdAt, updatedAt, completedAt, reason, error, cwd } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null
  if (!isFiniteNumber(turn) || !isFiniteNumber(createdAt) || !isFiniteNumber(updatedAt)) return null
  if (typeof status !== 'string' || !TASK_STATUSES.has(status)) return null
  return {
    id,
    sessionId,
    turn: Math.trunc(turn),
    title: typeof title === 'string' ? title : '',
    status,
    createdAt,
    updatedAt,
    completedAt: isFiniteNumber(completedAt) ? completedAt : null,
    reason: typeof reason === 'string' ? reason : null,
    error: typeof error === 'string' ? error : null,
    cwd: typeof cwd === 'string' ? cwd : null,
  }
}

/**
 * @param {string} sessionId - Owning Session id.
 * @param {number} turn - Turn number.
 * @returns {string} Stable task record identity.
 */
function taskIdOf(sessionId, turn) {
  return `${sessionId}:${turn}`
}

/**
 * @param {string} id - Task record identity.
 * @returns {{ sessionId: string, turn: number }} Parsed pieces; turn is NaN when malformed.
 */
function splitTaskId(id) {
  const index = id.lastIndexOf(':')
  if (index <= 0) return { sessionId: id, turn: Number.NaN }
  return { sessionId: id.slice(0, index), turn: Number(id.slice(index + 1)) }
}

/**
 * @param {readonly object[] | undefined} content - Message content blocks.
 * @returns {string} Collapsed first-prompt preview, empty when there is no text.
 */
function extractPrompt(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  const text = parts.join(' ').replace(/\s+/gu, ' ').trim()
  if (text.length === 0) return ''
  const chars = Array.from(text)
  return chars.length > MAX_PROMPT_CHARS ? `${chars.slice(0, MAX_PROMPT_CHARS - 1).join('')}…` : text
}

/**
 * @param {import('node:http').ServerResponse} res - Response to complete.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON-serializable response body.
 */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/**
 * @param {import('node:http').ServerResponse} res - Response to complete.
 * @param {string} allow - Supported method.
 */
function sendMethodNotAllowed(res, allow) {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.setHeader('cache-control', 'no-store')
  res.end()
}

/**
 * @param {import('node:http').IncomingMessage} req - Request whose body to read.
 * @param {number} limit - Maximum accepted byte length.
 * @returns {Promise<string | null>} Body text, or null when the body exceeds the limit.
 */
async function readBounded(req, limit) {
  let chunks = []
  let size = 0
  let exceeded = false
  for await (const chunk of req) {
    if (exceeded) continue
    size += chunk.length
    if (size > limit) {
      exceeded = true
      chunks = []
      continue
    }
    chunks.push(chunk)
  }
  return exceeded ? null : Buffer.concat(chunks, size).toString('utf8')
}

/** Owns task records, their fold from Session events, and their persistent file. */
class TaskStore {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx - Plugin context.
   */
  constructor(ctx) {
    this.ctx = ctx
    this.state = emptyState()
    this.suppressed = new Set()
    this.ready = false
    this.disposed = false
    this.revision = 0
    this.queue = []
    this.saveTimer = null
    this.writeChain = Promise.resolve()
    this.dir = resolveDataDir()
    this.file = join(this.dir, 'state.json')
  }

  /**
   * @param {string} message - Diagnostic text.
   * @param {unknown} [error] - Optional cause.
   */
  warn(message, error) {
    const detail = error instanceof Error ? `: ${error.message}` : error === undefined ? '' : `: ${String(error)}`
    const logger = this.ctx.logger
    if (logger !== undefined && typeof logger.warn === 'function') {
      logger.warn(`local-task-overview: ${message}${detail}`)
    } else {
      console.warn(`local-task-overview: ${message}${detail}`)
    }
  }

  /**
   * Load persisted records, fold stored Sessions, reconcile active records, and start serving.
   * @returns {Promise<void>} Resolution after initialization completes.
   */
  async initialize() {
    try {
      await this.loadState()
    } catch (error) {
      this.warn('could not load saved task records', error)
    }
    try {
      await this.seed()
    } catch (error) {
      this.warn('could not seed task records from Sessions', error)
    }
    try {
      this.reconcile()
    } catch (error) {
      this.warn('could not reconcile active task records', error)
    }
    this.ready = true
    this.revision += 1
    const queued = this.queue
    this.queue = []
    for (const run of queued) {
      try {
        run()
      } catch (error) {
        this.warn('queued Session event failed', error)
      }
    }
    this.scheduleSave()
  }

  /** @returns {Promise<void>} Resolution after the state file is considered. */
  async loadState() {
    let text
    try {
      text = await readFile(this.file, 'utf8')
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return
      throw error
    }
    let raw
    try {
      raw = JSON.parse(text)
    } catch (error) {
      this.warn('saved task records are not valid JSON; starting with empty history', error)
      return
    }
    const loaded = normalizeState(raw)
    this.state = loaded.state
    this.suppressed = loaded.suppressed
  }

  /**
   * @param {object} header - Session header.
   * @returns {{ lastSeq: number, revision: string | null, title: string | null, openTurn: number | null, parentSession: string | null, origin: string | null }} Session fold metadata.
   */
  ensureMeta(header) {
    let meta = this.state.sessions[header.id]
    if (meta === undefined) {
      meta = { lastSeq: -1, revision: null, title: null, openTurn: null, parentSession: null, origin: null }
      this.state.sessions[header.id] = meta
    }
    if (typeof header.parentSession === 'string' && header.parentSession.length > 0) meta.parentSession = header.parentSession
    if (typeof header.origin === 'string' && header.origin.length > 0) meta.origin = header.origin
    return meta
  }

  /**
   * Read stored Sessions that are new or whose log changed since the last scan.
   * @returns {Promise<void>} Resolution after every readable Session is folded.
   */
  async seed() {
    const query = this.ctx.get('sessionQuery')
    if (query === undefined) return
    let records
    try {
      records = await query.listSessions()
    } catch (error) {
      this.warn('could not list Sessions', error)
      return
    }
    const knownSessions = new Set()
    for (const record of records) {
      if (record !== null && typeof record === 'object' && typeof record.header?.id === 'string') {
        knownSessions.add(record.header.id)
      }
    }
    this.pruneMissingSessions(knownSessions)

    const persistence = this.ctx.get('sessionPersistence')
    const snapshots = new Map()
    let canUseRevision = false
    if (persistence !== undefined) {
      try {
        const list = await persistence.list()
        for (const snapshot of list) {
          if (snapshot !== null && typeof snapshot === 'object' && typeof snapshot.header?.id === 'string') {
            snapshots.set(snapshot.header.id, snapshot)
          }
        }
        const persistenceId = persistence.persistenceId
        if (typeof persistenceId === 'string' && persistenceId.length > 0) {
          if (this.state.persistenceId !== persistenceId) {
            this.state.persistenceId = persistenceId
            for (const meta of Object.values(this.state.sessions)) meta.revision = null
            canUseRevision = false
          } else {
            canUseRevision = true
          }
        }
      } catch (error) {
        this.warn('could not list persisted Sessions', error)
      }
    }

    const sessions = this.ctx.get('sessions')
    for (const record of records) {
      const header = record?.header
      if (header === undefined || typeof header.id !== 'string') continue
      const meta = this.ensureMeta(header)
      const live = sessions?.get?.(header.id)
      const liveSeq = live === undefined ? Number.NaN : Number(live.seq)
      if (Number.isFinite(liveSeq) && meta.lastSeq === liveSeq - 1) continue
      const snapshot = snapshots.get(header.id)
      if (live === undefined && snapshot !== undefined) {
        if (typeof snapshot.eventCount === 'number' && meta.lastSeq === snapshot.eventCount - 1) continue
        if (canUseRevision && meta.revision !== null && meta.revision === snapshot.revision) continue
      }
      if (live === undefined && snapshot === undefined && meta.lastSeq !== -1) continue
      await this.scanSession(query, header, snapshot)
    }
  }

  /**
   * @param {ReadonlySet<string>} knownSessions - Session ids currently known to the corpus.
   */
  pruneMissingSessions(knownSessions) {
    for (const [id, task] of Object.entries(this.state.tasks)) {
      if (!knownSessions.has(task.sessionId)) delete this.state.tasks[id]
    }
    for (const sessionId of Object.keys(this.state.sessions)) {
      if (!knownSessions.has(sessionId)) delete this.state.sessions[sessionId]
    }
    for (const id of [...this.suppressed]) {
      const { sessionId } = splitTaskId(id)
      if (!knownSessions.has(sessionId)) this.suppressed.delete(id)
    }
  }

  /**
   * @param {object} query - Session query service.
   * @param {object} header - Session header.
   * @param {object | undefined} snapshot - Matching persistence snapshot, when any.
   * @returns {Promise<void>} Resolution after the log is folded.
   */
  async scanSession(query, header, snapshot) {
    let log
    try {
      log = await query.readSession(header.id)
    } catch (error) {
      this.warn(`could not read Session ${header.id}`, error)
      return
    }
    const meta = this.ensureMeta(header)
    const events = Array.isArray(log.events) ? log.events : []
    const inherited = isFiniteNumber(log.inheritedEventCount) ? log.inheritedEventCount : 0
    for (const event of events) {
      if (event === null || typeof event !== 'object' || !isFiniteNumber(event.seq)) continue
      if (event.seq < inherited) continue
      this.processEvent(header, event)
    }
    if (events.length > 0 && isFiniteNumber(events[events.length - 1].seq)) {
      const lastSeq = events[events.length - 1].seq
      if (lastSeq > meta.lastSeq) meta.lastSeq = lastSeq
    } else {
      meta.lastSeq = -1
    }
    meta.revision = typeof snapshot?.revision === 'string' ? snapshot.revision : null
  }

  /**
   * Mark active records whose Session is not live, or whose open turn no longer matches, as interrupted.
   */
  reconcile() {
    const sessions = this.ctx.get('sessions')
    const now = Date.now()
    const pendingSessions = new Set()
    try {
      const pending = this.ctx.get('typertGateway')?.getPendingRemoteEvents?.() ?? []
      for (const event of pending) {
        const agentId = event !== null && typeof event === 'object' ? event.agentId : undefined
        if (typeof agentId === 'string' && agentId.length > 0) pendingSessions.add(agentId)
      }
    } catch {
      // An unavailable or changing gateway only means the initial pause state is unknown.
    }
    for (const task of Object.values(this.state.tasks)) {
      if (task.status !== 'running' && task.status !== 'waiting') continue
      const meta = this.state.sessions[task.sessionId]
      const live = sessions?.get?.(task.sessionId)
      if (live !== undefined && meta !== undefined && meta.openTurn === task.turn) {
        const next = pendingSessions.has(task.sessionId) ? 'waiting' : 'running'
        if (task.status !== next) {
          task.status = next
          task.updatedAt = now
        }
        continue
      }
      task.status = 'failed'
      task.reason = 'interrupted'
      task.completedAt = now
      task.updatedAt = now
      if (meta !== undefined && meta.openTurn === task.turn) meta.openTurn = null
    }
    for (const id of [...this.suppressed]) {
      const { sessionId, turn } = splitTaskId(id)
      const meta = this.state.sessions[sessionId]
      const live = sessions?.get?.(sessionId)
      if (live === undefined || meta === undefined || meta.openTurn !== turn) this.suppressed.delete(id)
    }
  }

  /**
   * Fold one committed Session event into task records.
   * @param {object} header - Session header.
   * @param {object} event - Session event with seq, time, type, and data.
   * @returns {boolean} Whether a persisted task fact changed.
   */
  processEvent(header, event) {
    const meta = this.ensureMeta(header)
    if (!isFiniteNumber(event.seq) || event.seq <= meta.lastSeq) return false
    meta.lastSeq = event.seq
    const data = event.data
    if (event.type === 'turn/start') {
      const turn = isFiniteNumber(data?.turn) ? Math.trunc(data.turn) : Number.NaN
      if (!Number.isFinite(turn)) return false
      let changed = false
      if (meta.openTurn !== null && meta.openTurn !== turn) {
        const previousId = taskIdOf(header.id, meta.openTurn)
        if (this.suppressed.has(previousId)) {
          this.suppressed.delete(previousId)
          changed = true
        }
        const previous = this.state.tasks[previousId]
        if (previous !== undefined && (previous.status === 'running' || previous.status === 'waiting')) {
          previous.status = 'failed'
          previous.reason = 'interrupted'
          previous.completedAt = event.time
          previous.updatedAt = event.time
          changed = true
        }
      }
      meta.openTurn = turn
      for (const suppressedId of [...this.suppressed]) {
        const { sessionId, turn: suppressedTurn } = splitTaskId(suppressedId)
        if (sessionId === header.id && suppressedTurn !== turn) this.suppressed.delete(suppressedId)
      }
      const id = taskIdOf(header.id, turn)
      if (this.suppressed.has(id)) return changed
      const existing = this.state.tasks[id]
      if (existing !== undefined) {
        if (existing.status === 'running' && existing.completedAt === null) {
          existing.updatedAt = event.time
          return true
        }
        existing.status = 'running'
        existing.completedAt = null
        existing.reason = null
        existing.error = null
        existing.updatedAt = event.time
        return true
      }
      this.state.tasks[id] = {
        id,
        sessionId: header.id,
        turn,
        title: '',
        status: 'running',
        createdAt: event.time,
        updatedAt: event.time,
        completedAt: null,
        reason: null,
        error: null,
        cwd: typeof header.cwd === 'string' ? header.cwd : null,
      }
      return true
    }
    if (event.type === 'user/message') {
      if (data?.source?.kind !== 'user') return false
      if (meta.openTurn === null) return false
      const id = taskIdOf(header.id, meta.openTurn)
      if (this.suppressed.has(id)) return false
      const task = this.state.tasks[id]
      if (task === undefined || task.title.length > 0) return false
      const title = extractPrompt(data.content)
      if (title.length === 0) return false
      task.title = title
      task.updatedAt = event.time
      return true
    }
    if (event.type === 'turn/end') {
      const turn = isFiniteNumber(data?.turn) ? Math.trunc(data.turn) : Number.NaN
      if (!Number.isFinite(turn)) return false
      if (meta.openTurn === turn) meta.openTurn = null
      const id = taskIdOf(header.id, turn)
      if (this.suppressed.has(id)) {
        this.suppressed.delete(id)
        return true
      }
      const reason = data?.reason
      const kind = typeof reason?.kind === 'string' ? reason.kind : 'completed'
      let error = null
      if (kind === 'error' && reason?.error !== null && typeof reason?.error === 'object' && typeof reason.error.message === 'string') {
        error = reason.error.message
      }
      let task = this.state.tasks[id]
      if (task === undefined) {
        task = {
          id,
          sessionId: header.id,
          turn,
          title: '',
          status: 'running',
          createdAt: event.time,
          updatedAt: event.time,
          completedAt: null,
          reason: null,
          error: null,
          cwd: typeof header.cwd === 'string' ? header.cwd : null,
        }
        this.state.tasks[id] = task
      }
      task.status = kind === 'completed' ? 'completed' : 'failed'
      task.reason = kind
      task.error = error
      task.completedAt = event.time
      task.updatedAt = event.time
      return true
    }
    if (event.type === 'session/title') {
      const title = data?.title
      if (typeof title !== 'string' || title.length === 0) return false
      if (meta.title === title) return false
      meta.title = title
      return true
    }
    return false
  }

  /**
   * @param {object} session - Live Session.
   * @param {object} event - Committed event.
   */
  onSessionEvent(session, event) {
    if (this.disposed || session === undefined || event === undefined) return
    if (!this.ready) {
      this.queue.push(() => this.handleSessionEvent(session, event))
      return
    }
    this.handleSessionEvent(session, event)
  }

  /**
   * @param {object} session - Live Session.
   * @param {object} event - Committed event.
   */
  handleSessionEvent(session, event) {
    if (this.disposed) return
    const inherited = isFiniteNumber(session.inheritedEventCount) ? session.inheritedEventCount : 0
    if (isFiniteNumber(event.seq) && event.seq < inherited) return
    const changed = this.processEvent(session.header, event)
    if (changed) this.commitChange()
  }

  /**
   * @param {{ agent?: { id?: string }, id?: string }} payload - Pause payload.
   */
  onAgentPaused(payload) {
    this.onAgentPauseState(payload, 'waiting')
  }

  /**
   * @param {{ agent?: { id?: string }, id?: string }} payload - Resume payload.
   */
  onAgentResumed(payload) {
    this.onAgentPauseState(payload, 'running')
  }

  /**
   * @param {{ agent?: { id?: string }, id?: string }} payload - Pause or resume payload.
   * @param {'running' | 'waiting'} status - Status to apply to the open turn.
   */
  onAgentPauseState(payload, status) {
    if (this.disposed || payload === undefined) return
    if (!this.ready) {
      this.queue.push(() => this.applyAgentPauseState(payload, status))
      return
    }
    this.applyAgentPauseState(payload, status)
  }

  /**
   * @param {{ agent?: { id?: string }, id?: string }} payload - Pause or resume payload.
   * @param {'running' | 'waiting'} status - Status to apply to the open turn.
   */
  applyAgentPauseState(payload, status) {
    if (this.disposed) return
    const sessionId = payload?.agent?.id
    if (typeof sessionId !== 'string') return
    const meta = this.state.sessions[sessionId]
    if (meta === undefined || meta.openTurn === null) return
    const id = taskIdOf(sessionId, meta.openTurn)
    if (this.suppressed.has(id)) return
    const task = this.state.tasks[id]
    if (task === undefined) return
    if (status === 'waiting') {
      if (task.status !== 'running') return
      task.status = 'waiting'
      task.updatedAt = Date.now()
      this.commitChange()
      return
    }
    if (task.status !== 'waiting') return
    task.status = 'running'
    task.updatedAt = Date.now()
    this.commitChange()
  }

  /**
   * @param {object} session - Disposed Session.
   */
  onSessionDisposed(session) {
    if (this.disposed || session === undefined) return
    if (!this.ready) {
      this.queue.push(() => this.closeOpenTurn(session.id))
      return
    }
    this.closeOpenTurn(session.id)
  }

  /**
   * @param {string} sessionId - Session whose open turn will not receive an end event.
   */
  closeOpenTurn(sessionId) {
    if (this.disposed) return
    const meta = this.state.sessions[sessionId]
    if (meta === undefined || meta.openTurn === null) return
    const id = taskIdOf(sessionId, meta.openTurn)
    meta.openTurn = null
    if (this.suppressed.has(id)) {
      this.suppressed.delete(id)
      this.commitChange()
      return
    }
    const task = this.state.tasks[id]
    if (task === undefined || (task.status !== 'running' && task.status !== 'waiting')) return
    const now = Date.now()
    task.status = 'failed'
    task.reason = 'interrupted'
    task.completedAt = now
    task.updatedAt = now
    this.commitChange()
  }

  /**
   * @param {{ sessionIds?: readonly string[] }} request - Deletion announcement.
   */
  onSessionDeleted(request) {
    if (this.disposed || request === undefined || !Array.isArray(request.sessionIds)) return
    if (!this.ready) {
      this.queue.push(() => this.applySessionDeleted(request))
      return
    }
    this.applySessionDeleted(request)
  }

  /**
   * @param {{ sessionIds: readonly string[] }} request - Deletion announcement.
   */
  applySessionDeleted(request) {
    if (this.disposed) return
    let changed = false
    const removed = new Set(request.sessionIds)
    for (const [id, task] of Object.entries(this.state.tasks)) {
      if (removed.has(task.sessionId)) {
        delete this.state.tasks[id]
        changed = true
      }
    }
    for (const sessionId of removed) {
      if (this.state.sessions[sessionId] !== undefined) {
        delete this.state.sessions[sessionId]
        changed = true
      }
      for (const id of [...this.suppressed]) {
        if (splitTaskId(id).sessionId === sessionId) {
          this.suppressed.delete(id)
          changed = true
        }
      }
    }
    if (changed) this.commitChange()
  }

  /** Record a task fact change and schedule the state write. */
  commitChange() {
    if (this.disposed) return
    this.revision += 1
    this.scheduleSave()
  }

  /** Write state after a short coalescing delay. */
  scheduleSave() {
    if (this.disposed || this.saveTimer !== null) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.enqueueWrite().catch(error => {
        this.warn('could not save task records', error)
      })
    }, SAVE_DELAY_MS)
    if (typeof this.saveTimer.unref === 'function') this.saveTimer.unref()
  }

  /**
   * @returns {Promise<void>} Resolution after the current state file write settles.
   */
  enqueueWrite() {
    const write = async () => {
      const payload = JSON.stringify({
        version: STATE_VERSION,
        persistenceId: this.state.persistenceId,
        tasks: this.state.tasks,
        sessions: this.state.sessions,
        suppressed: [...this.suppressed],
      })
      await mkdir(this.dir, { recursive: true })
      const temporary = `${this.file}.tmp-${process.pid}-${Date.now()}`
      await writeFile(temporary, payload, 'utf8')
      await rename(temporary, this.file)
    }
    const result = this.writeChain.then(write, write)
    this.writeChain = result.then(() => undefined, () => undefined)
    return result
  }

  /**
   * @param {object} task - Stored record.
   * @param {Map<string, object | null>} workspaceCache - Per-snapshot workspace lookup cache.
   * @returns {object} Client-facing task view.
   */
  viewOf(task, workspaceCache) {
    let workspace = workspaceCache.get(task.sessionId)
    if (workspace === undefined) {
      const registry = this.ctx.get('workspaceRegistry')
      let resolved = null
      try {
        resolved = registry?.resolveBySession?.(task.sessionId) ?? null
      } catch {
        resolved = null
      }
      workspace = resolved === null ? null : {
        id: typeof resolved.id === 'string' ? resolved.id : null,
        title: typeof resolved.title === 'string' && resolved.title.length > 0 ? resolved.title : null,
      }
      workspaceCache.set(task.sessionId, workspace)
    }
    const meta = this.state.sessions[task.sessionId]
    const sessionTitle = meta !== undefined && typeof meta.title === 'string' && meta.title.length > 0 ? meta.title : null
    const parentMeta = meta?.parentSession != null ? this.state.sessions[meta.parentSession] : undefined
    let workspaceTitle = workspace !== null ? workspace.title : null
    if (workspaceTitle === null && typeof task.cwd === 'string' && task.cwd.length > 0) {
      workspaceTitle = basename(task.cwd) || task.cwd
    }
    return {
      id: task.id,
      sessionId: task.sessionId,
      turn: task.turn,
      title: task.title,
      status: task.status,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      completedAt: task.completedAt ?? null,
      reason: task.reason ?? null,
      error: task.error ?? null,
      cwd: task.cwd ?? null,
      sessionTitle,
      parentSessionId: meta?.parentSession ?? null,
      parentSessionTitle: parentMeta !== undefined && typeof parentMeta.title === 'string' && parentMeta.title.length > 0 ? parentMeta.title : null,
      origin: meta?.origin ?? null,
      workspaceId: workspace !== null ? workspace.id : null,
      workspaceTitle,
    }
  }

  /** @returns {{ ready: boolean, revision: number, tasks: object[] }} Current snapshot for the Client. */
  snapshot() {
    if (!this.ready) return { ready: false, revision: this.revision, tasks: [] }
    const workspaceCache = new Map()
    const tasks = Object.values(this.state.tasks).map(task => this.viewOf(task, workspaceCache))
    const active = task => task.status === 'running' || task.status === 'waiting'
    tasks.sort((left, right) => {
      const leftActive = active(left)
      const rightActive = active(right)
      if (leftActive !== rightActive) return leftActive ? -1 : 1
      if (leftActive) {
        if (left.status !== right.status) return left.status === 'running' ? -1 : 1
        return right.createdAt - left.createdAt
      }
      const leftTime = left.completedAt ?? left.updatedAt
      const rightTime = right.completedAt ?? right.updatedAt
      return rightTime - leftTime
    })
    return { ready: true, revision: this.revision, tasks }
  }

  /**
   * Remove one record on request from the Client.
   * @param {string} id - Task record identity.
   * @returns {Promise<{ ready: boolean, revision: number, tasks: object[] }>} Snapshot after the write settles.
   */
  async remove(id) {
    const existing = this.state.tasks[id]
    if (existing === undefined) return this.snapshot()
    delete this.state.tasks[id]
    const active = existing.status === 'running' || existing.status === 'waiting'
    if (active) this.suppressed.add(id)
    this.revision += 1
    try {
      await this.enqueueWrite()
    } catch (error) {
      this.state.tasks[id] = existing
      if (active) this.suppressed.delete(id)
      this.revision += 1
      throw error
    }
    return this.snapshot()
  }

  /**
   * Remove every task record displayed under one Session row, including its sub-conversations.
   * The Session itself and its stored title remain; new turns appear again as new records.
   * @param {string} sessionId - Root or child Session identity to remove from the overview.
   * @returns {Promise<{ ready: boolean, revision: number, tasks: object[] }>} Snapshot after the write settles.
   */
  async removeSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return this.snapshot()
    const removedSessions = new Set([sessionId])
    let added = true
    while (added) {
      added = false
      for (const [id, meta] of Object.entries(this.state.sessions)) {
        if (removedSessions.has(id)) continue
        if (typeof meta.parentSession === 'string' && removedSessions.has(meta.parentSession)) {
          removedSessions.add(id)
          added = true
        }
      }
    }
    const removed = []
    for (const [id, task] of Object.entries(this.state.tasks)) {
      if (!removedSessions.has(task.sessionId)) continue
      removed.push({ id, task, active: task.status === 'running' || task.status === 'waiting' })
    }
    if (removed.length === 0) return this.snapshot()
    for (const item of removed) {
      delete this.state.tasks[item.id]
      if (item.active) this.suppressed.add(item.id)
    }
    this.revision += 1
    try {
      await this.enqueueWrite()
    } catch (error) {
      for (const item of removed) {
        this.state.tasks[item.id] = item.task
        if (item.active) this.suppressed.delete(item.id)
      }
      this.revision += 1
      throw error
    }
    return this.snapshot()
  }

  /**
   * Answer one owner-only API request.
   * @param {import('node:http').IncomingMessage} req - Request.
   * @param {import('node:http').ServerResponse} res - Response.
   * @param {import('@deepseek-ai/dsh-typert-protocol').PeerScope | undefined} peer - Admitted peer.
   * @returns {Promise<void>} Resolution after the response ends.
   */
  async handle(req, res, peer) {
    if (peer === undefined || peer.principal?.kind !== 'owner') {
      sendJson(res, 403, { ok: false, error: 'forbidden' })
      return
    }
    let pathname
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-request' })
      return
    }
    if (pathname === `${API_PREFIX}${STATE_PATH}`) {
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      sendJson(res, 200, this.snapshot())
      return
    }
    if (pathname === `${API_PREFIX}${REMOVE_PATH}`) {
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }
      const text = await readBounded(req, MAX_REQUEST_BYTES)
      if (text === null) {
        sendJson(res, 413, { ok: false, error: 'request-too-large' })
        return
      }
      let body
      try {
        body = JSON.parse(text)
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid-json' })
        return
      }
      if (body === null || typeof body !== 'object' || typeof body.id !== 'string' || body.id.length === 0 || body.id.length > 1024) {
        sendJson(res, 400, { ok: false, error: 'invalid-request' })
        return
      }
      try {
        const state = await this.remove(body.id)
        sendJson(res, 200, { ok: true, state })
      } catch (error) {
        this.warn('could not remove task record', error)
        sendJson(res, 500, { ok: false, error: 'remove-failed' })
      }
      return
    }
    if (pathname === `${API_PREFIX}${REMOVE_SESSION_PATH}`) {
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }
      const text = await readBounded(req, MAX_REQUEST_BYTES)
      if (text === null) {
        sendJson(res, 413, { ok: false, error: 'request-too-large' })
        return
      }
      let body
      try {
        body = JSON.parse(text)
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid-json' })
        return
      }
      if (body === null || typeof body !== 'object' || typeof body.sessionId !== 'string' || body.sessionId.length === 0 || body.sessionId.length > 1024) {
        sendJson(res, 400, { ok: false, error: 'invalid-request' })
        return
      }
      try {
        const state = await this.removeSession(body.sessionId)
        sendJson(res, 200, { ok: true, state })
      } catch (error) {
        this.warn('could not remove session record', error)
        sendJson(res, 500, { ok: false, error: 'remove-failed' })
      }
      return
    }
    sendJson(res, 404, { ok: false, error: 'not-found' })
  }

  /**
   * Flush the final state write and stop future persistence.
   * @returns {Promise<void>} Resolution after the final write settles.
   */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    try {
      await this.enqueueWrite()
    } catch (error) {
      this.warn('could not save task records on unload', error)
    }
  }
}

/**
 * Register the owner-only API route, Session observers, and persistent task store.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  const store = new TaskStore(ctx)
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      auth: 'required',
      handler: (req, res, peer) => store.handle(req, res, peer),
    }),
    'local-task-overview: API route',
  )
  ctx.on('session/event', (session, event) => store.onSessionEvent(session, event))
  ctx.on('session/disposed', session => store.onSessionDisposed(session))
  ctx.on('agent/paused', payload => store.onAgentPaused(payload))
  ctx.on('agent/resumed', payload => store.onAgentResumed(payload))
  ctx.on('workspace/session-deleted', request => store.onSessionDeleted(request))
  ctx.effect(() => () => store.dispose(), 'local-task-overview: task store')
  void store.initialize()
}
