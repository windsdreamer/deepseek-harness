import { setImmediate } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import HttpServer from '@deepseek-ai/dsh-host-webserver'
import { installDesktopHostLanAccess } from '../src/lan-access.ts'

let active: Context | undefined

afterEach(async () => {
  await active?.fiber.dispose()
  active = undefined
})

async function mounted(): Promise<Context> {
  const ctx = new Context()
  active = ctx
  await ctx.plugin(HttpServer, { host: '127.0.0.1', port: 0 })
  ctx.on('webserver/entry-url', (baseUrl, entries) => {
    entries.push({ label: 'test', url: `${baseUrl}?token=not-a-real-token`, open: true })
  })
  ctx.webServer.register({
    kind: 'exact', path: '/probe', auth: 'anonymous',
    handler: (_request, response) => { response.end('same-host') },
  })
  return ctx
}

async function respondsTo(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok
  } catch (_unreachable) {
    return false
  }
}

describe('desktop Host LAN access', () => {
  it('opens a second listener on the same routes, reports its login URL, and closes only it', async () => {
    const ctx = await mounted()
    const access = installDesktopHostLanAccess(ctx)
    expect(access.status()).toEqual({ listening: false, bindIp: null, port: null, origin: null, loginUrl: null })
    const primary = ctx.webServer.getOrigin()
    const status = await access.enable('127.0.0.1', 0)
    expect(status.listening).toBe(true)
    expect(status.origin).toBe(`http://127.0.0.1:${String(status.port)}`)
    expect(status.loginUrl).toBe(`${status.origin}/?token=not-a-real-token`)
    expect(ctx.webServer.boundHosts).toContain('127.0.0.1')
    expect(await (await fetch(`${status.origin}/probe`)).text()).toBe('same-host')
    expect(await respondsTo(primary + '/probe')).toBe(true)

    const stopped = await access.disable()
    expect(stopped).toEqual({ listening: false, bindIp: null, port: null, origin: null, loginUrl: null })
    expect(await respondsTo(`${status.origin}/probe`)).toBe(false)
    expect(await respondsTo(primary + '/probe')).toBe(true)
  })

  it('is idempotent for the same requested address and closes on Host disposal', async () => {
    const ctx = await mounted()
    const access = installDesktopHostLanAccess(ctx)
    const first = await access.enable('127.0.0.1', 0)
    const second = await access.enable('127.0.0.1', 0)
    expect(second).toEqual(first)
    await setImmediate()
    await ctx.fiber.dispose()
    active = undefined
    expect(await respondsTo(`${first.origin}/probe`)).toBe(false)
  })

  it('rejects a listener on a wildcard before changing the active listener', async () => {
    const ctx = await mounted()
    const access = installDesktopHostLanAccess(ctx)
    const active = await access.enable('127.0.0.1', 0)
    await expect(access.enable('0.0.0.0', 0)).rejects.toThrow(/wildcard/)
    expect(access.status()).toEqual(active)
  })
})
