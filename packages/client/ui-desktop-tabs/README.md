---
description: "Desktop client top-level tabs: local client, remote service, and named LAN DSH clients."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-desktop-tabs

English | [中文](README.zh.md)

## Summary

Adds a client-level tab strip to DSH Desktop for switching between the client, the local Remote service controls, and named LAN DSH clients. Remote mode shares the current Host with LAN clients and keeps each guest session isolated. Use it to manage LAN access and client tabs without opening browser popups.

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

The tab strip adds client-level tabs to the DSH Desktop document. On Windows and Linux, the strip occupies the reserved window caption row, centered in the window between the Application/Edit menus and the window controls, so the original application frame starts directly below the caption; on macOS, it stays in the 36px `shell.header` row, centered on the window clear of the traffic lights. Tabs shrink to a minimum width with ellipsis and then scroll horizontally when the centered span is too narrow; fullscreen keeps the strip visible and recentered. Its tabs switch between the original DSH client, the Desktop-owned remote-service controls, and named LAN DSH clients without opening a browser popup.

The **Remote service** panel calls a Desktop preload bridge. The main process owns the desired on/off flag and asks the current Desktop Host to add an additional listener on the LAN IPv4 and port 3080. Local and LAN clients therefore share one Host, one Session store, and one Workspace registry; turning remote mode off closes only the LAN listener. On Windows, the main process checks the Windows firewall rule and prepares it through a hidden helper only when needed; on macOS, it creates no firewall rule and reads the system Application Firewall global state read-only. Unsupported platforms refuse remote mode with a localized error. No standalone management server or scheduled task is required. Web pages, including a DSH instance opened through the LAN, do not see the strip or the bridge.

Every tab shows its state with a colored dot left of the label: green online, yellow blinking while connecting or applying changes, and red offline. The **Current client** tab follows the browser connection state, the **Remote service** tab follows the LAN listener and firewall state, and each open LAN tab turns its label red while offline. LAN connections appear after the two fixed tabs. The **+** button opens a local manager for adding addresses or login links, naming or renaming a tab, opening it, and removing it. Each open host has one isolated Electron webview; switching tabs keeps every guest alive and only hides it. The original DSH application remains underneath and its conversation and sidebar state are not replaced.

Connection names, normalized addresses, the open-tab set, and closed saved connections are stored in local browser storage. A login link's token stays in the plugin instance's memory only and is cleared by a client restart. Login cookies live in a persistent guest partition keyed by the host, so a later open can reuse the signed-in session without storing the token.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

The plugin activates only when the Desktop preload exposes `dshDesktop.lanService`. It registers the `desktopTabs` locale namespace; local `lan-service`, `lan-connections`, and placeholder `lan-client` keys in the root-scoped `main` slot; `DesktopTabs` in the root-scoped `shell.header` slot; and the `desktop-lan-clients` entry in the root-scoped `shell.overlay` list. The `shell.header` registration also declares the root-scoped `desktop.tabs.leading` list slot, whose entries render to the left of the tab strip before the fixed Current client and Remote service tabs. The node entry is inert.

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-layout](../ui-layout/README.md) — provides the `shell.header` and `shell.overlay` slots used by this package.
- [ui-sidebar-browser](../ui-sidebar-browser/README.md) — owns the persistent guest policy used for LAN DSH clients.
- [connection](../connection/README.md) — provides the browser-side primitives used by connected clients.
- [webserver](../../host/webserver/README.md) — provides the Host's additional LAN listener.
- [Desktop packaging](../../../apps/desktop/README.md) — describes building and running the Desktop shell.

-----

<a id="model-experience"></a>
## Model Experience

None, as this package only renders client chrome and registers no model context, tools, or Session events.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The LAN listener lives in the current Desktop Host, runs only while that Host is alive, and is supported on Windows and macOS; other platforms refuse remote mode. This version uses the OS-selected LAN IPv4 and port 3080.
- The Windows and Linux centered strip width is bounded by the caption menus and window controls; at the 520px minimum window width it scrolls horizontally.
- On Windows, the main process checks the Windows firewall rule and prepares it through a hidden helper only when needed; without an existing allowance, the first enable can show the Windows UAC security prompt. The app never opens a visible PowerShell window; later toggles reuse the prepared firewall rule. The rule may remain after switching remote mode off, while the listener is stopped.
- On macOS, the main process creates no firewall rule and reads the system Application Firewall global state read-only with `/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate`. The first enable can show the macOS prompt to allow incoming connections; if declined, allow the app in System Settings > Network > Firewall.
- macOS 15 and later Local Network privacy does not gate inbound LAN listeners. Outbound connections from LAN DSH client tabs to devices on the local network use the `NSLocalNetworkUsageDescription` purpose string.
- Remote mode is asynchronous: the switch stores the desired state, and the panel polls the observed listener and effective firewall state. The panel keeps the last observed status across tab switches and refreshes it when it reopens. Turning remote mode off closes only the LAN listener and does not stop the Desktop Host or its Session runtime.
- LAN hosts must be added manually; there is no subnet scan or automatic discovery. At most 64 saved connections are supported, and names are unique within the desktop window regardless of letter case.
- A LAN tab's status comes from guest load events plus a HEAD reachability probe every five seconds; two consecutive failures mark it offline, and a successful probe marks it online again. The probe reports transport reachability, not the embedded DSH application's WebSocket state.
- The **Copy login link** action mentions only its copied result to the page; the token is written to the clipboard by the main process and is not part of status or saved state.
- A LAN client is an isolated guest under the existing sidebar-browser guest policy. Downloads and unapproved page permissions remain blocked; session cookies are persistent, while a token-only login link must be entered again after the client exits if the saved session expires.
- Closing a LAN tab keeps its saved name and address and destroys that guest view. The **+** manager can reopen it. Removing a connection also deletes its saved name and login seed; it does not delete the remote DSH's own sessions.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
