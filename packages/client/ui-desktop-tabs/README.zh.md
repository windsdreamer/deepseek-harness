---
description: "桌面客户端顶层页签：当前客户端、远程服务和有名字的局域网 DSH 客户端。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-desktop-tabs

[English](README.md) | 中文

## 概述

为 DSH Desktop 增加客户端级页签条，可在客户端、本地**远程服务**控制页和有名字的局域网 DSH 客户端之间切换。远程模式让局域网客户端共用当前 Host，并隔离每个 guest 会话。无需浏览器弹窗即可管理局域网访问和客户端页签。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

页签条为 DSH Desktop 文档增加客户端级页签。在 Windows 和 Linux 上，页签条占用预留的窗口标题栏行，在「应用 / 编辑」菜单与窗口控制按钮之间按窗口居中，应用框架紧随标题栏下方开始；在 macOS 上，页签条仍占 36px 的 `shell.header` 行，按窗口水平居中并避开红绿灯。居中区域过窄时，页签先缩窄并显示省略号，再横向滚动；全屏时页签条保留并重新居中。页签在原 DSH 客户端、桌面应用自有的远程服务控制页以及有名字的局域网 DSH 客户端之间切换，不再打开浏览器弹窗。

**远程服务** 页通过 Desktop preload 桥工作。主进程持有开关的期望状态，并请求当前 Desktop Host 在本机局域网 IPv4 的 3080 端口增加一个监听器。本地和局域网客户端因此共用同一个 Host、Session 存储和 Workspace 注册表；关闭远程模式只关闭局域网监听。在 Windows 上，主进程检测 Windows 防火墙规则，只有需要时才通过隐藏的辅助进程准备规则；在 macOS 上，主进程不创建防火墙规则，只以只读方式读取系统应用防火墙的全局状态。不支持的平台会拒绝远程模式并显示本地化错误提示。无需独立的管理后台或计划任务。普通 Web 页面（包括通过局域网打开的 DSH）不显示页签条或桥。

每个页签在标签左侧用彩色圆点显示状态：绿色在线，黄色闪烁表示正在连接或应用更改，红色离线。**当前客户端** 页签跟随浏览器连接状态，**远程服务** 页签跟随局域网监听和防火墙状态，每个打开的局域网页签在离线时标签文字变红。局域网连接排在前两个固定页签之后。**+** 按钮打开本地管理页，可添加地址或登录链接、命名或重命名页签、打开连接和删除连接。每个打开的远端主机使用独立的 Electron webview；切换页签时保留所有 guest，只隐藏非当前项。原 DSH 应用仍在下面，其会话和侧栏状态不会被替换。

连接名称、归一化地址、打开页签集合以及已关闭但仍保存的连接会写入本地浏览器存储。登录链接中的 token 只保存在插件实例的内存中，客户端重启后清除。登录 Cookie 保存在按主机隔离的持久 guest 分区中，因此后续打开时可复用已登录会话，无需保存 token。

-----

<a id="understand-the-implementation"></a>
## 理解实现

只有桌面预加载暴露 `dshDesktop.lanService` 时插件才激活。它注册 `desktopTabs` 文案命名空间、根作用域 `main` slot 的本地 `lan-service`、`lan-connections` 和占位 `lan-client` 键、根作用域 `shell.header` slot 的 `DesktopTabs`，以及根作用域 `shell.overlay` 列表的 `desktop-lan-clients` 项。`shell.header` 注册同时声明根作用域的 `desktop.tabs.leading` 列表 slot，其中条目渲染在页签条左侧、固定的“当前客户端”和“远程服务”页签之前。Node 入口为空实现。

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-layout](../ui-layout/README.zh.md) —— 提供本包使用的 `shell.header` 和 `shell.overlay` slot。
- [ui-sidebar-browser](../ui-sidebar-browser/README.zh.md) —— 负责局域网 DSH 客户端使用的持久 guest 策略。
- [connection](../connection/README.zh.md) —— 提供连接客户端使用的浏览器侧基础能力。
- [webserver](../../host/webserver/README.zh.md) —— 提供 Host 的额外局域网监听器。
- [桌面打包](../../../apps/desktop/README.zh.md) —— 说明如何构建和运行桌面外壳。

-----

<a id="model-experience"></a>
## Model Experience

无，因为本包只渲染客户端界面框架，不注册模型上下文、工具或 Session 事件。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 局域网监听器属于当前 Desktop Host，只在 Host 存活期间存在，支持 Windows 和 macOS；其他平台会拒绝远程模式。此版本使用系统选出的局域网 IPv4 和 3080 端口。
- Windows 和 Linux 上居中页签条的宽度受标题栏菜单与窗口控制按钮限制；窗口缩到 520px 最小宽度时改为横向滚动。
- 在 Windows 上，主进程检测 Windows 防火墙规则，只有需要时才通过隐藏的辅助进程准备规则；没有现成规则时，第一次开启可能触发 Windows UAC 安全确认。应用不会打开可见的 PowerShell 窗口；后续切换复用已准备的防火墙规则。关闭远程模式后规则可能保留，但监听已停止。
- 在 macOS 上，主进程不创建防火墙规则，只通过 `/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate` 以只读方式读取系统应用防火墙的全局状态。第一次开启时可能出现 macOS 允许传入连接的提示；如果已拒绝，请在系统设置 > 网络 > 防火墙中允许本应用。
- macOS 15 及更高版本的本地网络隐私权限不限制传入的局域网监听。局域网 DSH 客户端页签向外连接局域网设备时使用 `NSLocalNetworkUsageDescription` 用途说明。
- 远程模式是异步的：开关保存期望状态，页面轮询实际监听和有效防火墙状态。面板在切换页签后保留上次观察到的状态，重新打开时在原位刷新。关闭远程模式只关闭局域网监听，不停止 Desktop Host 或当前会话运行区。
- 局域网主机需要手动添加，没有网段扫描或自动发现。最多保存 64 个连接；名称在整个桌面窗口内不区分大小写地唯一。
- 局域网页签的状态来自访客加载事件以及每五秒一次 HEAD 可达性探测；连续两次失败会标记为离线，探测成功则重新标记为在线。探测反映传输层可达性，不代表内嵌 DSH 应用的 WebSocket 状态。
- **复制访问链接** 只在页面报告复制结果；token 由主进程写入剪贴板，不会出现在状态或持久化状态中。
- 局域网客户端是沿用右侧栏浏览器 guest 策略的隔离窗口：下载和未获允许的页面权限仍会阻止；会话 Cookie 持久化，但仅含 token 的登录链接在客户端退出且会话过期后需要重新输入。
- 关闭局域网页签会保留其名称与地址，并销毁该 guest 视图，**+** 管理页可以重新打开。删除连接还会删除保存的名称与登录种子；不会删除远端 DSH 自己的会话。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
