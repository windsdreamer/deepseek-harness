---
description: "Task overview column: track every conversation turn across workspaces and sessions with live status, search, reminders, and persistent history."
kind: "package-reference"
---

# Task overview

English | [中文](README.zh.md)

## Summary

Task overview adds a persistent column between the navigation sidebar and the main area. It lists one row per session, expands its task turns and sub-conversations, and keeps completed and failed records with their completion time. A session row opens its session; a task row opens the session and scrolls to its turn. The header and the Desktop client tab strip show the same three status lights, and the window shows bottom-right notices when tasks complete or fail.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The column shows one row per session, ordered with active sessions first and then by latest activity. Expand a session to see its own task turns and sub-conversations; expand a sub-conversation to see its task turns. Select a session row to switch to that session. Close the column with its header button; use the sidebar-foot toggle to reopen it. The open state and dragged column width survive reloads. When the window is too narrow for the column, it hides without changing the open state and returns when the window widens.

Each task is one conversation turn. A session row shows **Waiting** or **In progress** while any task in its own tasks or sub-conversations is active. Once all are settled, it shows the result of the latest settled task — **Failed** only when that task failed, otherwise **Completed**. Each task keeps its individual status: **In progress**, **Waiting**, **Completed**, or **Failed**. Selecting a task row opens its session and, after that target session is on screen, scrolls its conversation to that turn. When the turn is outside the loaded history window, the plugin loads history through the turn first.

Rows call attention to work that needs attention: **Waiting** (approval, confirmation, or another user answer) uses an amber row highlight and pulse; **Failed** uses a red highlight and pulse; a task that becomes **Completed** flashes green. Each reminder stays until you click that task row or its session row (clicking a session clears reminders for its sub-conversations too), and a completed reminder is canceled automatically when its session starts a new running or waiting task. Cleared waiting and failed reminders are remembered in browser localStorage under `dsh.local-task-overview.ack`, so restarting the app does not re-alert tasks already dismissed.

On Windows, the Desktop shell mirrors unread completed reminders outside the window: a task that becomes completed while the window is unfocused flashes its taskbar button, and the tray icon shows an unread marker while any completed reminder remains. Focusing the window stops the taskbar flash. Acknowledging the completed reminder, or canceling it by starting a new task in that session, clears the tray marker. Failed and waiting reminders keep their existing in-window lights and notifications only.

The panel header has three status lights centered in its title bar: the first is yellow and blinks while any task is running; the second is green and stays steadily lit while a completed reminder is waiting; the third blinks red for a failed task or a task needing user intervention. When the Desktop client tab strip is present, the same lights render to the left of the fixed Current client and Remote service tabs through the `desktop.tabs.leading` slot. When a task transitions to Completed or Failed, a global notification appears at the bottom right; clicking it opens its session and clears that task's reminder.

Use the status buttons to filter sessions and their tasks. The search box matches at both levels with case-insensitive fuzzy matching: session-level matches cover session titles, sub-conversation titles, and workspace names; task-level matches cover task prompts and errors. Matching sessions expand automatically and only matching tasks and sub-conversation branches are shown. The remove button on a session row removes that session's current records and its sub-conversations' records from the overview only; the Session is not deleted, archived, or modified. The remove button on a task row removes that turn's record.

## Understand the implementation

The Host half folds committed Session events (`turn/start`, the first human `user/message`, agent pause/resume, `turn/end`, and `session/title`) into per-turn task records and serves the owner-only `/api/local-task-overview` state and remove routes. Records persist under the profile's `plugin-data/dsh-local-task-overview` directory. Subagent and side-conversation Sessions are included and linked to their parent Session; rewind Sessions remain top-level.

The Client half polls the state route, groups tasks by Session, and maintains the reminder state. Reminders, toasts, and the three lights share one in-memory task snapshot. The open state is stored in `dsh.local-task-overview.open`; cleared waiting and failed reminders use `dsh.local-task-overview.ack`. The Desktop tab strip exposes the root-scoped `desktop.tabs.leading` list slot, which this package uses for its lights. On Windows, the Client also reports the count of unread completed reminders through the optional `window.dshDesktop.taskAttention` bridge; the Desktop main process owns taskbar flashing and the tray unread icon, and this bridge never persists state.

## Further Exploration

- [ui-layout](../ui-layout/README.md) — the `leftbar` column, `shell.overlay`, and layout APIs used by this package.
- [ui-desktop-tabs](../ui-desktop-tabs/README.md) — the Desktop client tab strip and its `desktop.tabs.leading` slot.
- [session-query](../../session-query/session-query/README.md) — the Host Session listing and reading APIs used to seed history.

## Model Experience

None, as the overview only reads Session events and renders them in the browser; it registers no tool, prompt section, or model input.

#### KV Cache effect

No effect. The package never constructs a model request or mutates a prompt.

## Known Limitations and Deferred Work

- Task records are derived from Session logs; removing a record never deletes or archives its Session.
- Scroll-to-turn requires the target Session's Chat view to be on screen; a non-Chat conversation view is not switched automatically.
- The Desktop tab strip lights require the `desktop.tabs.leading` slot declared by the shipped `ui-desktop-tabs` package.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
