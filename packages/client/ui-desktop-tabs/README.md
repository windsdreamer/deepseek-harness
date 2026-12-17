---
description: "Desktop client top-level tabs: local client, remote service, and named LAN DSH clients."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-desktop-tabs

## Summary

Adds the client-level tab strip and the local **Remote service** controls to the DSH Desktop document. The strip occupies the generic `shell.header` seat above the original application frame. Its tabs switch between the original DSH client, the Desktop-owned remote-service controls, and named LAN DSH clients without opening a browser popup.

The **Remote service** panel calls a Desktop preload bridge. The main process owns the desired on/off flag and asks the current Desktop Host to add an additional listener on the LAN IPv4 and port 3080. Local and LAN clients therefore share one Host, one Session store, and one Workspace registry; turning remote mode off closes only the LAN listener. The main process checks the Windows firewall rule and prepares it through a hidden helper only when needed. No standalone management server or scheduled task is required. Web pages, including a DSH instance opened through the LAN, do not see the strip or the bridge.

LAN connections appear after the two fixed tabs. The **+** button opens a local manager for adding addresses or login links, naming or renaming a tab, opening it, and removing it. Each open host has one isolated Electron webview; switching tabs keeps every guest alive and only hides it. The original DSH application remains underneath and its conversation and sidebar state are not replaced.

Connection names, normalized addresses, the open-tab set, and closed saved connections are stored in local browser storage. A login link's token stays in the plugin instance's memory only and is cleared by a client restart. Login cookies live in a persistent guest partition keyed by the host, so a later open can reuse the signed-in session without storing the token.

## Registration

The plugin activates only when the Desktop preload exposes `dshDesktop.lanService`. It registers the `desktopTabs` locale namespace; local `lan-service`, `lan-connections`, and placeholder `lan-client` keys in the root-scoped `main` slot; `DesktopTabs` in the root-scoped `shell.header` slot; and the `desktop-lan-clients` entry in the root-scoped `shell.overlay` list. The node entry is inert.

## Known Limitations and Deferred Work

- The LAN listener lives in the current Desktop Host, runs only while that Host is alive, and is supported on Windows. This version uses the OS-selected LAN IPv4 and port 3080.
- On a machine without an existing allowance, the first enable can show the Windows UAC security prompt while the firewall helper runs hidden. The app never opens a visible PowerShell window; later toggles reuse the prepared firewall rule. The rule may remain after switching remote mode off, while the listener is stopped.
- Remote mode is asynchronous: the switch stores the desired state and the panel polls the observed listener and effective firewall state. Turning remote mode off closes only the LAN listener and does not stop the Desktop Host or its Session runtime.
- LAN hosts must be added manually; there is no subnet scan or automatic discovery. At most 64 saved connections are supported, and names are unique within the desktop window regardless of letter case.
- The **Copy login link** action mentions only its copied result to the page; the token is written to the clipboard by the main process and is not part of status or saved state.
- A LAN client is an isolated guest under the existing sidebar-browser guest policy. Downloads and unapproved page permissions remain blocked; session cookies are persistent, while a token-only login link must be entered again after the client exits if the saved session expires.
- Closing a LAN tab keeps its saved name and address and destroys that guest view. The **+** manager can reopen it. Removing a connection also deletes its saved name and login seed; it does not delete the remote DSH's own sessions.

## Model Experience

None. This package only renders client chrome.
