import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const { verifyDesktopRuntime } = vi.hoisted(() => ({
  verifyDesktopRuntime: vi.fn<(root: string, expected: string) => Promise<void>>(async () => undefined),
}))
// The hook imports the built tree, which a clean checkout has not produced; this is the path it resolves.
vi.mock('/apps/desktop/lib/types/runtime-tree.js', () => ({ verifyDesktopRuntime }))
vi.mock('../scripts/windows-asar-unpack.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('../scripts/windows-asar-unpack.mjs')>(),
  verifyWindowsAsarUnpack: async () => undefined,
}))

const ENVIRONMENT = {
  DSH_DESKTOP_APP_ID: 'com.example.installer',
  DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
  DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: ['https://login.example.com'] }),
  DSH_DESKTOP_TARGET_PLATFORM: 'win32',
  DSH_DESKTOP_TARGET_ARCH: 'x64',
  DSH_DESKTOP_UNSIGNED: '1',
  DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com',
  DOWNLOAD_TEST_RELEASE_ID: '0123456789abcdef0123456789abcdef',
}

const CONTEXT = { appOutDir: 'out', packager: { getResourcesDir: () => 'out/resources' } }

/**
 * Run the packaging hook that verifies the bundled runtime.
 * @returns The version that hook required the runtime to declare.
 */
async function requiredRuntimeVersion(): Promise<unknown> {
  verifyDesktopRuntime.mockClear()
  const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')
  const config = createElectronBuilderConfig(ENVIRONMENT, 'win32', 'x64')
  await config.afterPack(CONTEXT as never)
  return verifyDesktopRuntime.mock.calls[0]?.[1]
}

describe('packaged runtime verification', () => {
  it('requires the product version when the target tree supplies the runtime', async () => {
    const productVersion = (JSON.parse(
      await import('node:fs/promises').then(async fs => fs.readFile(new URL('../package.json', import.meta.url), 'utf8')),
    ) as { version: string }).version
    expect(await requiredRuntimeVersion()).toBe(productVersion)
  })

  it('does not let a build version change what the bundled runtime must declare', async () => {
    const productVersion = (JSON.parse(
      await import('node:fs/promises').then(async fs => fs.readFile(new URL('../package.json', import.meta.url), 'utf8')),
    ) as { version: string }).version
    const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')
    verifyDesktopRuntime.mockClear()
    const config = createElectronBuilderConfig(
      { ...ENVIRONMENT, DSH_DESKTOP_BUILD_VERSION: `${productVersion}.20260921.1` }, 'win32', 'x64')
    expect(config.extraMetadata).toMatchObject({ version: `${productVersion}.20260921.1` })
    await config.afterPack(CONTEXT as never)
    expect(verifyDesktopRuntime.mock.calls[0]?.[1]).toBe(productVersion)
  })

  it('embeds an opt-in check-only macOS feed without publish metadata or mandatory policy', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-check-only-package-'))
    try {
      const appOutDir = join(root, 'app')
      const resourcesDir = join(appOutDir, 'DeepSeek Harness.app', 'Contents', 'Resources')
      await mkdir(resourcesDir, { recursive: true })
      const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')
      const config = createElectronBuilderConfig({
        DSH_DESKTOP_APP_ID: 'com.deepseek.harness',
        DSH_DESKTOP_UNSIGNED: '1',
        DSH_DESKTOP_TARGET_PLATFORM: 'darwin',
        DSH_DESKTOP_TARGET_ARCH: 'arm64',
        DSH_DESKTOP_LOCAL_UPDATE_FEED: 'official',
      }, 'darwin', 'arm64')
      expect(config.publish).toBeNull()
      expect(config.extraMetadata).toMatchObject({ dshDesktopUpdateMode: 'check-only', dshDesktopUpdateChannel: 'stable' })
      expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
      expect(config.mac).toMatchObject({ target: ['dmg'] })
      expect(config.dmg).toMatchObject({ writeUpdateInfo: false })
      await config.afterPack({
        appOutDir,
        packager: {
          getResourcesDir: () => resourcesDir,
          appInfo: { productFilename: 'DeepSeek Harness', updaterCacheDirName: 'fixture-updater' },
          config: { publish: null },
        },
      } as never)
      const embedded = await readFile(join(resourcesDir, 'app-update.yml'), 'utf8')
      expect(embedded).toContain('provider: generic')
      expect(embedded).toContain('url: https://download.deepseek.com/dsh-desk/feeds/mac-arm64/')
      expect(embedded).toContain('channel: stable')
      expect(embedded).toContain('updaterCacheDirName: fixture-updater')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('embeds the official check-only Windows feed in unsigned resources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-check-only-windows-package-'))
    try {
      const appOutDir = join(root, 'app')
      const resourcesDir = join(appOutDir, 'resources')
      await mkdir(resourcesDir, { recursive: true })
      const { createElectronBuilderConfig } = await import('../scripts/electron-builder-config.mjs')
      const config = createElectronBuilderConfig({ ...ENVIRONMENT, DSH_DESKTOP_LOCAL_UPDATE_FEED: 'official' }, 'win32', 'x64')
      expect(config.publish).toBeNull()
      expect(config.extraMetadata).toMatchObject({ dshDesktopUpdateMode: 'check-only', dshDesktopUpdateChannel: 'stable' })
      await config.afterPack({
        appOutDir,
        packager: {
          getResourcesDir: () => resourcesDir,
          appInfo: { productFilename: 'DeepSeek Harness', updaterCacheDirName: 'fixture-updater' },
          config: { publish: null },
        },
      } as never)
      const embedded = await readFile(join(resourcesDir, 'app-update.yml'), 'utf8')
      expect(embedded).toContain('provider: generic')
      expect(embedded).toContain('url: https://download.deepseek.com/dsh-desk/feeds/win-x64/')
      expect(embedded).toContain('channel: stable')
      expect(embedded).toContain('updaterCacheDirName: fixture-updater')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
