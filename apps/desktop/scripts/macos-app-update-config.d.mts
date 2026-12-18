/** Resolved fields required to embed a macOS updater feed. */
export interface MacOSAppUpdateFeed {
  readonly publicUrl: string
  readonly channel?: 'nightly' | 'stable' | 'develop'
}

/** Packaged electron-updater configuration for macOS. */
export interface MacOSAppUpdateConfig {
  readonly provider: 'generic'
  readonly url: string
  readonly channel: 'nightly' | 'stable' | 'develop'
  readonly updaterCacheDirName: string
}

/** Resolve the one generic macOS feed from the final electron-builder configuration. */
export function resolveMacOSAppUpdateFeed(publish: unknown): MacOSAppUpdateFeed

/** Resolve an opt-in local check-only feed for an unsigned macOS build. */
export function resolveLocalMacOSUpdateFeed(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform | string,
  arch: string,
): MacOSAppUpdateFeed | undefined

/** Create the electron-updater configuration embedded before code signing. */
export function createMacOSAppUpdateConfig(
  update: MacOSAppUpdateFeed,
  updaterCacheDirName: string,
): MacOSAppUpdateConfig

/** Write the updater configuration into an assembled App before signing. */
export function writeMacOSAppUpdateConfig(
  resourcesDir: string,
  update: MacOSAppUpdateFeed,
  updaterCacheDirName: string,
): Promise<void>

/** Verify the updater configuration inside an assembled macOS App. */
export function verifyMacOSAppUpdateConfig(
  appPath: string,
  update: MacOSAppUpdateFeed,
  updaterCacheDirName?: string,
): Promise<void>
