---
description: "Read before packaging or validating a local Desktop build that should detect updates without installing them; covers platform scope, official feeds, and check-only mode for local unsigned macOS and Windows builds."
---

# Desktop update detection without installing updates

English | [中文](README.zh.md)

## Summary

This guide records how a local Desktop build checks for official updates and how to package a local unsigned macOS or Windows build in check-only mode so it reports a newer version without downloading or installing it. The runtime flag is shared across desktop platforms; the platform-specific packaging and verification coverage is listed below.

## Platform scope

| Target | Current local build | Applicability of this guide | Next verification |
| --- | --- | --- | --- |
| macOS arm64 | `package:desktop:mac:arm64:unsigned` produces an ad-hoc signed app and unsigned DMG. Without `DSH_DESKTOP_LOCAL_UPDATE_FEED`, `Resources` has no `app-update.yml` and update checks are disabled; setting the variable embeds the feed and marks the manifest check-only. | Primary scope. The packaging option, coordinator guards, prompt behavior and verified steps below apply to this target. | Rebuild with `DSH_DESKTOP_LOCAL_UPDATE_FEED` and run the acceptance checks below; a DMG built without the variable has no feed. |
| macOS x64 | Same unsigned packaging path; no x64 artifact was built or checked here. | Same design path, but the feed and packaging path (`mac-x64`) need separate verification. | Build on macOS x64 or Apple Silicon with Rosetta and repeat the feed, signature and UI checks. |
| Windows x64 | `package:desktop:win:x64:unsigned` reads `.env.windows` or a preset and requires mandatory-update policy configuration. Without `DSH_DESKTOP_LOCAL_UPDATE_FEED`, the ordinary update feed is absent. With it, `resources/app-update.yml` is written and the manifest is marked check-only. | The check-only runtime and Windows feed writer are covered. | Rebuild with `DSH_DESKTOP_LOCAL_UPDATE_FEED` in `.env.windows` and verify the resources file and prompt as described below. |
| Linux x64 | `package:desktop:linux:x64:local` builds a local AppImage without an official feed. Release uploads support only a nightly test feed, not production stable. | Not covered. | Use a separate Linux investigation before promising detection. |

The guidance is not all-platform. macOS arm64 and Windows x64 have their own feed writers; Linux is not covered. `DSH_DESKTOP_LOCAL_UPDATE_FEED` applies only to local unsigned macOS or Windows builds; validation rejects the value on another target or a signed build.

## Current update path

- [update-coordinator.ts](../../src/update-coordinator.ts) enables ordinary updates only when `app.isPackaged` is true and `app-update.yml` exists beside `app.asar` in the platform resources directory (`Contents/Resources` on macOS, `resources` on Windows). Without that file, `check()` fails with `desktop update: this application has no packaged update source` before `electron-updater` sends a request.
- Existing automation only calls `checkForUpdates()`: `autoDownload` and `autoInstallOnAppQuit` are false. A newer version produces `phase: 'available'`, but the application does not download automatically.
- A feed alone is not a strict no-install guarantee. `openUpdatePrompt()` in [main.ts](../../src/main.ts) can call `updateDownload` after `available`, then enter installation confirmation. Check-only builds pair the feed with the manifest flag and coordinator guards described below.
- A local macOS arm64 package built without the feed has `com.deepseek.harness`, version `0.3.0-rc.3`, no `Resources/app-update.yml`, no mandatory-update policy in its manifest, and `publish: null` from [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs). Its manifest field `dshDesktopUpdateChannel: stable` is only a channel preference, not a feed URL.

Observed official feed values on 2026-12-17:

| Target | Feed URL | Metadata file | Result at inspection |
| --- | --- | --- | --- |
| macOS arm64 | `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/` | `stable-mac.yml` | Reachable; `version: 0.3.0-rc.3`, equal to the local package. |
| macOS x64 | `https://download.deepseek.com/dsh-desk/feeds/mac-x64/` | `stable-mac.yml` | URL derived by `resolveDesktopAutoUpdateConfig`; not fetched. |
| Windows x64 | `https://download.deepseek.com/dsh-desk/feeds/win-x64/` | `stable.yml` | URL from the same production helper; HTTP 200 with `version: 0.3.0-rc.3`, equal to the local package. |

The macOS arm64 values were copied from the `Contents/Resources/app-update.yml` of the official `com.deepseek.dsh` application installed on this machine:

```yaml
provider: generic
url: https://download.deepseek.com/dsh-desk/feeds/mac-arm64/
channel: stable
updaterCacheDirName: '@deepseek-aidsh-desktop-updater'
```

A metadata read for the macOS arm64 feed used:

```sh
curl -fsSL https://download.deepseek.com/dsh-desk/feeds/mac-arm64/stable-mac.yml
```

## Local check-only packaging

`DSH_DESKTOP_LOCAL_UPDATE_FEED` opts a local unsigned macOS or Windows build into check-only update detection. On macOS the local unsigned wrapper preserves this variable and strips other inherited release settings. On Windows it is read from `.env.windows` (or an unsigned machine preset); a plain shell variable is not inherited as release configuration. Signed release environments strip or reject it.

- `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` selects the target's production stable feed: `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/` for macOS arm64, `https://download.deepseek.com/dsh-desk/feeds/mac-x64/` for macOS x64, and `https://download.deepseek.com/dsh-desk/feeds/win-x64/` for Windows x64.
- An explicit feed directory URL is accepted when it uses HTTPS, ends in `/`, and contains no credentials, query, or fragment. Loopback HTTP (`127.0.0.1` or `localhost`) is accepted for controlled tests.
- An unset or empty value preserves the existing behavior: the local unsigned build has no feed and update checks are disabled.
- Setting the variable for another target or a signed build fails validation with a `desktop local update feed` error.
- When the variable is set, packaging writes `Contents/Resources/app-update.yml` on macOS or `resources/app-update.yml` on Windows in `afterPack` with `provider: generic`, `channel: stable` and the builder's `updaterCacheDirName`, then verifies the embedded file. The packaged manifest receives `dshDesktopUpdateMode: 'check-only'` and `dshDesktopUpdateChannel: 'stable'`. `publish` remains `null`; an unsigned macOS build produces only the DMG, and an unsigned Windows build only the NSIS EXE, with no channel metadata files. The Windows build keeps its required mandatory-update policy; the coordinator's check-only guards still block downloading and installation.

Build a local check-only DMG with the official feed or a controlled feed:

```sh
DSH_DESKTOP_LOCAL_UPDATE_FEED=official pnpm run package:desktop:mac:arm64:unsigned
DSH_DESKTOP_LOCAL_UPDATE_FEED=https://updates.example.com/feeds/mac-arm64/ pnpm run package:desktop:mac:arm64:unsigned
```

On Windows, add `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` to `.env.windows`, then build the unsigned installer:

```sh
pnpm run package:desktop:win:x64:unsigned
```

Add `--check` to validate the feed value and the rest of the local configuration without building; an invalid value fails there too.

## Check-only runtime behavior

- The main process reads `dshDesktopUpdateMode` from the packaged `package.json` and passes `checkOnly` to `DesktopUpdateCoordinator`. The manifest flag, not the mere presence of a feed, selects check-only behavior.
- `check()` still reads feed metadata and reports `phase: 'available'` with the newer version. `autoDownload` and `autoInstallOnAppQuit` remain false.
- `download()` and `install()` return the current state without calling `downloadUpdate()`, `beforeRestart()`, or `quitAndInstall()`. Main-process guards enforce this independently of the renderer.
- Channel selection still works: switching channels retires the previous target and re-checks the selected feed. A channel change never downloads or installs in check-only mode.
- `openUpdatePrompt()` handles both the manual **Check for Updates…** menu action and the sidebar update indicator. When the state is `available`, it shows the detected version with the localized `updateCheckOnlyDetail` message and only **Close**; it offers no download or install action and returns without starting a download. Other outcomes keep the existing checking, current-version and failure prompts.

## Verification and acceptance

Focused regression tests cover the behavior: check-only coordinator detection and download/install guards in [tests/update-coordinator.spec.ts](../../tests/update-coordinator.spec.ts), the check-only prompt in [tests/main-startup.spec.ts](../../tests/main-startup.spec.ts), packaging configuration and the `afterPack` `app-update.yml` assertion in [tests/packaged-runtime-verification.spec.ts](../../tests/packaged-runtime-verification.spec.ts), local feed resolution in [tests/macos-app-update-config.spec.ts](../../tests/macos-app-update-config.spec.ts), and environment preservation in [tests/desktop-package-environment.spec.ts](../../tests/desktop-package-environment.spec.ts).

Acceptance criteria for a rebuilt unsigned package with a configured check-only feed:

- The package contains `app-update.yml` at the platform resources location (`Contents/Resources` on macOS, `resources` on Windows), the manifest carries `dshDesktopUpdateMode: 'check-only'`, and the file names the feed for its own platform only. A mounted macOS app additionally passes strict `codesign --verify --deep --strict`.
- With the official stable feed at the same version, the app reports no update. A controlled feed returning a higher version makes the indicator or manual check show that version in the check-only prompt with only **Close**.
- Network traffic during detection requests metadata only; no update archive is downloaded, no cache target becomes ready, and direct attempts to trigger download or install through the exposed desktop flow leave the state unchanged.
- Auto-update artifacts for publication (channel metadata such as `latest-mac.yml`, update ZIP and blockmap) are still absent from `unsigned-artifacts`.
- A package built without `DSH_DESKTOP_LOCAL_UPDATE_FEED` contains no `app-update.yml`, and its update checks fail with the existing missing-source error.

## Windows x64 check-only packaging

`package:desktop:win:x64:unsigned` still reads `.env.windows` (or an unsigned machine preset) and requires its app ID and mandatory-update policy settings. Adding `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` to `.env.windows` writes `resources/app-update.yml` during `afterPack`, embeds `dshDesktopUpdateMode: 'check-only'` in the packaged manifest, and leaves `publish` empty. The output remains the unsigned NSIS EXE in `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`. See the [Windows packaging guide](../../packaging/README.md#unsigned-windows-test-installer).

The Windows check-only package uses the same coordinator guards as macOS: `download()` and `install()` return the current state without calling `downloadUpdate()`, `beforeRestart()`, or `quitAndInstall()`, and the explicit **Check for Updates…** prompt shows an available version with only **Close**. Windows unsigned packaging still carries its required mandatory-update policy; the check-only coordinator guards also keep mandatory-flow download and install actions inert. Do not remove that policy to support check-only detection.

For a local acceptance check, inspect `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/win-unpacked/resources/app-update.yml` and confirm it uses `provider: generic`, the `win-x64` production feed URL, `channel: stable`, and the builder's `updaterCacheDirName`. The production metadata URL is `https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml`; on 2026-12-17 it returned HTTP 200 with `version: 0.3.0-rc.3`, equal to this package. A controlled feed that returns a higher version is the way to verify the available-version prompt. Confirm that detection requests only metadata and that no update archive, downloaded-update cache, or installation is produced.

## Linux status

Linux local packaging is described in the [packaging guide](../../packaging/README.md#choose-a-build) and is not covered by the local macOS check-only feed. The upload helper accepts only the `test` environment with the `nightly` channel for Linux; there is no fixed production stable feed like macOS. Treat ordinary update detection there as a separate platform investigation.
