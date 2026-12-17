// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LanServicePanel } from '../src/client/LanServicePanel.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

function status(remoteMode = true) {
  return {
    remoteMode,
    listening: remoteMode,
    bindIp: '10.99.150.125',
    port: 3080,
    firewall: { exists: remoteMode, enabled: remoteMode },
    serviceRunning: true,
  }
}

function mount(bridge: {
  status: ReturnType<typeof vi.fn>
  setRemoteMode: ReturnType<typeof vi.fn>
  copyLoginLink: ReturnType<typeof vi.fn>
}) {
  const props: Parameters<typeof LanServicePanel>[0] =
    { t: (key: keyof typeof en) => en[key], bridge } as never
  return render(<LanServicePanel {...props} />)
}

describe('LanServicePanel', () => {
  it('loads the remote-service status, copies its link, and persists a toggle', async () => {
    let current = status(true)
    const bridge = {
      status: vi.fn(async () => ({ ok: true as const, value: current })),
      setRemoteMode: vi.fn(async (enabled: boolean) => {
        current = status(enabled)
        return { ok: true as const, value: current }
      }),
      copyLoginLink: vi.fn(async () => ({ ok: true as const, value: null })),
    }
    mount(bridge)
    const toggle = await screen.findByRole('switch', { name: 'Allow LAN access' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('10.99.150.125:3080')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy login link' }))
    await waitFor(() => { expect(bridge.copyLoginLink).toHaveBeenCalledOnce() })
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
    fireEvent.click(toggle)
    await waitFor(() => { expect(bridge.setRemoteMode).toHaveBeenCalledWith(false) })
    await waitFor(() => { expect(toggle.getAttribute('aria-checked')).toBe('false') })
  })

  it('shows an actionable failure when the local management service is unavailable', async () => {
    const bridge = {
      status: vi.fn(async () => ({ ok: false as const, error: { code: 'unavailable' as const } })),
      setRemoteMode: vi.fn(),
      copyLoginLink: vi.fn(),
    }
    mount(bridge)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('The desktop remote service is currently unavailable')
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
