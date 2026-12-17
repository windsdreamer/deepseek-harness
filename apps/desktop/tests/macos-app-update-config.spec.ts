import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMacOSAppUpdateConfig,
  resolveLocalUpdateFeed,
  resolveLocalMacOSUpdateFeed,
  resolveMacOSAppUpdateFeed,
  verifyMacOSAppUpdateConfig,
  writeMacOSAppUpdateConfig,
} from '../scripts/macos-app-update-config.mjs'

const roots: string[] = []
const update = { publicUrl: 'https://desktop-updates.example.com/dsh-desk/feeds/mac-arm64/' }

async function fixture(): Promise<{ appPath: string; resourcesDir: string }> {
  const root = await mkdtemp(join(tmpdir(), 'desktop-macos-update-config-'))
  roots.push(root)
  const appPath = join(root, 'DeepSeek Harness.app')
  const resourcesDir = join(appPath, 'Contents', 'Resources')
  await mkdir(resourcesDir, { recursive: true })
  return { appPath, resourcesDir }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

describe('macOS packaged updater configuration', () => {
  it('resolves an opt-in local check-only feed for macOS', () => {
    expect(resolveLocalMacOSUpdateFeed({}, 'darwin', 'arm64')).toBeUndefined()
    expect(resolveLocalMacOSUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'official' }, 'darwin', 'arm64'))
      .toEqual({ publicUrl: 'https://download.deepseek.com/dsh-desk/feeds/mac-arm64/', channel: 'stable' })
    expect(resolveLocalMacOSUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'https://updates.example.com/feeds/mac-arm64/' }, 'darwin', 'arm64'))
      .toEqual({ publicUrl: 'https://updates.example.com/feeds/mac-arm64/', channel: 'stable' })
    expect(resolveLocalMacOSUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'http://127.0.0.1:4321/feeds/mac-arm64/' }, 'darwin', 'arm64'))
      .toEqual({ publicUrl: 'http://127.0.0.1:4321/feeds/mac-arm64/', channel: 'stable' })
    for (const value of ['not-a-url', 'ftp://example.com/feeds/mac-arm64/', 'http://example.com/feeds/mac-arm64/',
      'https://example.com/feeds/mac-arm64', 'https://user:pass@example.com/feeds/',
      'https://example.com/feeds/?channel=stable', 'https://example.com/feeds/#fragment']) {
      expect(() => resolveLocalMacOSUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: value }, 'darwin', 'arm64'))
        .toThrow(/local update feed/u)
    }
    expect(() => resolveLocalMacOSUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'official' }, 'linux', 'x64'))
      .toThrow(/requires macOS or Windows/u)
  })

  it('resolves the official check-only feed for local unsigned Windows packages', () => {
    expect(resolveLocalUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'official' }, 'win32', 'x64'))
      .toEqual({ publicUrl: 'https://download.deepseek.com/dsh-desk/feeds/win-x64/', channel: 'stable' })
    expect(resolveLocalUpdateFeed({ DSH_DESKTOP_LOCAL_UPDATE_FEED: 'https://updates.example.com/feeds/win-x64/' }, 'win32', 'x64'))
      .toEqual({ publicUrl: 'https://updates.example.com/feeds/win-x64/', channel: 'stable' })
  })

  it('uses the final generic Nightly provider configured for the build', () => {
    expect(resolveMacOSAppUpdateFeed([{ provider: 'generic', url: update.publicUrl, channel: 'nightly' }]))
      .toEqual({ ...update, channel: 'nightly' })
    for (const publish of [undefined, [], [{ provider: 'github', channel: 'nightly', url: update.publicUrl }],
      [{ provider: 'generic', channel: 'invalid', url: update.publicUrl }]]) {
      expect(() => resolveMacOSAppUpdateFeed(publish)).toThrow(/macOS update config/u)
    }
  })

  it('writes and verifies the fixed release feed before signing', async () => {
    const paths = await fixture()
    expect(createMacOSAppUpdateConfig(update, 'deepseek-harness-updater')).toEqual({
      provider: 'generic',
      url: update.publicUrl,
      channel: 'stable',
      updaterCacheDirName: 'deepseek-harness-updater',
    })
    await writeMacOSAppUpdateConfig(paths.resourcesDir, update, 'deepseek-harness-updater')
    await expect(verifyMacOSAppUpdateConfig(paths.appPath, update, 'deepseek-harness-updater')).resolves.toBeUndefined()
  })

  it.each([
    ['missing', undefined],
    ['wrong feed', 'provider: generic\nurl: https://wrong.example.com/\nchannel: stable\nupdaterCacheDirName: fixture\n'],
    ['missing cache directory', `provider: generic\nurl: ${update.publicUrl}\nchannel: stable\n`],
  ] as const)('rejects %s updater configuration', async (_label, contents) => {
    const paths = await fixture()
    if (contents !== undefined) await writeFile(join(paths.resourcesDir, 'app-update.yml'), contents)
    await expect(verifyMacOSAppUpdateConfig(paths.appPath, update)).rejects.toThrow(/macOS update config/u)
  })

  it('rejects another updater cache directory when the signed value is known', async () => {
    const paths = await fixture()
    await writeMacOSAppUpdateConfig(paths.resourcesDir, update, 'wrong-updater')
    await expect(verifyMacOSAppUpdateConfig(paths.appPath, update, 'deepseek-harness-updater'))
      .rejects.toThrow(/expected deepseek-harness-updater/u)
  })
})


it.each(['nightly', 'develop'] as const)('seals %s into the macOS updater file and rejects a different expected channel', async (channel) => {
  const paths = await fixture()
  const nightly = resolveMacOSAppUpdateFeed([{ provider: 'generic', url: update.publicUrl, channel }])
  await writeMacOSAppUpdateConfig(paths.resourcesDir, nightly, 'fixture-updater')
  await expect(verifyMacOSAppUpdateConfig(paths.appPath, nightly)).resolves.toBeUndefined()
  await expect(verifyMacOSAppUpdateConfig(paths.appPath, update)).rejects.toThrow(/does not match/u)
})
