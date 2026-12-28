# 单 Host 局域网访问实施计划

[English](2026-12-17-single-host-lan-access.md) | 中文

> **面向代理工作者：** 直接执行；每个任务都以针对它的测试或门禁结束。

**目标：** Desktop 本地与局域网客户端使用同一个 DSH Host 的多个监听器，并且每个 home 只有一个写入者租约。

**架构：** `WebServer` 持有可选的明文 HTTP 监听器，它们共享路由与授权。Desktop Host 持有其中一个监听器，并通过私有 Main IPC 通道暴露状态、启用和停用操作。Main 负责防火墙与期望模式编排。`runProfile` 持有按 home 划分的写入者租约。

**技术栈：** TypeScript、Cordis、Node HTTP、Vitest、Electron IPC。

## 任务

- [x] 向 `packages/host/webserver/src/index.ts` 添加 `listenAdditional(host, port)` 和 `boundHosts`；把主监听器的请求与升级处理重构为共享方法；在 `tests/additional-listener.host.spec.ts` 中覆盖共享路由、过滤、关闭隔离和无效地址。
- [x] 让 Connection 信任每个存活的 WebServer 绑定，并在 `allowsRemoteAuthorities` 中跟随实时监听器状态；在 `packages/client/connection/tests/node-half.host.spec.ts` 中覆盖非回环 authority 情形。
- [x] 添加 `apps/desktop-host/src/lan-access.ts`；暴露一个可选的单一监听器，通过 `webserver/entry-url` 获取 token 登录链接，实现幂等启用、停用、失败清理与释放。
- [x] 在 `apps/desktop-host/src/index.ts`、`apps/desktop-host/src/types.ts` 和 `apps/desktop/src/host-process.ts` 中添加 Main 到 Host 的局域网控制 IPC；在 `apps/desktop/tests/host-process.spec.ts` 中覆盖它。
- [x] 把 `apps/desktop/src/lan-service-bridge.ts` 中的子进程编排替换为 Host 控制、防火墙协调、期望状态持久化和异步登录链接查询；在 `apps/desktop/src/main.ts` 中接入 attach/restore/detach；在 `apps/desktop/tests/lan-service-bridge.spec.ts` 中覆盖桥接委托。
- [x] 在 `profile-boot.ts` 中 `composeProfile` 之前添加 `apps/cli/src/home-write-lease.ts`；在关闭时释放；覆盖存活所有者拒绝、陈旧租约接管、释放和格式错误内容。
- [x] 记录新的监听器与信任行为，更新 UI 文案，重新生成 Cordis API 目录，并运行构建、lint 和验证门禁。

## 验收

- 由一个进程同时服务主监听器和局域网监听器；不会启动第二个 DSH 子进程。
- 关闭远程模式时只关闭局域网监听器；Desktop 主 Host 和当前 Session 仍保持存活。
- 局域网登录链接来自 Host token 提供方，不会出现在状态或持久化模式文件中。
- 第二个针对同一 home 运行的 Host 会失败并报告记录的所有者 PID。
