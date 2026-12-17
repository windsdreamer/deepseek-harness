---
description: "打包或验收只检测更新而不安装的本地 Desktop 构建前阅读；说明平台范围、官方 feed 与尚未实施的仅检测改动。"
---

# 仅检测 Desktop 更新而不安装

[English](README.md) | 中文

## 概述

本页记录本地 Desktop 包如何检查官方更新，以及如何增加只报告新版本、不下载也不安装的仅检测模式。该模式是拟议改动：当前应用代码与打包脚本均未实现。2026-12-17 的排查只覆盖 macOS arm64；复用到其他目标前先阅读平台适用范围。

## 平台适用范围

| 目标 | 当前本地构建 | 本指南的适用性 | 后续验证 |
| --- | --- | --- | --- |
| macOS arm64 | `package:desktop:mac:arm64:unsigned` 生成 ad-hoc 签名的应用与未签名 DMG；`Resources` 没有 `app-update.yml`，因此更新检查被禁用。 | 主要范围。下文记录已核对的当前行为和针对该目标的拟议代码改动。 | 实施、重新打包并验证；在此之前已有 DMG 保持不变。 |
| macOS x64 | 使用相同的未签名打包流程；此处未构建或检查 x64 产物。 | 设计方向相同，但 feed 与打包路径（`mac-x64`）需要单独验证。 | 在 macOS x64 或带 Rosetta 的 Apple Silicon 上构建，并重复 feed、签名和界面检查。 |
| Windows x64 | `package:desktop:win:x64:unsigned` 使用 `.env.windows` 或 preset，并要求配置强制更新策略。普通更新 feed 缺失。 | 不在本指南的写入逻辑或已验证步骤范围内。NSIS 打包、更新配置位置和验证需要 Windows 专用工作。 | 按下方 Windows 探索清单执行。 |
| Linux x64 | `package:desktop:linux:x64:local` 生成本地 AppImage，没有官方 feed。发布上传仅支持 nightly 测试 feed，不支持 production stable。 | 不覆盖。 | 承诺可检测前先进行独立的 Linux 调研。 |

因此该建议并非全平台适用。只有 macOS arm64 检查了磁盘上的实际产物；macOS x64 是推断；Windows 与 Linux 需要单独探索。

## 当前更新链路

- [update-coordinator.ts](../../src/update-coordinator.ts) 仅在 `app.isPackaged` 为 true 且 macOS `Contents/Resources` 中 `app.asar` 旁存在 `app-update.yml` 时启用普通更新。缺少该文件时，`check()` 会在 `electron-updater` 发出请求前以 `desktop update: this application has no packaged update source` 失败。
- 现有自动化只调用 `checkForUpdates()`：`autoDownload` 与 `autoInstallOnAppQuit` 均为 false。更高版本产生 `phase: 'available'`，但应用不会自动下载。
- 仅添加 feed 不能保证绝不安装。`available` 后，[main.ts](../../src/main.ts) 的 `openUpdatePrompt()` 可能调用 `updateDownload` 并随后进入安装确认。只检测模式必须限制 [update-coordinator.ts](../../src/update-coordinator.ts) 中的 `download()` 与 `install()`。
- 被检查的本地 macOS arm64 包使用 `com.deepseek.harness`、版本 `0.3.0-rc.3`，没有 `Resources/app-update.yml`，清单中没有强制更新策略，[electron-builder-config.mjs](../../scripts/electron-builder-config.mjs) 为其设置 `publish: null`。其清单字段 `dshDesktopUpdateChannel: stable` 只是渠道偏好，不是 feed URL。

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

## 拟议的 macOS 仅检测改动

当前检出和已构建包均未包含以下改动。

1. 打包：未签名构建保持 `publish: null`。单独增加经校验的本地 feed 选项，例如未来的 `DSH_DESKTOP_LOCAL_UPDATE_FEED`，并在 ad-hoc 签名前的 `afterPack` 中用现有 `writeMacOSAppUpdateConfig` 写入 `Contents/Resources/app-update.yml`。默认 feed 可采用上方官方 `stable` URL；不写强制更新策略，也不生成发布元数据、ZIP 或 blockmap。
2. 构建标识：在 `extraMetadata` 中为本地未签名构建增加显式清单标记，例如 `dshDesktopUpdateMode: 'check-only'`。主进程应读取该标记，而不是只判断是否存在 feed。
3. 主进程：给 `DesktopUpdateCoordinator` 增加 `checkOnly` 模式。`check()` 仍可读取 feed 元数据并发布 `available` 与版本号。该模式下 `download()` 必须直接返回，不调用 `downloadUpdate()`；`install()` 必须直接返回，不调用 `beforeRestart()` 或 `quitAndInstall()`。保持 `autoDownload = false` 与 `autoInstallOnAppQuit = false`。
4. 更新提示与界面：在 `openUpdatePrompt()` 中，对手动菜单和侧栏指示器两个入口都在下载分支前判断只读模式。用只含关闭按钮的消息展示检测到的版本。若状态徽标需要新文案，应加入客户端本地化词典而不是硬编码。仅由渲染进程隐藏下载控件不够；主进程保护才能强制实现该行为。
5. 验证：增加针对协调器的测试，证明检查进入 `available` 时从不调用 `downloadUpdate`、`beforeRestart` 和 `quitAndInstall`。增加打包断言，确认本地应用包含预期的 `app-update.yml` 和清单标记，同时仍不包含发布元数据和强制更新策略。

未来重新构建 macOS arm64 DMG 的验收条件：

- 挂载后的应用包含 `Contents/Resources/app-update.yml`，通过严格的 `codesign --verify --deep --strict`，且不携带其他平台的 feed 目标。
- 官方 stable feed 与本地版本相同时，应用报告没有更新。受控 feed 返回更高版本时，指示器或手动检查显示该版本。
- 检测时网络流量只请求元数据；不下载更新归档，不出现就绪的更新缓存，直接通过已暴露的桌面流程尝试下载或安装会被拒绝。
- `unsigned-artifacts` 中仍不存在用于发布的自动更新产物（如 `latest-mac.yml` 等渠道元数据、更新 ZIP 和 blockmap）。

## Windows 探索清单

Windows x64 路径不能直接照搬 macOS：

- `pnpm run package:desktop:win:x64:unsigned` 在 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/` 生成未签名 NSIS EXE；命名和安装器行为均属 Windows 专用。本地未签名构建仍读取 `.env.windows` 或所选机器 preset，并要求有效的强制更新设置。该策略独立于普通 electron-updater 检查，可单独影响应用。参见 [Windows 打包指南](../../packaging/README.zh.md#unsigned-windows-test-installer)。
- 在 [electron-builder-config.mjs](../../scripts/electron-builder-config.mjs) 中，未签名构建的 `update` 为 `undefined`，macOS 更新写入逻辑只对 `darwin` 运行，`afterPack` 另有 Windows 解包代码验证。不能假定拟议的 macOS `afterPack` 步骤适用于 NSIS 应用或其资源布局。
- 共享辅助函数为 `win32`/`x64`/`stable` 计算的 production feed 是 `https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml`；2026-12-17 的只读请求返回 HTTP 200 和版本 `0.3.0-rc.3`。在与官方 Windows 安装包的 `resources/app-update.yml` 核对前，这只是候选地址。
- 仅检测的协调器与提示保护属于 TypeScript 应用逻辑，可以跨平台共享，但 Windows 需要自己的打包写入逻辑、测试和运行时验证。不要为了让检测生效而禁用强制更新策略或照搬 macOS 签名假设。
- Windows 上先检查官方安装包的更新文件与运行日志，再用受控 feed 测试未签名 EXE。确认发起的是元数据请求、正确展示可用版本，并且没有下载、安装或更新缓存写入。更新签名验证与实际安装不属于仅检测需求。

## Linux 状态

Linux 本地打包见[打包指南](../../packaging/README.zh.md#choose-a-build)，不在拟议的 macOS 写入逻辑范围内。上传辅助函数对 Linux 仅接受 `test` 环境与 `nightly` 渠道；不存在 macOS 那样的固定 production stable feed。应把该平台的普通更新检测作为单独调研。
