---
description: "打包或验收只检测更新而不安装的本地 Desktop 构建前阅读；说明平台范围、官方 feed 与本地未签名 macOS 构建的仅检测模式。"
---

# 仅检测 Desktop 更新而不安装

[English](README.md) | 中文

## 概述

本页记录本地 Desktop 包如何检查官方更新，以及如何以仅检测模式打包本地未签名 macOS 构建，使其只报告新版本、不下载也不安装。仅检测模式适用于本地未签名 macOS 打包，2026-12-17 的排查只覆盖 macOS arm64；复用到其他目标前先阅读平台适用范围。

## 平台适用范围

| 目标 | 当前本地构建 | 本指南的适用性 | 后续验证 |
| --- | --- | --- | --- |
| macOS arm64 | `package:desktop:mac:arm64:unsigned` 生成 ad-hoc 签名的应用与未签名 DMG。未设置 `DSH_DESKTOP_LOCAL_UPDATE_FEED` 时，`Resources` 没有 `app-update.yml`，更新检查被禁用；设置该变量会写入 feed 并将清单标记为仅检测。 | 主要范围。打包选项、协调器保护、提示行为和下方验证步骤适用于该目标。 | 使用 `DSH_DESKTOP_LOCAL_UPDATE_FEED` 重新打包并执行下方验收检查；未设置该变量构建的 DMG 没有 feed。 |
| macOS x64 | 使用相同的未签名打包流程；此处未构建或检查 x64 产物。 | 设计路径相同，但 feed 与打包路径（`mac-x64`）需要单独验证。 | 在 macOS x64 或带 Rosetta 的 Apple Silicon 上构建，并重复 feed、签名和界面检查。 |
| Windows x64 | `package:desktop:win:x64:unsigned` 使用 `.env.windows` 或 preset，并要求配置强制更新策略。普通更新 feed 缺失。 | 不在本指南的写入逻辑或已验证步骤范围内。NSIS 打包、更新配置位置和验证需要 Windows 专用工作。 | 按下方 Windows 探索清单执行。 |
| Linux x64 | `package:desktop:linux:x64:local` 生成本地 AppImage，没有官方 feed。发布上传仅支持 nightly 测试 feed，不支持 production stable。 | 不覆盖。 | 承诺可检测前先进行独立的 Linux 调研。 |

因此该指南并非全平台适用。只有 macOS arm64 检查了磁盘上的实际产物；macOS x64 是推断；Windows 与 Linux 需要单独探索。`DSH_DESKTOP_LOCAL_UPDATE_FEED` 只适用于本地未签名 macOS 构建；校验会拒绝在非 macOS 目标或签名构建上设置该取值。

## 当前更新链路

- [update-coordinator.ts](../../src/update-coordinator.ts) 仅在 `app.isPackaged` 为 true 且 macOS `Contents/Resources` 中 `app.asar` 旁存在 `app-update.yml` 时启用普通更新。缺少该文件时，`check()` 会在 `electron-updater` 发出请求前以 `desktop update: this application has no packaged update source` 失败。
- 现有自动化只调用 `checkForUpdates()`：`autoDownload` 与 `autoInstallOnAppQuit` 均为 false。更高版本产生 `phase: 'available'`，但应用不会自动下载。
- 仅添加 feed 不能保证绝不安装。`available` 后，[main.ts](../../src/main.ts) 的 `openUpdatePrompt()` 可能调用 `updateDownload` 并随后进入安装确认。仅检测构建将 feed 与下文的清单标记及协调器保护配合使用。
- 未设置 feed 构建的本地 macOS arm64 包使用 `com.deepseek.harness`、版本 `0.3.0-rc.3`，没有 `Resources/app-update.yml`，清单中没有强制更新策略，[electron-builder-config.mjs](../../scripts/electron-builder-config.mjs) 为其设置 `publish: null`。其清单字段 `dshDesktopUpdateChannel: stable` 只是渠道偏好，不是 feed URL。

2026-12-17 观察到的官方 feed：

| 目标 | Feed URL | 元数据文件 | 检查时的结果 |
| --- | --- | --- | --- |
| macOS arm64 | `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/` | `stable-mac.yml` | 可访问；`version: 0.3.0-rc.3`，与本地包相同。 |
| macOS x64 | `https://download.deepseek.com/dsh-desk/feeds/mac-x64/` | `stable-mac.yml` | URL 由 `resolveDesktopAutoUpdateConfig` 推导；未请求该地址。 |
| Windows x64 | `https://download.deepseek.com/dsh-desk/feeds/win-x64/` | `stable.yml` | 同一辅助函数给出的候选 URL；返回 `0.3.0-rc.3`。未与本机官方 Windows 安装包核对。 |

macOS arm64 的取值抄录自本机官方 `com.deepseek.dsh` 应用的 `Contents/Resources/app-update.yml`：

```yaml
provider: generic
url: https://download.deepseek.com/dsh-desk/feeds/mac-arm64/
channel: stable
updaterCacheDirName: '@deepseek-aidsh-desktop-updater'
```

读取 macOS arm64 元数据使用的命令：

```sh
curl -fsSL https://download.deepseek.com/dsh-desk/feeds/mac-arm64/stable-mac.yml
```

## 本地仅检测打包

`DSH_DESKTOP_LOCAL_UPDATE_FEED` 让本地未签名 macOS 构建启用仅检测更新。本地未签名打包包装会保留该变量并剥离其他继承的发布配置；签名发布环境将其作为环境中的发布设置剥离。

- `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` 选择目标的 production stable feed。macOS arm64 对应 `https://download.deepseek.com/dsh-desk/feeds/mac-arm64/`；共享 feed 解析器为 macOS x64 给出 `https://download.deepseek.com/dsh-desk/feeds/mac-x64/`。
- 显式 feed 目录 URL 在满足以下条件时被接受：使用 HTTPS、以 `/` 结尾，且不含凭据、查询串或片段。受控测试允许回环 HTTP（`127.0.0.1` 或 `localhost`）。
- 未设置或设置为空时保持现有行为：本地未签名构建没有 feed，更新检查被禁用。
- 为非 macOS 目标或签名构建设置该变量会以 `desktop local update feed` 错误失败。
- 设置该变量后，打包会在 `afterPack` 中写入 `Contents/Resources/app-update.yml`（`provider: generic`、`channel: stable` 及构建器的 `updaterCacheDirName`），随后校验嵌入的文件。打包后的清单获得 `dshDesktopUpdateMode: 'check-only'` 与 `dshDesktopUpdateChannel: 'stable'`。`publish` 保持 `null`，强制更新策略保持缺失，未签名 macOS 构建只生成 DMG，不生成 ZIP、blockmap 或渠道元数据文件。

使用官方 feed 或受控 feed 构建本地仅检测 DMG：

```sh
DSH_DESKTOP_LOCAL_UPDATE_FEED=official pnpm run package:desktop:mac:arm64:unsigned
DSH_DESKTOP_LOCAL_UPDATE_FEED=https://updates.example.com/feeds/mac-arm64/ pnpm run package:desktop:mac:arm64:unsigned
```

添加 `--check` 可在不构建的情况下验证该 feed 取值及本地其余配置；无效取值同样在此失败。

## 仅检测运行时行为

- 主进程从打包后的 `package.json` 读取 `dshDesktopUpdateMode`，并把 `checkOnly` 传给 `DesktopUpdateCoordinator`。由清单标记而非仅由 feed 是否存在来选择仅检测行为。
- `check()` 仍读取 feed 元数据并报告 `phase: 'available'` 及更高版本号。`autoDownload` 与 `autoInstallOnAppQuit` 保持 false。
- `download()` 与 `install()` 直接返回当前状态，不调用 `downloadUpdate()`、`beforeRestart()` 或 `quitAndInstall()`。主进程保护独立于渲染层强制实现该行为。
- 渠道选择仍然可用：切换渠道会作废旧目标并重新检查所选 feed。仅检测模式下切换渠道不会下载或安装。
- `openUpdatePrompt()` 同时处理手动**检查更新…**菜单项和侧栏更新指示器。状态为 `available` 时，它以本地化的 `updateCheckOnlyDetail` 文案和仅有的**关闭**按钮展示检测到的版本；不提供下载或安装操作，也不进入下载流程。其他结果保留现有的检查、当前版本和失败提示。

## 验证与验收

针对该行为的回归测试覆盖：仅检测协调器的检测与下载/安装保护见 [tests/update-coordinator.spec.ts](../../tests/update-coordinator.spec.ts)，仅检测提示见 [tests/main-startup.spec.ts](../../tests/main-startup.spec.ts)，打包配置与 `afterPack` 的 `app-update.yml` 断言见 [tests/packaged-runtime-verification.spec.ts](../../tests/packaged-runtime-verification.spec.ts)，本地 feed 解析见 [tests/macos-app-update-config.spec.ts](../../tests/macos-app-update-config.spec.ts)，环境变量保留见 [tests/desktop-package-environment.spec.ts](../../tests/desktop-package-environment.spec.ts)。

配置 feed 后重新构建的 macOS arm64 DMG 的验收条件：

- 挂载后的应用包含 `Contents/Resources/app-update.yml`，通过严格的 `codesign --verify --deep --strict`，且不携带其他平台的 feed 目标。
- 官方 stable feed 与本地版本相同时，应用报告没有更新。受控 feed 返回更高版本时，指示器或手动检查会在仅检测提示中以仅有的**关闭**按钮显示该版本。
- 检测时网络流量只请求元数据；不下载更新归档，不出现就绪的更新缓存，直接通过已暴露的桌面流程尝试下载或安装时状态保持不变。
- `unsigned-artifacts` 中仍不存在用于发布的自动更新产物（如 `latest-mac.yml` 等渠道元数据、更新 ZIP 和 blockmap）。
- 未设置 `DSH_DESKTOP_LOCAL_UPDATE_FEED` 构建的 DMG 不包含 `app-update.yml`，其更新检查以现有的缺少更新源错误失败。

## Windows 探索清单

Windows x64 路径不能直接照搬 macOS：

- `pnpm run package:desktop:win:x64:unsigned` 在 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/` 生成未签名 NSIS EXE；命名和安装器行为均属 Windows 专用。本地未签名构建仍读取 `.env.windows` 或所选机器 preset，并要求有效的强制更新设置。该策略独立于普通 electron-updater 检查，可单独影响应用。参见 [Windows 打包指南](../../packaging/README.zh.md#unsigned-windows-test-installer)。
- 在 [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs) 中，未签名构建的 `update` 为 `undefined`，macOS 更新写入逻辑只对 `darwin` 运行，`afterPack` 另有 Windows 解包代码验证。`DSH_DESKTOP_LOCAL_UPDATE_FEED` 拒绝非 macOS 目标，因此 NSIS 应用及其资源布局需要独立的打包写入逻辑。
- 共享辅助函数为 `win32`/`x64`/`stable` 计算的 production feed 是 `https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml`；2026-12-17 的只读请求返回 HTTP 200 和版本 `0.3.0-rc.3`。在与官方 Windows 安装包的 `resources/app-update.yml` 核对前，这只是候选地址。
- 仅检测的协调器与提示保护属于 TypeScript 应用逻辑，可以跨平台共享，但 Windows 需要自己的打包写入逻辑、测试和运行时验证。不要为了让检测生效而禁用强制更新策略或照搬 macOS 签名假设。
- Windows 上先检查官方安装包的更新文件与运行日志，再用受控 feed 测试未签名 EXE。确认发起的是元数据请求、正确展示可用版本，并且没有下载、安装或更新缓存写入。更新签名验证与实际安装不属于仅检测需求。

## Linux 状态

Linux 本地打包见[打包指南](../../packaging/README.zh.md#choose-a-build)，不在本地 macOS 仅检测 feed 的覆盖范围内。上传辅助函数对 Linux 仅接受 `test` 环境与 `nightly` 渠道；不存在 macOS 那样的固定 production stable feed。应把该平台的普通更新检测作为单独调研。
