# Single-host LAN access implementation plan

English | [中文](2026-12-17-single-host-lan-access.zh.md)

> **For agentic workers:** execute inline; each task ends with its focused test or gate.

**Goal:** Desktop local and LAN clients use listeners of one DSH Host, with one writer lease per home.

**Architecture:** `WebServer` owns optional plain-HTTP listeners sharing its routes and authorization. The Desktop Host owns one such listener and exposes status/enable/disable over the private Main IPC channel. Main keeps firewall and desired-mode orchestration. `runProfile` holds a per-home writer lease.

**Tech Stack:** TypeScript, Cordis, Node HTTP, Vitest, Electron IPC.

## Tasks

- [x] Add `listenAdditional(host, port)` and `boundHosts` to `packages/host/webserver/src/index.ts`; refactor primary request/upgrade handlers into shared methods; cover shared routes, filtering, close isolation, and invalid addresses in `tests/additional-listener.host.spec.ts`.
- [x] Make Connection trust every live WebServer bind and follow live listener state in `allowsRemoteAuthorities`; cover the non-loopback authority case in `packages/client/connection/tests/node-half.host.spec.ts`.
- [x] Add `apps/desktop-host/src/lan-access.ts`; expose a single optional listener, token login URL through `webserver/entry-url`, idempotent enable, disable, failure cleanup, and disposal.
- [x] Add Main-to-Host LAN control IPC in `apps/desktop-host/src/index.ts`, `apps/desktop-host/src/types.ts`, and `apps/desktop/src/host-process.ts`; cover it in `apps/desktop/tests/host-process.spec.ts`.
- [x] Replace the child-process orchestration in `apps/desktop/src/lan-service-bridge.ts` with Host control, firewall coordination, persisted desire, and async login-link lookup; wire attach/restore/detach in `apps/desktop/src/main.ts`; cover bridge delegation in `apps/desktop/tests/lan-service-bridge.spec.ts`.
- [x] Add `apps/cli/src/home-write-lease.ts` before `composeProfile` in `profile-boot.ts`; release during shutdown; cover active-owner refusal, stale takeover, release, and malformed content.
- [x] Document the new listener and trust behavior, update UI copy, regenerate the Cordis API catalog, and run build/lint/verification gates.

## Acceptance

- One process serves the primary and LAN listener; no second DSH child is started.
- Closing remote mode closes only the LAN listener; the primary desktop Host and current Sessions remain alive.
- LAN login links come from the Host token provider and never appear in status or persisted mode files.
- A second running Host against the same home fails with the recorded owner PID.
