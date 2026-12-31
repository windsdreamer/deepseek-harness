import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'

interface RequestLike extends Readable {
  method: string
  url: string
}

interface ResponseCapture {
  statusCode: number
  body: string
  setHeader: (name: string, value: string) => void
  end: (chunk?: string) => void
}

type Handler = (req: RequestLike, res: ResponseCapture, peer: unknown) => Promise<void>

function responseCapture(): ResponseCapture {
  return {
    statusCode: 0,
    body: '',
    setHeader: () => {},
    end(chunk?: string) {
      if (chunk !== undefined) this.body += chunk
    },
  }
}

async function request(handler: Handler, method: string, url: string, payload?: unknown) {
  const req = Object.assign(
    Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]),
    { method, url },
  )
  const res = responseCapture()
  await handler(req, res, { principal: { kind: 'owner' } })
  return { status: res.statusCode, body: res.body.length === 0 ? undefined : JSON.parse(res.body) as unknown }
}

async function waitForReady(handler: Handler): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await request(handler, 'GET', '/api/local-task-overview/state')
    if ((result.body as { ready?: boolean }).ready === true) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('task overview Host did not become ready')
}

function createHost() {
  let handler: Handler | undefined
  const cleanups: (() => unknown)[] = []
  const events = new Map<string, (...args: unknown[]) => void>()
  const ctx = {
    webServer: {
      register: (route: { handler: Handler }) => {
        handler = route.handler
        return () => {}
      },
    },
    effect: (fn: () => unknown) => {
      const result = fn()
      const cleanup = typeof result === 'function' ? result as () => unknown : () => {}
      cleanups.push(cleanup)
      return cleanup
    },
    on: (name: string, callback: (...args: unknown[]) => void) => {
      events.set(name, callback)
      return () => {}
    },
    get: (name: string) => {
      if (name !== 'sessionQuery') return undefined
      return {
        listSessions: async () => [{ header: { id: 's1', cwd: '/tmp/work' } }],
        readSession: async () => ({ events: [] }),
      }
    },
    logger: { warn: vi.fn() },
  }
  return {
    ctx,
    events,
    get handler() {
      if (handler === undefined) throw new Error('web route was not registered')
      return handler
    },
    async dispose() {
      for (const cleanup of cleanups.reverse()) await cleanup()
    },
  }
}

describe('task overview Host', () => {
  const previousProfile = process.env.DSH_PROFILE_DIR
  let profileDir: string | undefined

  afterEach(async () => {
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    if (profileDir !== undefined) await rm(profileDir, { recursive: true, force: true })
    profileDir = undefined
  })

  it('folds turns into persistent records and removes them through the owner API', async () => {
    profileDir = await mkdtemp(join(tmpdir(), 'dsh-task-overview-'))
    process.env.DSH_PROFILE_DIR = profileDir
    const plugin = await import(/* @vite-ignore */ new URL('../src/index.js', import.meta.url).href) as {
      apply: (ctx: unknown) => void
    }
    const host = createHost()
    plugin.apply(host.ctx)
    await waitForReady(host.handler)

    const session = { header: { id: 's1', cwd: '/tmp/work' }, inheritedEventCount: 0 }
    const emit = (event: unknown) => host.events.get('session/event')?.(session, event)
    emit({ seq: 1, time: 1000, type: 'turn/start', data: { turn: 1 } })
    emit({ seq: 2, time: 1001, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Fix the build' }] } })
    emit({ seq: 3, time: 1002, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    emit({ seq: 4, time: 1003, type: 'session/title', data: { title: 'Build session' } })

    const state = await request(host.handler, 'GET', '/api/local-task-overview/state')
    expect(state.status).toBe(200)
    const tasks = (state.body as { tasks: { id: string; title: string; status: string; sessionTitle: string }[] }).tasks
    expect(tasks).toEqual([
      expect.objectContaining({ id: 's1:1', title: 'Fix the build', status: 'completed', sessionTitle: 'Build session' }),
    ])

    await host.dispose()

    const reloaded = createHost()
    plugin.apply(reloaded.ctx)
    await waitForReady(reloaded.handler)
    const persisted = await request(reloaded.handler, 'GET', '/api/local-task-overview/state')
    expect((persisted.body as { tasks: unknown[] }).tasks).toHaveLength(1)

    const removed = await request(reloaded.handler, 'POST', '/api/local-task-overview/remove', { id: 's1:1' })
    expect(removed.status).toBe(200)
    expect((removed.body as { ok: boolean; state: { tasks: unknown[] } }).state.tasks).toEqual([])
    await reloaded.dispose()
  })
})
