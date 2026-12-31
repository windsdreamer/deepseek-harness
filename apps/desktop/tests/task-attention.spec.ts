import { expect, it, vi } from 'vitest'
import { DesktopTaskAttention } from '../src/task-attention.ts'

function setup(platform = 'win32') {
  const window = { isFocused: vi.fn(() => false), isDestroyed: vi.fn(() => false), flashFrame: vi.fn() }
  const tray = { setUnread: vi.fn() }
  const attention = new DesktopTaskAttention(() => window, () => tray, platform)
  return { attention, window, tray }
}

it('flashes a new background completion and stops flashing on focus without clearing the tray', () => {
  const f = setup()
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame.mock.calls).toEqual([[true]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true]])
  f.attention.windowFocus()
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true]])
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
})

it('marks the tray for a foreground completion and flashes only after a later background completion', () => {
  const f = setup()
  f.window.isFocused.mockReturnValue(true)
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).toHaveBeenLastCalledWith(true)
  f.window.isFocused.mockReturnValue(false)
  f.attention.setCompletedUnread(2)
  expect(f.window.flashFrame.mock.calls).toEqual([[true]])
})

it('clears the flash and the tray marker when the unread count reaches zero', () => {
  const f = setup()
  f.attention.setCompletedUnread(2)
  f.attention.setCompletedUnread(0)
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true], [false]])
})

it('ignores invalid counts and still marks the tray for a destroyed window', () => {
  const f = setup()
  for (const count of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) f.attention.setCompletedUnread(count)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).not.toHaveBeenCalled()
  f.window.isDestroyed.mockReturnValue(true)
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).toHaveBeenLastCalledWith(true)
})

it('does not touch the taskbar or tray outside Windows', () => {
  const f = setup('darwin')
  f.attention.setCompletedUnread(1)
  f.attention.windowFocus()
  f.attention.syncTray()
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).not.toHaveBeenCalled()
})
