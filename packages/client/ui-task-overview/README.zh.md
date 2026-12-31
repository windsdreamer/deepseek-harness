---
description: "任务总览栏：实时跟踪所有工作区和会话中的每一轮任务，支持搜索、提醒和持久化历史。"
kind: "package-reference"
---

# 任务总览

[English](README.md) | 中文

## 概述

任务总览在导航侧栏与主区域之间增加一个常驻栏。它按会话显示一行，展开后可查看该会话的任务轮次和子对话，并保留已完成、已失败的记录及其完成时间。点击会话行打开对应会话；点击任务行打开会话并滚动到该轮次。标题栏和桌面顶部页签栏显示同一组三个状态灯，任务完成或失败时窗口右下角弹出通知。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发笔记](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

任务总览按会话显示一行，活动会话排在前面，其余按最近活动时间排序。展开会话可查看该会话的任务轮次和子对话；展开子对话可查看其任务轮次。点击会话行切换到该会话。点击标题栏关闭按钮收起总览；左侧栏底部的开关可重新打开。打开状态和拖动后的栏宽在刷新后保留。窗口过窄时该栏隐藏但不改变打开状态，窗口变宽后恢复。

每个任务对应一轮对话。只要会话自身任务或子对话中仍有活动任务，会话行就显示**等待中**或**进行中**；全部结束后显示最新结束任务的结果——仅当该任务失败时显示**失败**，否则显示**已完成**。每个任务保留自己的状态：**进行中**、**等待中**、**已完成**或**失败**。点击任务行打开会话，并在目标会话显示后把会话区滚动到该轮次；该轮次尚未加载时先加载到该轮次历史。

任务行和会话行会用醒目样式提示需要关注的状态：**等待中**（等待审批、确认或回答）使用琥珀色高亮和脉冲；**失败**使用红色高亮和脉冲；刚变为**已完成**的任务绿色闪烁。提醒会一直保留，直到点击对应任务行或会话行；点击会话会清除其子对话的提醒；会话开始新的进行中或等待中任务时，该会话的完成提醒自动取消。已清除的等待/失败提醒记录在浏览器 localStorage 的 `dsh.local-task-overview.ack` 中，重启后不会重复提醒。

在 Windows 上，Desktop 壳还会把未读的完成提醒延伸到窗口之外：窗口未聚焦时，新变为已完成的任务会让任务栏按钮闪烁；只要还存在已完成未读提醒，托盘图标就显示未读标识。窗口获得焦点时停止任务栏闪烁。确认完成提醒，或该会话开始新任务而取消该提醒时，清除托盘标识。失败和等待提醒仍只使用现有的窗口内状态灯和通知。

标题栏中部有三个状态灯：第一个黄色闪烁，表示有任务进行中；第二个绿色常亮，表示有未查看的完成提醒；第三个红色闪烁，表示任务失败或需要用户介入。桌面端存在客户端页签栏时，同一组灯通过 `desktop.tabs.leading` slot 渲染在“当前客户端”和“远程服务”页签左侧。任务变为完成或失败时，窗口右下角弹出全局通知；点击通知打开对应会话并清除该任务提醒。

状态按钮用于筛选会话和任务。搜索框同时支持会话级和任务级的大小写不敏感模糊匹配：会话级匹配会话标题、子对话标题和工作区名称；任务级匹配任务提示词和错误信息。匹配的会话自动展开，只显示命中的任务和子对话分支。会话行的移除按钮只从总览中移除该会话当前记录及其子对话记录，不删除、不归档、不修改真实会话；任务行的移除按钮只移除该轮记录。

<a id="understand-the-implementation"></a>
## 理解实现

Host 部分把已提交的 Session 事件（`turn/start`、首条人类 `user/message`、智能体暂停/恢复、`turn/end` 和 `session/title`）折叠为每轮任务记录，并提供仅 owner 可访问的 `/api/local-task-overview` 状态和移除路由。记录保存在当前 profile 的 `plugin-data/dsh-local-task-overview` 目录。子智能体会话和侧边对话会话也会纳入，并挂到其父会话下；rewind 会话仍作为顶层会话。

Client 部分轮询状态路由，按会话分组任务并维护提醒状态。提醒、通知和三个状态灯共享同一份内存任务快照。打开状态保存在 `dsh.local-task-overview.open`；已清除的等待/失败提醒保存在 `dsh.local-task-overview.ack`。桌面页签栏通过 root 作用域的 `desktop.tabs.leading` 列表 slot 提供左侧扩展位，本包在其中渲染状态灯。在 Windows 上，Client 还通过可选的 `window.dshDesktop.taskAttention` 桥上报未读完成提醒的数量；Desktop 主进程负责任务栏闪烁和托盘未读图标，该桥不持久化状态。

<a id="further-exploration"></a>
## 进一步探索

- [ui-layout](../ui-layout/README.zh.md)——本包使用的 `leftbar` 栏、`shell.overlay` 和布局 API。
- [ui-desktop-tabs](../ui-desktop-tabs/README.zh.md)——桌面客户端页签栏及其 `desktop.tabs.leading` slot。
- [session-query](../../session-query/session-query/README.zh.md)——用于初始化历史记录的 Host 会话列表与读取 API。

<a id="model-experience"></a>
## 模型体验

无；任务总览只在浏览器中读取 Session 事件并展示，不注册工具、提示词段或模型输入。

#### KV 缓存影响

无影响。本包不会构造模型请求，也不会修改提示词。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- 任务记录由 Session 日志派生；移除记录不会删除或归档对应 Session。
- 滚动到轮次需要目标会话的 Chat 视图在屏幕上；不会自动从其他会话视图切换到 Chat。
- 桌面页签栏状态灯依赖随应用发布的 `ui-desktop-tabs` 包声明的 `desktop.tabs.leading` slot。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
