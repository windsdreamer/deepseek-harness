import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import HttpServer from '../src/index.ts'

let active: Context | undefined

afterEach(async () => {
  await active?.fiber.dispose()
  active = undefined
})

async function mounted(): Promise<Context> {
  const ctx = new Context()
  active = ctx
  await ctx.plugin(HttpServer, { host: '127.0.0.1', port: 0 })
  ctx.webServer.register({
    kind: 'exact',
    path: '/probe',
    auth: 'anonymous',
    handler: (_request, response) => { response.end('probe-ok') },
  })
  return ctx
}

describe('WebServer additional listener', () => {
  it('serves the same routes on a second listener and closes only that listener', async () => {
    const ctx = await mounted()
    const primary = ctx.webServer.getOrigin()
    const extra = await ctx.webServer.listenAdditional('127.0.0.1', 0)
    try {
      expect(extra.origin).toBe(`http://127.0.0.1:${String(extra.port)}`)
      expect(ctx.webServer.boundHosts).toContain('127.0.0.1')
      expect(await (await fetch(`${extra.origin}/probe`)).text()).toBe('probe-ok')
      expect(await (await fetch(`${primary}/probe`)).text()).toBe('probe-ok')
      await extra.close()
      expect(await (await fetch(`${primary}/probe`)).text()).toBe('probe-ok')
      await expect(fetch(`${extra.origin}/probe`)).rejects.toThrow()
    } finally {
      await extra.close()
    }
  })

  it('rejects invalid, wildcard, and port values before binding', async () => {
    const ctx = await mounted()
    await expect(ctx.webServer.listenAdditional('0.0.0.0', 0)).rejects.toThrow(/wildcard/)
    await expect(ctx.webServer.listenAdditional('not-an-ip', 0)).rejects.toThrow(/concrete IPv4 or IPv6/)
    await expect(ctx.webServer.listenAdditional('127.0.0.1', 70000)).rejects.toThrow(/port/)
  })

  it('keeps additional listeners when the Host service is disposed', async () => {
    const ctx = await mounted()
    const extra = await ctx.webServer.listenAdditional('127.0.0.1', 0)
    await ctx.fiber.dispose()
    active = undefined
    await expect(fetch(`${extra.origin}/probe`)).rejects.toThrow()
  })
})
