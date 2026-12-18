import { describe, expect, it } from 'vitest'
import { DesktopTabsController, LAN_CONNECTIONS_STORAGE_KEY } from '../src/client/lan-connections.ts'

function storage() {
  const values = new Map<string, string>()
  const value = {
    get length() { return values.size },
    clear: () => { values.clear() },
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => { values.delete(key) },
    setItem: (key: string, item: string) => { values.set(key, item) },
  } satisfies Storage
  return { value, values }
}

describe('DesktopTabsController', () => {
  it('adds multiple named tabs, normalizes addresses, and persists no login token', () => {
    const { value, values } = storage()
    const tabs = new DesktopTabsController(value)
    const first = tabs.add('Design PC', 'http://10.0.0.20:3080/?token=secret-a')
    const second = tabs.add('', 'http://10.0.0.21:3080/')
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (!first.ok || !second.ok) throw new Error('expected connections')
    expect(tabs.getSnapshot().connections).toEqual([
      { id: first.id, name: 'Design PC', url: 'http://10.0.0.20:3080/' },
      { id: second.id, name: '10.0.0.21:3080', url: 'http://10.0.0.21:3080/' },
    ])
    expect(tabs.getSnapshot().openIds).toEqual([first.id, second.id])
    expect(tabs.getSnapshot().activeLanId).toBe(second.id)
    expect(tabs.getSnapshot().seeds[first.id]).toBe('http://10.0.0.20:3080/?token=secret-a')
    expect(values.get(LAN_CONNECTIONS_STORAGE_KEY)).not.toContain('secret-a')
    expect(values.get(LAN_CONNECTIONS_STORAGE_KEY)).not.toContain('token')
  })

  it('rejects invalid addresses and duplicate names', () => {
    const tabs = new DesktopTabsController(storage().value)
    expect(tabs.add('A', 'ftp://10.0.0.20/')).toEqual({ ok: false, reason: 'invalid-address' })
    expect(tabs.add('A', 'http://user:pass@10.0.0.20/')).toEqual({ ok: false, reason: 'invalid-address' })
    expect(tabs.add('A', 'http://10.0.0.20:3080/').ok).toBe(true)
    expect(tabs.add('a', 'http://10.0.0.21:3080/')).toEqual({ ok: false, reason: 'duplicate-name' })
    const duplicate = tabs.add('a', 'http://10.0.0.21:3080/')
    if (duplicate.ok) throw new Error('expected duplicate name rejection')
    expect(duplicate.reason).toBe('duplicate-name')
  })

  it('renames tabs, closes without deleting, and restores saved names after restart', () => {
    const { value } = storage()
    const tabs = new DesktopTabsController(value)
    const added = tabs.add('Old name', 'http://10.0.0.20:3080/?token=secret')
    if (!added.ok) throw new Error('expected connection')
    expect(tabs.rename(added.id, '  Office   PC  ')).toEqual({ ok: true, id: added.id })
    expect(tabs.getSnapshot().connections[0]?.name).toBe('Office PC')
    expect(tabs.rename(added.id, '')).toEqual({ ok: false, reason: 'empty-name' })
    tabs.close(added.id)
    expect(tabs.getSnapshot().openIds).toEqual([])
    expect(tabs.getSnapshot().connections[0]?.name).toBe('Office PC')
    expect(tabs.getSnapshot().statuses).toEqual({})

    const restored = new DesktopTabsController(value)
    expect(restored.getSnapshot().connections[0]?.name).toBe('Office PC')
    expect(restored.getSnapshot().openIds).toEqual([])
    expect(restored.getSnapshot().seeds).toEqual({})
    expect(restored.getSnapshot().statuses).toEqual({})
    expect(restored.open(added.id)).toBe(true)
    expect(restored.getSnapshot().openIds).toEqual([added.id])
    expect(restored.getSnapshot().activeLanId).toBe(added.id)
  })

  it('removes a saved connection and its open tab', () => {
    const tabs = new DesktopTabsController(storage().value)
    const added = tabs.add('Office PC', 'http://10.0.0.20:3080/')
    if (!added.ok) throw new Error('expected connection')
    tabs.remove(added.id)
    expect(tabs.getSnapshot().connections).toEqual([])
    expect(tabs.getSnapshot().openIds).toEqual([])
    expect(tabs.getSnapshot().activeLanId).toBeNull()
  })

  it('tracks transient guest statuses only for open connections and clears them on close or removal', () => {
    const { value } = storage()
    const tabs = new DesktopTabsController(value)
    const added = tabs.add('Office PC', 'http://10.0.0.20:3080/')
    if (!added.ok) throw new Error('expected connection')
    tabs.setClientStatus(added.id, 'online')
    expect(tabs.getSnapshot().statuses).toEqual({ [added.id]: 'online' })
    tabs.setClientStatus(added.id, 'online')
    expect(tabs.getSnapshot().statuses).toEqual({ [added.id]: 'online' })
    tabs.setClientStatus('unknown', 'offline')
    expect(tabs.getSnapshot().statuses).toEqual({ [added.id]: 'online' })
    expect(value.getItem(LAN_CONNECTIONS_STORAGE_KEY)).not.toContain('online')
    tabs.setClientStatus(added.id, undefined)
    expect(tabs.getSnapshot().statuses).toEqual({})
    tabs.setClientStatus(added.id, undefined)
    expect(tabs.getSnapshot().statuses).toEqual({})
    tabs.setClientStatus(added.id, 'offline')
    tabs.close(added.id)
    expect(tabs.getSnapshot().statuses).toEqual({})
    expect(tabs.open(added.id)).toBe(true)
    tabs.setClientStatus(added.id, 'loading')
    tabs.remove(added.id)
    expect(tabs.getSnapshot().statuses).toEqual({})
  })
})
