// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanConnectionsPanel } from '../src/client/LanConnectionsPanel.tsx'
import { en } from '../src/client/locales.ts'
import type { DesktopTabsState, LanConnectionResult } from '../src/client/lan-connections.ts'

afterEach(cleanup)

function state(partial: Partial<DesktopTabsState> = {}): DesktopTabsState {
  return { connections: [], openIds: [], activeLanId: null, seeds: {}, statuses: {}, ...partial }
}

function mount(current = state()) {
  const addConnection = vi.fn((_name: string, _address: string): LanConnectionResult => ({ ok: true, id: 'new-id' }))
  const renameConnection = vi.fn(() => ({ ok: true as const, id: 'lan-a' }))
  const removeConnection = vi.fn()
  const openConnection = vi.fn()
  const props: Parameters<typeof LanConnectionsPanel>[0] = {
    t: (key: keyof typeof en) => en[key],
    useTabs: (selector: (snapshot: DesktopTabsState) => unknown) => selector(current),
    addConnection,
    renameConnection,
    removeConnection,
    openConnection,
  } as never
  render(<LanConnectionsPanel {...props} />)
  return { addConnection, renameConnection, removeConnection, openConnection }
}

describe('LanConnectionsPanel', () => {
  it('adds and connects a named host from the form', () => {
    const b = mount()
    fireEvent.change(screen.getByLabelText('Tab name'), { target: { value: 'Office PC' } })
    fireEvent.change(screen.getByLabelText('Address or login link'), { target: { value: 'http://10.0.0.20:3080/?token=secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add LAN DSH' }))
    expect(b.addConnection).toHaveBeenCalledWith('Office PC', 'http://10.0.0.20:3080/?token=secret')
    expect(screen.getByLabelText<HTMLInputElement>('Address or login link').value).toBe('')
  })

  it('renames, opens, and removes saved connections', () => {
    const b = mount(state({
      connections: [{ id: 'lan-a', name: 'Office PC', url: 'http://10.0.0.20:3080/' }],
    }))
    const name = screen.getByLabelText('Tab name: Office PC')
    fireEvent.change(name, { target: { value: 'Lab PC' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(b.renameConnection).toHaveBeenCalledWith('lan-a', 'Lab PC')
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(b.openConnection).toHaveBeenCalledWith('lan-a')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(b.removeConnection).toHaveBeenCalledWith('lan-a')
  })

  it('shows the local address validation failure', () => {
    const b = mount()
    b.addConnection.mockReturnValueOnce({ ok: false as const, reason: 'invalid-address' as const })
    fireEvent.change(screen.getByLabelText('Address or login link'), { target: { value: 'ftp://host/' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add LAN DSH' }))
    expect(screen.getByRole('alert').textContent).toContain('Enter a valid http(s) address')
  })
})
