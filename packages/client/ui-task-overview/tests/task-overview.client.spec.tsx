// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { apply } from '../src/client/index.ts'

interface Task {
  id: string
  sessionId: string
  turn: number
  title: string
  status: 'running' | 'waiting' | 'completed' | 'failed'
  createdAt: number
  updatedAt: number
  completedAt: number | null
  reason: string | null
  error: string | null
  cwd: string | null
  workspaceTitle: string | null
  parentSessionId: string | null
  parentSessionTitle: string | null
  origin: string | null
  sessionTitle: string | null
}

interface RegisteredEntry {
  options: {
    name: string
    inject: () => { hooks?: Record<string, unknown>; [key: string]: unknown }
  }
  component: React.ComponentType<Record<string, unknown>>
}

const base: Omit<Task, 'id' | 'sessionId' | 'turn' | 'title' | 'status' | 'completedAt' | 'sessionTitle'> = {
  createdAt: 10,
  updatedAt: 20,
  reason: null,
  error: null,
  cwd: null,
  workspaceTitle: 'Work',
  parentSessionId: null,
  parentSessionTitle: null,
  origin: null,
}

function task(id: string, sessionId: string, turn: number, title: string, status: Task['status'], sessionTitle: string, completedAt: number | null = null): Task {
  return { ...base, id, sessionId, turn, title, status, sessionTitle, completedAt }
}

function installDesktopBridge() {
  const setCompletedUnread = vi.fn(async (_count: number) => {})
  Object.defineProperty(window, 'dshDesktop', { configurable: true, value: { taskAttention: { setCompletedUnread } } })
  return setCompletedUnread
}

function createClient(initialTasks: Task[]) {
  let current = initialTasks
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ready: true, tasks: current }),
  }))
  vi.stubGlobal('fetch', fetchMock)
  const entries: RegisteredEntry[] = []
  const cleanups: (() => void)[] = []
  const openSession = vi.fn()
  const ctx = {
    effect: (fn: () => unknown) => {
      const result = fn()
      const dispose = typeof result === 'function' ? result as () => void : () => {}
      cleanups.push(dispose)
      return dispose
    },
    locale: {
      register: () => () => {},
      bind: () => (key: string) => key,
    },
    slots: {
      spec: (name: string) => name === 'leftbar' ? {} : undefined,
      inject: (_name: string, callback: () => () => void) => callback(),
      register: (options: RegisteredEntry['options'], component: React.ComponentType<Record<string, unknown>>) => {
        entries.push({ options, component })
        return () => {}
      },
    },
    layout: { openLeftbar: () => {}, closeLeftbar: () => {} },
    uiWorkspace: { openSession },
    sessions: {},
    get: () => undefined,
  }
  apply(ctx)
  return {
    entries,
    fetchMock,
    openSession,
    setTasks: (next: Task[]) => { current = next },
    dispose: () => {
      for (const dispose of cleanups.reverse()) dispose()
      vi.unstubAllGlobals()
    },
  }
}

function renderEntry(entry: RegisteredEntry) {
  const injected = entry.options.inject()
  const hookProps: Record<string, unknown> = {}
  for (const [name, source] of Object.entries(injected.hooks ?? {})) {
    hookProps[`use${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`] = bindSnapshotSelector(source as never)
  }
  const t = (key: string, params?: { title?: string }) => params?.title === undefined ? key : `${key}:${params.title}`
  return render(React.createElement(entry.component, { ...injected, ...hookProps, t }))
}

describe('task overview Client', () => {
  afterEach(() => {
    cleanup()
    localStorage.clear()
    Reflect.deleteProperty(window, 'dshDesktop')
  })

  it('shows a completion toast and opens its session when clicked', async () => {
    const setCompletedUnread = installDesktopBridge()
    const client = createClient([task('s1:1', 's1', 1, 'Root task', 'running', 'Root Session')])
    const entry = client.entries.find(item => item.options.name === 'shell.overlay')
    if (entry === undefined) throw new Error('toast entry was not registered')
    const view = renderEntry(entry)
    await waitFor(() => { expect(client.fetchMock).toHaveBeenCalled() })
    await new Promise(resolve => setTimeout(resolve, 50))

    client.setTasks([task('s1:1', 's1', 1, 'Root task', 'completed', 'Root Session', 30)])
    await waitFor(() => {
      expect(view.container.textContent).toContain('toast.completed:Root task')
    }, { timeout: 3000 })
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1])
    fireEvent.click(view.container.querySelector<HTMLButtonElement>('.lto-toastMain')!)
    await waitFor(() => { expect(client.openSession).toHaveBeenCalledWith('s1') })
    await waitFor(() => { expect(view.container.textContent).not.toContain('toast.completed:Root task') })
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
    client.dispose()
  })

  it('clears a completed alert and toast when the same session starts a new task', async () => {
    const setCompletedUnread = installDesktopBridge()
    const client = createClient([task('s1:1', 's1', 1, 'First task', 'running', 'Root Session')])
    const lights = client.entries.find(item => item.options.name === 'desktop.tabs.leading')
    const toasts = client.entries.find(item => item.options.name === 'shell.overlay')
    if (lights === undefined || toasts === undefined) throw new Error('task overview entries were not registered')
    const lightsView = renderEntry(lights)
    const toastView = renderEntry(toasts)
    await waitFor(() => { expect(client.fetchMock).toHaveBeenCalled() })
    await new Promise(resolve => setTimeout(resolve, 50))

    client.setTasks([task('s1:1', 's1', 1, 'First task', 'completed', 'Root Session', 30)])
    await waitFor(() => {
      expect(lightsView.container.querySelector('.lto-lightCompleted.lto-lightOn')).not.toBeNull()
      expect(toastView.container.textContent).toContain('toast.completed:First task')
    }, { timeout: 3000 })

    client.setTasks([
      task('s1:1', 's1', 1, 'First task', 'completed', 'Root Session', 30),
      task('s1:2', 's1', 2, 'Second task', 'running', 'Root Session'),
    ])
    await waitFor(() => {
      expect(lightsView.container.querySelector('.lto-lightCompleted.lto-lightOn')).toBeNull()
      expect(lightsView.container.querySelector('.lto-lightRunning.lto-lightOn')).not.toBeNull()
      expect(toastView.container.textContent).not.toContain('toast.completed:First task')
    }, { timeout: 3000 })
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
    client.dispose()
  })

  it('keeps acknowledged failures dismissed until the task changes state', async () => {
    localStorage.setItem('dsh.local-task-overview.ack', JSON.stringify([['f1:1', 'failed']]))
    const failed = task('f1:1', 'f1', 1, 'Fail task', 'failed', 'Failed Session', 19)
    const client = createClient([failed])
    const lights = client.entries.find(item => item.options.name === 'desktop.tabs.leading')
    if (lights === undefined) throw new Error('status lights entry was not registered')
    const view = renderEntry(lights)
    await waitFor(() => { expect(client.fetchMock).toHaveBeenCalled() })
    await waitFor(() => { expect(view.container.querySelector('.lto-lights')).not.toBeNull() })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(view.container.querySelector('.lto-lightError')).toBeNull()

    client.setTasks([task('f1:1', 'f1', 1, 'Fail task', 'running', 'Failed Session')])
    await waitFor(() => { expect(view.container.querySelector('.lto-lightRunning.lto-lightOn')).not.toBeNull() }, { timeout: 3000 })
    client.setTasks([task('f1:1', 'f1', 1, 'Fail task', 'failed', 'Failed Session', 20)])
    await waitFor(() => { expect(view.container.querySelector('.lto-lightError')).not.toBeNull() }, { timeout: 3000 })
    client.dispose()
  })

  it('uses the latest settled task for a session row despite an earlier failure', async () => {
    const earlierFailure = task('s1:1', 's1', 1, 'Earlier failure', 'failed', 'Root Session', 20)
    const client = createClient([
      earlierFailure,
      task('s1:2', 's1', 2, 'Latest task', 'running', 'Root Session'),
    ])
    const entry = client.entries.find(item => item.options.name === 'leftbar')
    if (entry === undefined) throw new Error('task overview panel was not registered')
    const view = renderEntry(entry)
    await waitFor(() => { expect(client.fetchMock).toHaveBeenCalled() })
    await waitFor(() => { expect(view.container.querySelector('.lto-sessionRow .lto-status-running')).not.toBeNull() }, { timeout: 3000 })

    client.setTasks([
      earlierFailure,
      task('s1:2', 's1', 2, 'Latest task', 'completed', 'Root Session', 30),
    ])
    await waitFor(() => { expect(view.container.querySelector('.lto-sessionRow .lto-status-completed')).not.toBeNull() }, { timeout: 3000 })
    expect(view.container.querySelector('.lto-sessionRow .lto-status-failed')).toBeNull()

    client.setTasks([
      earlierFailure,
      task('s1:2', 's1', 2, 'Latest task', 'completed', 'Root Session', 30),
      task('s1:3', 's1', 3, 'New failure', 'failed', 'Root Session', 40),
    ])
    await waitFor(() => { expect(view.container.querySelector('.lto-sessionRow .lto-status-failed')).not.toBeNull() }, { timeout: 3000 })
    expect(view.container.querySelector('.lto-sessionRow .lto-status-completed')).toBeNull()
    client.dispose()
  })
})
