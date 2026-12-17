---
description: "Read before packaging or validating a local Desktop build that should detect updates without installing them; covers platform scope, official feeds, and the proposed check-only changes."
---

# Desktop update detection without installing updates

English | [中文](README.zh.md)

## Summary

This guide records how a local Desktop build checks for official updates and how to add a check-only mode that reports a newer version without downloading or installing it. The mode is a proposed change: no application code or packaging script currently implements it. The investigation on 2026-12-17 covers macOS arm64 only; review Platform scope before reusing the guidance on another target.

## Platform scope

| Target | Current local build | Applicability of this guide | Next verification |
| --- | --- | --- | --- |
| macOS arm64 | `package:desktop:mac:arm64:unsigned` produces an ad-hoc signed app and unsigned DMG; `Resources` has no `app-update.yml`, so update checks are disabled. | Primary scope. The sections below describe verified current behavior and proposed code changes for this target. | Implement, rebuild and verify; the existing DMG remains unchanged until then. |
| macOS x64 | Same unsigned packaging path; no x64 artifact was built or checked here. | Same design direction, but the feed and packaging path (`mac-x64`) need separate verification. | Build on macOS x64 or Apple Silicon with Rosetta and repeat the feed, signature and UI checks. |
| Windows x64 | `package:desktop:win:x64:unsigned` uses `.env.windows` or a preset and requires mandatory-update policy configuration. The ordinary update feed is absent. | Not covered by this guide's writer or verified steps. NSIS packaging, update configuration location and verification need Windows-specific work. | Follow the Windows exploration checklist below. |
| Linux x64 | `package:desktop:linux:x64:local` builds a local AppImage without an official feed. Release uploads support only a nightly test feed, not production stable. | Not covered. | Use a separate Linux investigation before promising detection. |

The recommendation is therefore not all-platform. macOS arm64 is the only target inspected on disk; macOS x64 is inferred; Windows and Linux require separate exploration.

## Current update path

- [update-coordinator.ts](../../src/update-coordinator.ts) enables ordinary updates only when `app.isPackaged` is true and `app-update.yml` exists beside `app.asar` in `Contents/Resources` on macOS. Without that file, `check()` fails with `desktop update: this application has no packaged update source` before `electron-updater` sends a request.
- Existing automation only calls `checkForUpdates()`: `autoDownload` and `autoInstallOnAppQuit` are false. A newer version produces `phase: 'available'`, but the application does not download automatically.
- A feed alone is not a strict no-install guarantee. `openUpdatePrompt()` in [main.ts](../../src/main.ts) can call `updateDownload` after `available`, then enter installation confirmation. `download()` and `install()` in [update-coordinator.ts](../../src/update-coordinator.ts) must be restricted for check-only operation.
- The inspected local macOS arm64 package has `com.deepseek.harness`, version `0.3.0-rc.3`, no `Resources/app-update.yml`, no mandatory-update policy in its manifest, and `publish: null` from [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs). Its manifest field `dshDesktopUpdateChannel: stable` is only a channel preference, not a feed URL.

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

## Proposed macOS check-only changes

None of these changes exist in the current checkout or built package.

1. Packaging: keep `publish: null` for unsigned builds. Add a separate validated local-feed option, for example a future `DSH_DESKTOP_LOCAL_UPDATE_FEED`, and write `Contents/Resources/app-update.yml` in `afterPack` with the existing `writeMacOSAppUpdateConfig` before ad-hoc signing. The default feed can be the official `stable` URL above; leave mandatory-update policy absent and do not generate release metadata, ZIP or blockmap.
2. Build identity: add an explicit manifest flag for local unsigned builds, for example `dshDesktopUpdateMode: 'check-only'`, in `extraMetadata`. Read it in the main process rather than checking only whether a feed exists.
3. Main process: extend `DesktopUpdateCoordinator` with a `checkOnly` mode. Keep `check()` able to read feed metadata and publish `available` plus the version. In that mode, `download()` must return without calling `downloadUpdate()`, and `install()` must return without calling `beforeRestart()` or `quitAndInstall()`. Keep `autoDownload = false` and `autoInstallOnAppQuit = false`.
4. Update prompt and UI: branch before the download path in `openUpdatePrompt()` for both the manual menu action and the sidebar indicator action. Show the detected version in a message with a close action only. If a status badge needs new wording, add it to the localized client dictionaries instead of hardcoding copy. Hiding download controls in the renderer alone is insufficient; the main-process guards enforce the behavior.
5. Verification: add focused coordinator tests proving that a check enters `available` while `downloadUpdate`, `beforeRestart` and `quitAndInstall` are never called. Add a packaging assertion that the local app contains the expected `app-update.yml` and manifest flag while still omitting publish metadata and mandatory policy.

Acceptance criteria for a future rebuilt macOS arm64 DMG:

- The mounted app contains `Contents/Resources/app-update.yml`, passes strict `codesign --verify --deep --strict`, and does not carry a feed target for another platform.
- With the official stable feed at the same version, the app reports no update. A controlled feed returning a higher version makes the indicator or manual check show that version.
- Network traffic during detection requests metadata only; no update archive is downloaded, no cache target becomes ready, and direct attempts to trigger download or install through the exposed desktop flow are rejected.
- Auto-update artifacts for publication (channel metadata such as `latest-mac.yml`, update ZIP and blockmap) are still absent from `unsigned-artifacts`.

## Windows exploration checklist

The Windows x64 path is not a drop-in copy of macOS:

- `pnpm run package:desktop:win:x64:unsigned` produces an unsigned NSIS EXE in `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/`; its naming and installer behavior are Windows-specific. Local unsigned builds still read `.env.windows` or the selected machine preset and require valid mandatory-update settings. That policy is separate from ordinary electron-updater checks and can independently affect the app. See the [Windows packaging guide](../../packaging/README.md#unsigned-windows-test-installer).
- In [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs), `update` is `undefined` for unsigned builds, the macOS update writer runs only for `darwin`, and `afterPack` has separate Windows unpacked-code verification. The proposed macOS `afterPack` step cannot be assumed to work for an NSIS app or its resource layout.
- The production feed computed by the shared helper for `win32`/`x64`/`stable` is `https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml`; a read-only request on 2026-12-17 returned HTTP 200 with version `0.3.0-rc.3`. Treat this as a candidate until compared with the official Windows installation's `resources/app-update.yml`.
- The check-only coordinator and prompt guards are TypeScript application logic and can be shared across platforms, but Windows needs its own packaging writer, tests and runtime verification. Do not disable mandatory policy or copy the macOS signing assumptions to make detection work.
- On Windows, first inspect an official installation's update file and runtime logs, then test an unsigned EXE with a controlled feed. Confirm the metadata request, available-version presentation, and absence of download, install and update-cache writes. Update signature verification and actual installation are outside the check-only requirement.

## Linux status

Linux local packaging is described in the [packaging guide](../../packaging/README.md#choose-a-build) and is not covered by the proposed macOS writer. The upload helper accepts only the `test` environment with the `nightly` channel for Linux; there is no fixed production stable feed like macOS. Treat ordinary update detection there as a separate platform investigation.
