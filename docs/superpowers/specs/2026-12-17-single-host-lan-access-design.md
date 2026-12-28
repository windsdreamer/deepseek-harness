# Single-host LAN access design

English | [中文](2026-12-17-single-host-lan-access-design.zh.md)

**Status:** accepted (2026-12-17)

## Problem

Two DSH Host processes sharing one `DSH_HOME` each keep an in-memory copy of `workspace.json`. The JSON storage backend publishes the whole unit from memory and assumes one writer per process. An old `dsh_lan` `--profile web` process therefore overwrote a Workspace membership created by the Desktop Host. A running Desktop Host still showed the Session, but the next app restart read the overwritten file and lost the membership. Session files, archives, and history were intact.

## Chosen approach

The Desktop Host is the only owner of `DSH_HOME`. Local and LAN clients use two listeners on that one Host. No second DSH Host or `web` profile is started for remote access.

- `dsh-host-webserver` gains `listenAdditional(host, port)` and `boundHosts`. The additional listener shares the route table, fallback, middleware, upgrade handlers, and authentication event pipeline with the primary listener. Closing its handle closes only that listener and its sockets.
- `dsh-client-connection` accepts an authority that matches any live `boundHosts` entry, not just the primary configured host. Its `allowsRemoteAuthorities` view follows the same live listener set.
- A Desktop Host module owns one optional LAN listener and reports `{ listening, bindIp, port, origin, loginUrl }` through the private Main-to-Host IPC channel. Main controls it with status, enable, and disable operations. Five-second status reads never leave that channel.
- The token authentication already present in the Desktop Web bundle supplies the LAN authority login URL through `webserver/entry-url`; the login URL is returned only to Main and never enters renderer status or persisted files.
- The Desktop main process keeps its desired-mode state and asks the Host to add or remove the listener. On Windows it checks and prepares the managed inbound firewall rule through a hidden helper before enabling; on macOS it creates no firewall rule and reads the system Application Firewall global state read-only with `/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate`. Unsupported platforms refuse remote mode. Turning remote mode off does not stop the Host or a Session. Host shutdown closes the listener with the process; a saved enabled choice is restored after the next Host ready event.
- `runProfile` acquires a per-home writer lease in `.host-writer.lock`. A second running Host for the same home fails fast with the owning PID. A lease whose recorded process no longer exists is replaced; malformed lease data is reported instead of silently removed.

## Security and lifecycle

- The LAN listener accepts only a concrete local interface address. Wildcards and invalid literals fail before touching the active listener. Additional listeners currently support plain HTTP only.
- LAN requests pass the existing Host/Origin fence, then the token authentication provider. Local-only assumptions that read the primary bind address consider all live listeners. No second authentication path is introduced for LAN access.
- On Windows, an enable that needs a new firewall rule may show the UAC prompt while the helper runs hidden; an existing rule is reused. On macOS, the first enable can show the system prompt to allow incoming connections, and per-app access stays in System Settings > Network > Firewall. Status checks and automatic restore never prompt for elevation.
- Host disposal and listener replacement close all non-primary listener sockets, including upgraded connections; the primary Desktop listener stays available.

## Rejected alternatives

- Isolating the remote Host in a separate `DSH_HOME` avoids corruption but loses shared Sessions, history, and workspace state and duplicates profile credentials.
- Per-record merging, CRDTs, or cross-process database transactions retain multiple writers and need conflict semantics for archive, move, and delete. They are a larger change and do not solve the single-Host lifetime model.

## Verification

- Webserver tests cover shared routes on an additional listener and independent closure of primary and additional sockets.
- Connection tests cover accepting an active non-loopback bind while rejecting it when no listener claims it.
- Host LAN tests cover status, idempotent enable, login URL collection, disable, failure cleanup, and disposal.
- Desktop bridge tests cover desired-mode persistence, Host delegation, secret exclusion from status, restore, Windows managed firewall handling, macOS read-only system firewall reads, and refusal on unsupported platforms.
- CLI lease tests cover active-owner rejection, stale-owner takeover, release, and malformed-lock reporting.
