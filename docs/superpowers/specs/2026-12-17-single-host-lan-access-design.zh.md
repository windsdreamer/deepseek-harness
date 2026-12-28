# 单 Host 局域网访问设计

[English](2026-12-17-single-host-lan-access-design.md) | 中文

**状态：** 已接受（2026-12-17）

## 问题

两个共享同一 `DSH_HOME` 的 DSH Host 进程各自在内存中保留一份 `workspace.json`。JSON 存储后端从内存发布整个单元，并假定每个进程只有一个写入者。因此，一个旧的 `dsh_lan` `--profile web` 进程覆盖了 Desktop Host 创建的 Workspace 成员关系。运行中的 Desktop Host 仍显示该 Session，但应用下次重启读取被覆盖的文件时丢失了成员关系。Session 文件、归档和会话历史仍然完好。

## 选定方案

Desktop Host 是 `DSH_HOME` 的唯一所有者。本地与局域网客户端使用这一个 Host 的两个监听器。远程访问不会启动第二个 DSH Host 或 `web` profile。

- `dsh-host-webserver` 增加 `listenAdditional(host, port)` 与 `boundHosts`。附加监听器与主监听器共享路由表、fallback、中间件、升级处理器和认证事件管线。关闭监听器句柄只关闭该监听器及其 socket。
- `dsh-client-connection` 接受匹配任一存活 `boundHosts` 条目的 authority，而不仅是主配置 host。其 `allowsRemoteAuthorities` 视图跟随同一组实时监听器。
- Desktop Host 的一个模块持有可选的单一局域网监听器，并通过私有 Main 到 Host IPC 通道报告 `{ listening, bindIp, port, origin, loginUrl }`。Main 通过状态、启用和停用操作控制它。五秒一次的状态读取绝不离开该通道。
- Desktop Web bundle 中已有的 token 认证通过 `webserver/entry-url` 提供局域网 authority 的登录链接；登录链接只返回给 Main，绝不进入渲染进程状态或持久化文件。
- Desktop 主进程保存期望模式状态，并请求 Host 添加或移除监听器。在 Windows 上，它在启用前通过隐藏辅助进程检查并准备受管入站防火墙规则；在 macOS 上，它不创建防火墙规则，只以只读方式通过 `/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate` 读取系统应用防火墙的全局状态。不支持的平台拒绝远程模式。关闭远程模式不会停止 Host 或 Session。Host 关闭时随进程关闭监听器；保存的启用选择在下一次 Host ready 事件后恢复。
- `runProfile` 在 `.host-writer.lock` 中获取按 home 划分的写入者租约。第二个针对同一 home 运行的 Host 会快速失败并报告持有者 PID。如果记录中的进程已不存在，陈旧租约会被替换；租约内容格式错误会被报告，而不是静默删除。

## 安全与生命周期

- 局域网监听器只接受具体的本机接口地址。通配符和无效字面量会在改动活动监听器之前失败。附加监听器目前只支持明文 HTTP。
- 局域网请求先通过现有的 Host/Origin 围栏，再通过 token 认证提供方。读取主绑定地址的本地专用假设会考虑所有存活监听器。局域网访问不引入第二套认证路径。
- 在 Windows 上，需要新建防火墙规则的启用操作可能在隐藏辅助进程运行时显示 UAC 提示；已有规则会被复用。在 macOS 上，第一次启用可能显示允许传入连接的系统提示，按应用授权保留在系统设置 > 网络 > 防火墙中。状态检查与自动恢复绝不会请求提权。
- Host 释放和监听器替换会关闭所有非主监听器的 socket，包括已经升级的连接；Desktop 主监听器仍可用。

## 已拒绝的替代方案

- 把远程 Host 隔离到独立的 `DSH_HOME` 可以避免损坏，但会失去共享 Session、历史和 workspace 状态，并重复保存 profile 凭据。
- 按记录合并、CRDT 或跨进程数据库事务仍保留多个写入者，并需要为归档、移动和删除定义冲突语义。这些方案改动更大，且不能解决单 Host 生命周期模型的问题。

## 验证

- WebServer 测试覆盖附加监听器上的共享路由，以及主监听器与附加 socket 的独立关闭。
- Connection 测试覆盖接受活动的非回环绑定，并在没有监听器声明该绑定时拒绝它。
- Host 局域网测试覆盖状态、幂等启用、登录链接收集、停用、失败清理与释放。
- Desktop 桥接测试覆盖期望模式持久化、Host 委托、状态排除敏感信息、恢复、Windows 受管防火墙处理、macOS 只读系统防火墙读取，以及不支持平台的拒绝行为。
- CLI 租约测试覆盖存活所有者拒绝、陈旧所有者接管、释放和格式错误租约报告。
