# Taskbar unread attention for completed tasks

English | [中文](2026-12-31-taskbar-unread-attention-design.zh.md)

**Status:** accepted (2026-12-31)

## Problem

The task overview already shows a completion toast and an in-window completed reminder. When the application is in the background, that reminder does not appear in the Windows taskbar or system tray, so a completed task is easy to miss until the user returns to the window. The task overview's existing unread alerts must remain the only source of truth for whether a completion has been seen.

## Decision

The task-overview renderer sends its completed-unread count to the Desktop main process through a narrow preload bridge. On Windows, main makes the taskbar button flash for a newly completed unread task while the window is unfocused, and switches the tray icon to an unread-marked variant for as long as completed unread alerts exist. Existing acknowledgement rules clear the count and restore the tray icon. No new unread store is introduced.

## Scope

- This change covers Windows x64 only. macOS and Linux keep their existing window-level reminders.
- Only task overview alerts whose kind is `completed` drive the system attention. `waiting` and `failed` alerts keep their existing in-window status lights and toasts.
- The system attention does not add persistence. It follows the existing in-memory `alerts` set and browser acknowledgements; existing task overview completion alerts are not restored after a page reload.
- The task run, task record, overview acknowledgement semantics, notification copy, and automatic focus behaviour do not change.
- The main process does not poll the Host task API and does not infer read state from task records.

## Data flow and ownership

- The task-overview Client derives `completedUnreadCount` from its existing `alerts` map by counting entries whose kind is `completed`.
- After every task-state or acknowledgement change, and once after startup initialisation, the Client sends that count through `window.dshDesktop.taskAttention.setCompletedUnread(count)`.
- The main process owns only transient native-attention state: the last count, whether the window is flashing, and whether the tray icon is marked unread. It validates the sender and ignores invalid counts.
- The Windows taskbar and tray are presented by the existing Desktop shell. The task overview remains the owner of which completed tasks are unread.

## Behaviour

### Renderer

- A new completed alert creates unread state through the same detection path that already produces the completion toast and status-light state.
- Clicking the corresponding task row or session row removes that alert through the existing acknowledgement path. Starting a new running or waiting task in the session also clears its completed alert through the existing rule.
- The renderer sends the count only when it changes. The initial count is sent as zero after startup so a reloaded window clears any attention left from the previous document.
- The bridge call is optional. Browser pages and builds without the preload bridge continue to work without system attention, and a failed call never blocks the task overview.

### Main process

- A new task-attention controller receives a non-negative safe integer count from the primary window. Values outside that range are ignored.
- When the count rises above its previous value, the window is not focused, and Windows gives a taskbar button, main calls `flashFrame(true)`.
- Window focus calls `flashFrame(false)` but leaves the unread count and tray marker unchanged. Returning later to the background does not restart flashing without a new completed unread task.
- A count of zero calls `flashFrame(false)` and restores the normal tray icon. A non-zero count sets the tray icon to the unread-marked variant.
- When the tray is recreated, it is initialised from the current unread count. If the window or tray is unavailable, the reminder is best-effort and does not throw into task processing.
- Existing Desktop update attention and task-authorisation behaviour are not changed.

## Interface and assets

- Add a `taskAttention` bridge to the Desktop product preload API with `setCompletedUnread(count): Promise<void>`.
- Add one validated Desktop IPC channel, `DESKTOP_IPC.taskAttentionCompletedUnread`, using the existing app-frame sender check.
- Add a new unread tray bitmap, `tray-unread-windows.ico`, generated from the same source as the current tray icon by the tray-icon renderer and packaged beside `tray.ico` as `tray-unread.ico`.
- Extend `DesktopTray` with an optional unread icon path and a `setUnread(boolean)` method. It selects the normal or unread image and keeps the current locale-owned tooltip and context menu.

## Failure handling

- A missing bridge, an IPC failure, or a rejected preload call is ignored by the renderer after local unread state is updated.
- `flashFrame` and tray image failures are caught and logged as warnings; they never roll back a task record or an acknowledgement.
- A count update for a destroyed window does not throw. If the window disappears, no new flash is started; the tray marker remains controlled by the last count until a renderer resets it or the app exits.
- Native state is a display concern only: it never authorises a task action, an update action, or a quit.

## Verification

- Extend the task-overview Client tests to assert the completed-unread count sent after completion, acknowledgement, and automatic cancellation, and to assert the no-bridge path stays safe.
- Add task-attention controller tests for: new unread while unfocused starts flashing; focus stops flashing but preserves tray unread; new unread while focused marks the tray without flashing; zero restores both; another blur alone does not re-flash; invalid counts do nothing.
- Extend the tray tests for selecting and clearing the unread icon, and the installer packaging test for the extra tray asset. Run the preload/IPC startup test if the bridge signature changes.
- Run `pnpm run build:check` and the affected package tests. This feature does not change the Host Session format, task records, or the desktop update protocol.

## Alternatives considered

- **Main process polls the Host task API** — main would need a second unread/acknowledgement store and could disagree with the task overview's browser-side alerts. Rejected.
- **Use only an Electron system notification** — it does not flash the taskbar button or mark the tray icon persistently, so it does not meet the requested Windows behaviour. Rejected.
- **Make the tray icon blink continuously** — a persistent unread-marked icon is quieter and clearer; taskbar flashing supplies the transient alert. Rejected.
