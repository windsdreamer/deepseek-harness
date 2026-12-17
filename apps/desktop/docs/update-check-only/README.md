---
description: "Read before packaging or validating a local Desktop build that should detect updates without installing them; covers platform scope, official feeds, and the check-only mode for local unsigned macOS builds."
---

# Desktop update detection without installing updates

English | [中文](README.zh.md)

## Summary

This guide records how a local Desktop build checks for official updates and how to package a local unsigned macOS build in check-only mode so it reports a newer version without downloading or installing it. The check-only mode applies to local unsigned macOS packaging, and the 2026-12-17 investigation covers macOS arm64 only; review Platform scope before reusing the guidance on another target.

## Platform scope

| Target | Current local build | Applicability of this guide | Next verification |
| --- | --- | --- | --- |
| macOS arm64 | `package:desktop:mac:arm64:unsigned` produces an ad-hoc signed app and unsigned DMG. Without `DSH_DESKTOP_LOCAL_UPDATE_FEED`, `Resources` has no `app-update.yml` and update checks are disabled; setting the variable embeds the feed and marks the manifest check-only. | Primary scope. The packaging option, coordinator guards, prompt behavior and verified steps below apply to this target. | Rebuild with `DSH_DESKTOP_LOCAL_UPDATE_FEED` and run the acceptance checks below; a DMG built without the variable has no feed. |
| macOS x64 | Same unsigned packaging path; no x64 artifact was built or checked here. | Same design path, but the feed and packaging path (`mac-x64`) need separate verification. | Build on macOS x64 or Apple Silicon with Rosetta and repeat the feed, signature and UI checks. |
| Windows x64 | `package:desktop:win:x64:unsigned` uses `.env.windows` or a preset and requires mandatory-update policy configuration. The ordinary update feed is absent. | Not covered by this guide's writer or verified steps. NSIS packaging, update configuration location and verification need Windows-specific work. | Follow the Windows exploration checklist below. |
| Linux x64 | `package:desktop:linux:x64:local` builds a local AppImage without an official feed. Release uploads support only a nightly test feed, not production stable. | Not covered. | Use a separate Linux investigation before promising detection. |

The guidance is not all-platform. macOS arm64 is the only target verified on disk; macOS x64 is inferred; Windows and Linux require separate exploration. `DSH_DESKTOP_LOCAL_UPDATE_FEED` applies only to local unsigned macOS builds; validation rejects the value on a non-macOS target or a signed build.

## Current update path

- [update-coordinator.ts](../../src/update-coordinator.ts) enables ordinary updates only when `app.isPackaged` is true and `app-update.yml` exists beside `app.asar` in `Contents/Resources` on macOS. Without that file, `check()` fails with `desktop update: this application has no packaged update source` before `electron-updater` sends a request.
- Existing automation only calls `checkForUpdates()`: `autoDownload` and `autoInstallOnAppQuit` are false. A newer version produces `phase: 'available'`, but the application does not download automatically.
- A feed alone is not a strict no-install guarantee. `openUpdatePrompt()` in [main.ts](../../src/main.ts) can call `updateDownload` after `available`, then enter installation confirmation. Check-only builds pair the feed with the manifest flag and coordinator guards described below.
- A local macOS arm64 package built without the feed has `com.deepseek.harness`, version `0.3.0-rc.3`, no `Resources/app-update.yml`, no mandatory-update policy in its manifest, and `publish: null` from [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs). Its manifest field `dshDesktopUpdateChannel: stable` is only a channel preference, not a feed URL.

Observed official feed values on 2026-12-17:

| Target | Feed URL | Metadata file | Result at inspection |
| --- | --- | --- | --- |
| macOS arm64 | `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/` | `stable-mac.yml` | Reachable; `version: 0.3.0-rc.3`, equal to the local package. |
| macOS x64 | `https://download.deepseek.com/dsh-desk/feeds/mac-x64/` | `stable-mac.yml` | URL derived by `resolveDesktopAutoUpdateConfig`; not fetched. |
| Windows x64 | `https://download.deepseek.com/dsh-desk/feeds/win-x64/` | `stable.yml` | Candidate URL from the same helper; returned `0.3.0-rc.3`. Not confirmed against an installed official Windows app. |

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

`DSH_DESKTOP_LOCAL_UPDATE_FEED` opts a local unsigned macOS build into check-only update detection. The local unsigned packaging wrapper preserves this variable and strips other inherited release settings; signed release environments strip it as an ambient release setting.

- `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` selects the target's production stable feed. For macOS arm64 this is `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/`; the shared feed resolver gives `https://download.deepseek.com/dsh-desk/feeds/mac-x64/` for macOS x64.
- An explicit feed directory URL is accepted when it uses HTTPS, ends in `/`, and contains no credentials, query, or fragment. Loopback HTTP (`127.0.0.1` or `localhost`) is accepted for controlled tests.
- An unset or empty value preserves the existing behavior: the local unsigned build has no feed and update checks are disabled.
- Setting the variable for a non-macOS target or a signed build fails validation with a `desktop local update feed` error.
- When the variable is set, packaging writes `Contents/Resources/app-update.yml` in `afterPack` with `provider: generic`, `channel: stable` and the builder's `updaterCacheDirName`, then verifies the embedded file. The packaged manifest receives `dshDesktopUpdateMode: 'check-only'` and `dshDesktopUpdateChannel: 'stable'`. `publish` remains `null`, mandatory-update policy stays absent, and the unsigned macOS build produces only the DMG, with no ZIP, blockmap or channel metadata files.

Build a local check-only DMG with the official feed or a controlled feed:

```sh
DSH_DESKTOP_LOCAL_UPDATE_FEED=official pnpm run package:desktop:mac:arm64:unsigned
DSH_DESKTOP_LOCAL_UPDATE_FEED=https://updates.example.com/feeds/mac-arm64/ pnpm run package:desktop:mac:arm64:unsigned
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

Acceptance criteria for a rebuilt macOS arm64 DMG with a configured feed:

- The mounted app contains `Contents/Resources/app-update.yml`, passes strict `codesign --verify --deep --strict`, and does not carry a feed target for another platform.
- With the official stable feed at the same version, the app reports no update. A controlled feed returning a higher version makes the indicator or manual check show that version in the check-only prompt with only **Close**.
- Network traffic during detection requests metadata only; no update archive is downloaded, no cache target becomes ready, and direct attempts to trigger download or install through the exposed desktop flow leave the state unchanged.
- Auto-update artifacts for publication (channel metadata such as `latest-mac.yml`, update ZIP and blockmap) are still absent from `unsigned-artifacts`.
- A DMG built without `DSH_DESKTOP_LOCAL_UPDATE_FEED` contains no `app-update.yml`, and its update checks fail with the existing missing-source error.

## Windows exploration checklist

The Windows x64 path is not a drop-in copy of macOS:

- `pnpm run package:desktop:win:x64:unsigned` produces an unsigned NSIS EXE in `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`; its naming and installer behavior are Windows-specific. Local unsigned builds still read `.env.windows` or the selected machine preset and require valid mandatory-update settings. That policy is separate from ordinary electron-updater checks and can independently affect the app. See the [Windows packaging guide](../../packaging/README.md#unsigned-windows-test-installer).
- In [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs), `update` is `undefined` for unsigned builds, the macOS update writer runs only for `darwin`, and `afterPack` has separate Windows unpacked-code verification. `DSH_DESKTOP_LOCAL_UPDATE_FEED` rejects non-macOS targets, so an NSIS app and its resource layout need their own packaging writer.
- The production feed computed by the shared helper for `win32`/`x64`/`stable` is `https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml`; a read-only request on 2026-12-17 returned HTTP 200 with version `0.3.0-rc.3`. Treat this as a candidate until compared with the official Windows installation's `resources/app-update.yml`.
- The check-only coordinator and prompt guards are TypeScript application logic and can be shared across platforms, but Windows needs its own packaging writer, tests and runtime verification. Do not disable mandatory policy or copy the macOS signing assumptions to make detection work.
- On Windows, first inspect an official installation's update file and runtime logs, then test an unsigned EXE with a controlled feed. Confirm the metadata request, available-version presentation, and absence of download, install and update-cache writes. Update signature verification and actual installation are outside the check-only requirement.

## Linux status

Linux local packaging is described in the [packaging guide](../../packaging/README.md#choose-a-build) and is not covered by the local macOS check-only feed. The upload helper accepts only the `test` environment with the `nightly` channel for Linux; there is no fixed production stable feed like macOS. Treat ordinary update detection there as a separate platform investigation.
