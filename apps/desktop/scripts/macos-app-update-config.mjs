/** Write and verify the updater configuration sealed into a macOS application. */

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dump, load } from 'js-yaml'

const CONFIG_FILENAME = 'app-update.yml'
import {
  resolveDesktopAutoUpdateConfig,
  resolveDesktopUpdateChannel,
} from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'

function object(value, label) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`desktop macOS update config: ${label} must be an object`)
  }
  return value
}

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`desktop macOS update config: ${label} must be a non-empty string`)
  }
  return value
}

/**
 * Resolve the one generic macOS feed from the final electron-builder configuration.
 * @param {unknown} publish - Final electron-builder publish setting.
 * @returns {{ publicUrl: string, channel?: 'nightly' | 'stable' | 'develop' }} Resolved feed used by the packaged App.
 */
export function resolveMacOSAppUpdateFeed(publish) {
  if (!Array.isArray(publish) || publish.length !== 1) {
    throw new Error('desktop macOS update config: publish must contain exactly one provider')
  }
  const provider = object(publish[0], 'publish provider')
  if (provider.provider !== 'generic' || !['nightly', 'stable', 'develop'].includes(provider.channel)) {
    throw new Error('desktop macOS update config: publish provider must be generic with stable, develop or nightly channel')
  }
  return { publicUrl: nonEmptyString(provider.url, 'publish provider URL'), channel: resolveDesktopUpdateChannel({ DSH_DESKTOP_UPDATE_CHANNEL: provider.channel }) }
}

/**
 * Resolve an opt-in local check-only feed for an unsigned macOS or Windows build.
 * `official` selects the production stable feed for the target; otherwise the
 * value is a feed directory URL.
 * @param {NodeJS.ProcessEnv} env - Local unsigned packaging environment.
 * @param {NodeJS.Platform | string} platform - Target platform.
 * @param {string} arch - Target architecture.
 * @returns {{ publicUrl: string, channel: 'stable' } | undefined} Resolved local feed, or undefined when unset.
 */
export function resolveLocalUpdateFeed(env, platform, arch) {
  const raw = env.DSH_DESKTOP_LOCAL_UPDATE_FEED?.trim()
  if (raw === undefined || raw === '') return undefined
  if (platform !== 'darwin' && platform !== 'win32') {
    throw new Error('desktop local update feed: DSH_DESKTOP_LOCAL_UPDATE_FEED requires macOS or Windows')
  }
  if (raw === 'official') {
    const official = resolveDesktopAutoUpdateConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DSH_DESKTOP_UPDATE_CHANNEL: 'stable',
    }, platform, arch)
    return { publicUrl: official.publicUrl, channel: 'stable' }
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('desktop local update feed: DSH_DESKTOP_LOCAL_UPDATE_FEED must be "official" or an absolute feed URL')
  }
  const loopback = url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
  if ((url.protocol !== 'https:' && !loopback)
    || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== ''
    || !url.pathname.endsWith('/')) {
    throw new Error('desktop local update feed: DSH_DESKTOP_LOCAL_UPDATE_FEED must be an HTTPS feed URL (or loopback HTTP) without credentials, query, or fragment and ending in /')
  }
  return { publicUrl: url.href, channel: 'stable' }
}

/** Existing macOS callers retain this descriptive alias. */
export const resolveLocalMacOSUpdateFeed = resolveLocalUpdateFeed

/**
 * Create the electron-updater configuration embedded before code signing.
 * @param {{ publicUrl: string, channel?: 'nightly' | 'stable' | 'develop' }} update - Resolved update feed.
 * @param {string} updaterCacheDirName - electron-builder application cache directory.
 * @returns {{ provider: 'generic', url: string, channel: 'nightly' | 'stable' | 'develop', updaterCacheDirName: string }} Packaged updater fields.
 */
export function createAppUpdateConfig(update, updaterCacheDirName) {
  return {
    provider: 'generic',
    url: nonEmptyString(update.publicUrl, 'public URL'),
    channel: resolveDesktopUpdateChannel({ DSH_DESKTOP_UPDATE_CHANNEL: update.channel }),
    updaterCacheDirName: nonEmptyString(updaterCacheDirName, 'updater cache directory'),
  }
}

/** Existing macOS callers retain this alias. */
export const createMacOSAppUpdateConfig = createAppUpdateConfig

/**
 * Write the updater configuration into an assembled App before signing.
 * @param {string} resourcesDir - App Contents/Resources directory.
 * @param {{ publicUrl: string, channel?: 'nightly' | 'stable' | 'develop' }} update - Resolved update feed.
 * @param {string} updaterCacheDirName - electron-builder application cache directory.
 * @returns {Promise<void>} Resolves after the configuration is durable.
 */
export async function writeAppUpdateConfig(resourcesDir, update, updaterCacheDirName) {
  const config = createAppUpdateConfig(update, updaterCacheDirName)
  await writeFile(join(resourcesDir, CONFIG_FILENAME), dump(config, { lineWidth: -1, noRefs: true }))
}

/** Existing macOS callers retain this alias. */
export const writeMacOSAppUpdateConfig = writeAppUpdateConfig

/**
 * Verify the updater configuration inside the resources directory of an assembled app.
 * @param {string} resourcesDir - App resources directory that contains `app-update.yml`.
 * @param {{ publicUrl: string, channel?: 'nightly' | 'stable' | 'develop' }} update - Expected update feed.
 * @param {string | undefined} updaterCacheDirName - Exact cache directory when known.
 * @returns {Promise<void>} Resolves when the packaged configuration matches the release destination.
 */
export async function verifyAppUpdateConfig(resourcesDir, update, updaterCacheDirName = undefined) {
  const path = join(resourcesDir, CONFIG_FILENAME)
  let parsed
  try {
    parsed = load(await readFile(path, 'utf8'))
  }
  catch (error) {
    throw new Error(`desktop macOS update config: cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const config = object(parsed, CONFIG_FILENAME)
  if (config.provider !== 'generic' || config.url !== update.publicUrl || config.channel !== resolveDesktopUpdateChannel({ DSH_DESKTOP_UPDATE_CHANNEL: update.channel })) {
    throw new Error(`desktop macOS update config: ${path} does not match ${update.publicUrl}`)
  }
  const actualCacheDirName = nonEmptyString(config.updaterCacheDirName, `${CONFIG_FILENAME}.updaterCacheDirName`)
  if (updaterCacheDirName !== undefined && actualCacheDirName !== updaterCacheDirName) {
    throw new Error(`desktop macOS update config: ${path} has updater cache directory ${actualCacheDirName}; expected ${updaterCacheDirName}`)
  }
}

/**
 * Verify the updater configuration inside an assembled macOS App.
 * @param {string} appPath - Application bundle path.
 * @param {{ publicUrl: string, channel?: 'nightly' | 'stable' | 'develop' }} update - Expected update feed.
 * @param {string | undefined} updaterCacheDirName - Exact cache directory when known.
 * @returns {Promise<void>} Resolves when the packaged configuration matches the release destination.
 */
export async function verifyMacOSAppUpdateConfig(appPath, update, updaterCacheDirName = undefined) {
  return verifyAppUpdateConfig(join(appPath, 'Contents', 'Resources'), update, updaterCacheDirName)
}
