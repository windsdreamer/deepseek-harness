/**
 * Desktop Host-owned LAN listener. It shares this Host's route table,
 * authentication, Sessions, and Workspace writes rather than starting a second
 * DSH process against the same home directory.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { DesktopHostLanAccessSnapshot } from './types.ts'
import type { WebEntryUrl, WebListenerHandle } from '@deepseek-ai/dsh-host-webserver'

/** Owner-only control surface for the one optional LAN listener of this Host. */
export interface DesktopHostLanAccess {
  /** Current listener state without exposing its login credential in logs or status projections. */
  status(): DesktopHostLanAccessSnapshot
  /**
   * Open the LAN listener or move it to a new address. Idempotent for the same address.
   * @param bindIp - concrete local IPv4 or IPv6 literal to bind.
   * @param port - TCP port, or zero for one assigned by the OS.
   * @returns the listener state after the socket is bound.
   */
  enable(bindIp: string, port: number): Promise<DesktopHostLanAccessSnapshot>
  /** Close the LAN listener while leaving the primary Desktop listener running. */
  disable(): Promise<DesktopHostLanAccessSnapshot>
}

interface ActiveLanListener {
  readonly handle: WebListenerHandle
  readonly loginUrl: string | null
}

function loginUrlFor(ctx: Context, baseUrl: string): string | null {
  const entries: WebEntryUrl[] = []
  ctx.emit(ctx.webServer, 'webserver/entry-url', baseUrl, entries)
  const root = new URL(baseUrl)
  const entry = entries.find((candidate) => {
    try {
      const url = new URL(candidate.url)
      return url.origin === root.origin && url.pathname === root.pathname
        && url.searchParams.getAll('token').length === 1 && Boolean(url.searchParams.get('token'))
    } catch (_invalidEntryUrl) {
      return false
    }
  })
  return entry?.url ?? null
}

/**
 * Install LAN access control over this Host's WebServer. The primary listener
 * is never replaced; closing LAN access closes only the additional listener.
 * @param ctx - Desktop Host context with the WebServer and token authentication active.
 * @returns owner-only controls consumed by the Electron Main process over its private IPC.
 */
export function installDesktopHostLanAccess(ctx: Context): DesktopHostLanAccess {
  let active: ActiveLanListener | undefined
  let tail: Promise<unknown> = Promise.resolve()
  const serialized = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = tail.then(operation, operation)
    tail = next.then(() => undefined, () => undefined)
    return next
  }
  const snapshot = (): DesktopHostLanAccessSnapshot => active === undefined
    ? { listening: false, bindIp: null, port: null, origin: null, loginUrl: null }
    : {
      listening: true,
      bindIp: active.handle.host,
      port: active.handle.port,
      origin: active.handle.origin,
      loginUrl: active.loginUrl,
    }
  const closeActive = async (): Promise<void> => {
    const listener = active
    active = undefined
    if (listener !== undefined) await listener.handle.close()
  }
  ctx.effect(() => async () => {
    await serialized(async () => { await closeActive() })
  }, 'desktop-host: LAN listener')
  return {
    status: snapshot,
    enable: (bindIp, port) => serialized(async () => {
      if (active !== undefined && active.handle.host === bindIp
        && (port === 0 || active.handle.port === port)) return snapshot()
      const handle = await ctx.webServer.listenAdditional(bindIp, port)
      let loginUrl: string | null
      try {
        loginUrl = loginUrlFor(ctx, `${handle.origin}/`)
      } catch (error) {
        await handle.close()
        throw error
      }
      const previous = active
      active = { handle, loginUrl }
      if (previous !== undefined) await previous.handle.close()
      return snapshot()
    }),
    disable: () => serialized(async () => {
      await closeActive()
      return snapshot()
    }),
  }
}
