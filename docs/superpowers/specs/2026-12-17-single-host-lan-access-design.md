# Single-host LAN access design

**Status:** accepted (2026-12-17)

## Problem

Two DSH Host processes sharing one `DSH_HOME` each keep an in-memory copy of
`workspace.json`. The JSON storage backend publishes the whole unit from memory
and assumes one writer per process. An old `dsh_lan` `--profile web` process
therefore overwrote a Workspace membership created by the Desktop Host. A
running Desktop Host still showed the Session, but the next app restart read the
overwritten file and lost the membership. Session files, archives, and history
were intact.

## Chosen approach

The Desktop Host is the only owner of `DSH_HOME`. Local and LAN clients use two
listeners on that one Host. No second DSH Host or `web` profile is started for
remote access.

- `dsh-host-webserver` gains `listenAdditional(host, port)` and `boundHosts`.
  The additional listener shares the route table, fallback, middleware,
  upgrade handlers, and authentication event pipeline with the primary
  listener. Closing its handle closes only that listener and its sockets.
- `dsh-client-connection` accepts an authority that matches any live
  `boundHosts` entry, not just the primary configured host. Its
  `allowsRemoteAuthorities` view follows the same live listener set.
- A Desktop Host module owns one optional LAN listener and reports
  `{ listening, bindIp, port, origin, loginUrl }` through the private
  Main-to-Host IPC channel. Main controls it with status, enable, and disable
  operations. Five-second status reads never leave that channel.
- The token authentication already present in the Desktop Web bundle supplies
  the LAN authority login URL through `webserver/entry-url`; the login URL is
  returned only to Main and never enters renderer status or persisted files.
- The Desktop main process keeps its desired-mode state and firewall helpers.
  It asks the Host to add or remove the listener, and opens the firewall before
  enabling. Turning remote mode off does not stop the Host or a Session. Host
  shutdown closes the listener with the process; a saved enabled choice is
  restored after the next Host ready event.
- `runProfile` acquires a per-home writer lease in `.host-writer.lock`. A
  second running Host for the same home fails fast with the owning PID. A
  lease whose recorded process no longer exists is replaced; malformed lease
  data is reported instead of silently removed.

## Security and lifecycle

- The LAN listener accepts only a concrete local interface address. Wildcards
  and invalid literals fail before touching the active listener. Additional
  listeners currently support plain HTTP only.
- LAN requests pass the existing Host/Origin fence, then the token
  authentication provider. Local-only assumptions that read the primary bind
  address now consider all live listeners. No second authentication path is
  introduced for LAN access.
- An enable that needs a new Windows firewall rule may show the Windows UAC
  prompt while the helper runs hidden. An existing rule is reused. Status and
  automatic restore never prompt.
- Host disposal and listener replacement close all non-primary listener
  sockets, including upgraded connections; the primary Desktop listener stays
  available.

## Rejected alternatives

- Isolating the remote Host in a separate `DSH_HOME` avoids corruption but
  loses shared Sessions, history, and workspace state and duplicates profile
  credentials.
- Per-record merging, CRDTs, or cross-process database transactions retain
  multiple writers and need conflict semantics for archive, move, and delete.
  They are a larger change and do not solve the single-Host lifetime model.

## Verification

- Webserver tests cover shared routes on an additional listener and
  independent closure of primary and additional sockets.
- Connection tests cover accepting an active non-loopback bind while rejecting
  it when no listener claims it.
- Host LAN tests cover status, idempotent enable, login URL collection,
  disable, failure cleanup, and disposal.
- Desktop bridge tests cover desired-mode persistence, Host delegation, secret
  exclusion from status, restore, and Windows-only enable.
- CLI lease tests cover active-owner rejection, stale-owner takeover, release,
  and malformed-lock reporting.
