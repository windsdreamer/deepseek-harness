import * as React from 'react'

    const h = React.createElement
    const { useCallback, useEffect, useMemo, useState } = React

    const NS = 'task-overview'
    const PANEL_ID = '@deepseek-ai/dsh-client-ui-task-overview:overview'
    const PANEL_OPEN_KEY = 'dsh.local-task-overview.open'
    const ACK_KEY = 'dsh.local-task-overview.ack'
    const API_STATE = '/api/local-task-overview/state'
    const API_REMOVE = '/api/local-task-overview/remove'
    const API_REMOVE_SESSION = '/api/local-task-overview/remove-session'
    const POLL_MS = 1500
    const FILTERS = ['all', 'running', 'waiting', 'completed', 'failed']
    const REASONS = new Set(['completed', 'error', 'aborted', 'blocked', 'max-tokens', 'interrupted', 'forked'])
    const CHILD_ORIGINS = new Set(['subagent', 'side'])

    const zh = {
      'panel': '任务总览',
      'panel.toggle': '任务总览',
      'panel.close': '关闭任务总览',
      'panel.open': '打开任务总览',
      'title': '任务总览',
      'status.all': '全部',
      'status.running': '进行中',
      'status.waiting': '等待中',
      'status.completed': '已完成',
      'status.failed': '失败',
      'filter.label': '按状态筛选',
      'list.label': '任务列表',
      'search.label': '搜索会话',
      'search.placeholder': '搜索会话、任务或工作区…',
      'search.clear': '清除搜索',
      'search.empty': '没有匹配的会话',
      'lights.label': '任务状态指示灯',
      'lights.running': '有任务进行中',
      'lights.runningIdle': '没有正在运行的任务',
      'lights.completed': '有任务已完成，等待查看',
      'lights.completedIdle': '没有新的已完成任务',
      'lights.failed': '有任务出错',
      'lights.waiting': '有任务需要介入',
      'lights.attentionIdle': '没有出错或需要介入的任务',
      'toasts.label': '任务通知',
      'toast.completed': '任务已完成：{title}',
      'toast.failed': '任务出错：{title}',
      'toast.dismiss': '关闭通知',
      'loading': '正在加载任务…',
      'loadError': '无法加载任务记录。',
      'refreshError': '刷新任务失败，正在重试…',
      'retry': '重试',
      'empty.title': '暂无任务',
      'empty.hint': '在任意工作区开始一个会话，任务会实时出现在这里。',
      'emptyFilter': '没有符合筛选条件的任务',
      'removeError': '无法从列表中移除该记录，请重试。',
      'openError': '无法打开该会话，它可能已被删除。',
      'task.untitled': '未命名任务',
      'task.removeNamed': '移除任务“{title}”',
      'task.workspaceUnknown': '未分组工作区',
      'task.startedAt': '开始于 {time}',
      'task.completedAt': '完成于 {time}',
      'task.endedAt': '结束于 {time}',
      'task.reason': '结束原因：{reason}',
      'task.waitingDetail': '等待审批或回答',
      'task.error': '错误：{message}',
      'session.untitled': '未命名会话',
      'session.expand': '展开会话',
      'session.collapse': '收起会话',
      'session.tasks': '本会话任务',
      'session.children': '子对话',
      'session.taskCount': '{count} 个任务',
      'session.childCount': '{count} 个子对话',
      'session.removeNamed': '从任务总览移除会话“{title}”',
      'reason.completed': '正常完成',
      'reason.error': '执行出错',
      'reason.aborted': '已取消',
      'reason.blocked': '已阻塞',
      'reason.max-tokens': '达到输出上限',
      'reason.interrupted': '已中断',
      'reason.forked': '分叉结束',
      'time.locale': 'zh-CN',
    }

    const en = {
      'panel': 'Task overview',
      'panel.toggle': 'Task overview',
      'panel.close': 'Close task overview',
      'panel.open': 'Open task overview',
      'title': 'Task overview',
      'status.all': 'All',
      'status.running': 'In progress',
      'status.waiting': 'Waiting',
      'status.completed': 'Completed',
      'status.failed': 'Failed',
      'filter.label': 'Filter by status',
      'list.label': 'Task list',
      'search.label': 'Search sessions',
      'search.placeholder': 'Search sessions, tasks, or workspaces…',
      'search.clear': 'Clear search',
      'search.empty': 'No matching sessions',
      'lights.label': 'Task status lights',
      'lights.running': 'A task is in progress',
      'lights.runningIdle': 'No task is running',
      'lights.completed': 'A completed task is waiting to be viewed',
      'lights.completedIdle': 'No new completed tasks',
      'lights.failed': 'A task failed',
      'lights.waiting': 'A task needs attention',
      'lights.attentionIdle': 'No failed or attention tasks',
      'toasts.label': 'Task notifications',
      'toast.completed': 'Task completed: {title}',
      'toast.failed': 'Task failed: {title}',
      'toast.dismiss': 'Dismiss notification',
      'loading': 'Loading tasks…',
      'loadError': 'Could not load task records.',
      'refreshError': 'Could not refresh tasks. Trying again…',
      'retry': 'Retry',
      'empty.title': 'No tasks yet',
      'empty.hint': 'Start a conversation in any workspace and its tasks appear here in real time.',
      'emptyFilter': 'No tasks match this filter',
      'removeError': 'Could not remove that record from the list. Try again.',
      'openError': 'Could not open that session. It may have been deleted.',
      'task.untitled': 'Untitled task',
      'task.removeNamed': 'Remove task “{title}”',
      'task.workspaceUnknown': 'No workspace',
      'task.startedAt': 'Started {time}',
      'task.completedAt': 'Completed {time}',
      'task.endedAt': 'Ended {time}',
      'task.reason': 'Ended: {reason}',
      'task.waitingDetail': 'Waiting for an approval or an answer',
      'task.error': 'Error: {message}',
      'session.untitled': 'Untitled session',
      'session.expand': 'Expand session',
      'session.collapse': 'Collapse session',
      'session.tasks': 'Tasks in this session',
      'session.children': 'Sub-conversations',
      'session.taskCount': 'Tasks: {count}',
      'session.childCount': 'Sub-conversations: {count}',
      'session.removeNamed': 'Remove session “{title}” from task overview',
      'reason.completed': 'Finished normally',
      'reason.error': 'Execution error',
      'reason.aborted': 'Cancelled',
      'reason.blocked': 'Blocked',
      'reason.max-tokens': 'Output limit reached',
      'reason.interrupted': 'Interrupted',
      'reason.forked': 'Ended by fork',
      'time.locale': 'en-US',
    }

    const CSS = `
.lto-panel {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 20px;
}
.lto-panelHeader {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: start;
  column-gap: 8px;
  padding: 12px 10px 8px 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3);
}
.lto-panelBody {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
  padding: 12px;
  box-sizing: border-box;
}
.lto-headingText {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.lto-title {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
}
.lto-lights {
  grid-column: 2;
  justify-self: center;
  align-self: center;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 2px;
}
.lto-light {
  box-sizing: border-box;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l2);
}
.lto-lightRunning { color: var(--dsw-alias-state-warn-primary); }
.lto-lightCompleted { color: var(--dsw-alias-state-success-primary); }
.lto-lightError { color: var(--dsw-alias-state-error-primary); }
.lto-lightOn {
  background: currentColor;
  box-shadow:
    0 0 0 1px color-mix(in srgb, currentColor 45%, transparent),
    0 0 7px 2px color-mix(in srgb, currentColor 50%, transparent);
}
.lto-lightBlink {
  animation: lto-light-blink 1.1s ease-in-out infinite;
}
@keyframes lto-light-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
.lto-close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  justify-self: end;
  align-self: start;
  width: 28px;
  height: 28px;
  margin: -2px -2px 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.lto-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md);
  border: 0.5px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.lto-bannerError {
  border: 1px solid var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
}
.lto-button {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
.lto-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}
.lto-searchRow {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}
.lto-searchInput {
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  height: 32px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  appearance: none;
}
.lto-searchInput::placeholder {
  color: var(--dsw-alias-label-tertiary);
}
.lto-searchInput::-webkit-search-cancel-button {
  display: none;
}
.lto-searchClear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.lto-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
.lto-filterCount {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}
.lto-filter[aria-pressed='true'] {
  border-color: var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.lto-filter[aria-pressed='true'] .lto-filterCount {
  color: var(--dsw-alias-label-primary);
}
.lto-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lto-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
}
.lto-sessionList {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.lto-sessionRow {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
}
.lto-sessionRow > .lto-remove {
  margin-right: 4px;
}
.lto-expand {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.lto-sessionMain {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px 8px 10px 2px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.lto-sessionBody {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 6px 0 4px 14px;
  padding-left: 10px;
  border-left: 0.5px solid var(--dsw-alias-border-l2);
}
.lto-sectionLabel {
  padding: 2px 2px 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
}
.lto-rowMain {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 12px 8px 12px 14px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.lto-iconColumn {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 20px;
}
.lto-statusIcon {
  display: inline-flex;
  width: 16px;
  height: 16px;
}
.lto-status-running {
  color: var(--dsw-alias-brand-primary);
}
.lto-status-waiting {
  color: var(--dsw-alias-state-warn-primary);
}
.lto-status-completed {
  color: var(--dsw-alias-state-success-primary);
}
.lto-status-failed {
  color: var(--dsw-alias-state-error-primary);
}
.lto-statusGlyphRunning svg {
  transform-origin: center;
  animation: lto-spin 1.8s linear infinite;
}
.lto-rowBody {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.lto-rowTitle {
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.lto-rowMeta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.lto-metaItem {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lto-rowDetail {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.lto-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, currentColor 12%, transparent);
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  white-space: nowrap;
}
.lto-rowTrailing {
  flex: none;
  display: flex;
  align-items: center;
  padding: 0 4px 0 0;
}
.lto-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.lto-remove:disabled {
  opacity: 0.5;
  cursor: default;
}
.lto-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 64px 16px;
  text-align: center;
}
.lto-stateGlyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-secondary);
}
.lto-stateTitle {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 15px;
  line-height: 22px;
  font-weight: 500;
}
.lto-stateText {
  max-width: 420px;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.lto-loadingRow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.lto-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-label-secondary);
  border-radius: 50%;
  corner-shape: round;
  animation: lto-spin 0.9s linear infinite;
}
@keyframes lto-spin {
  to { transform: rotate(360deg); }
}
.lto-footerButton {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: calc(100% + 4px);
  height: 42px;
  margin: 0 -2px;
  padding: 0 10px 0 8px;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 14px;
  cursor: pointer;
  overflow: hidden;
}
.lto-footerButtonRail {
  justify-content: center;
  width: 36px;
  height: 36px;
  margin: 0;
  padding: 0;
  border-radius: 50%;
  corner-shape: round;
}
.lto-footerLabel {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lto-toasts {
  position: absolute;
  right: 16px;
  bottom: 16px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}
.lto-toast {
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-left: 3px solid var(--lto-toast-accent);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-base);
  box-shadow: var(--dsw-elevation-prominent);
  color: var(--dsw-alias-label-primary);
  animation: lto-toast-in 180ms ease-out;
}
.lto-toastCompleted { --lto-toast-accent: var(--dsw-alias-state-success-primary); }
.lto-toastFailed { --lto-toast-accent: var(--dsw-alias-state-error-primary); }
.lto-toastMain {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 10px 4px 10px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.lto-toastBody {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.lto-toastTitle {
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.lto-toastMeta {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 16px;
  overflow-wrap: anywhere;
}
.lto-toastClose {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 4px 6px 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
@keyframes lto-toast-in {
  from { transform: translateY(8px); opacity: 0; }
  to { transform: none; opacity: 1; }
}
.lto-footerButton[aria-pressed='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
}
.lto-button:focus-visible,
.lto-filter:focus-visible,
.lto-rowMain:focus-visible,
.lto-remove:focus-visible,
.lto-close:focus-visible,
.lto-footerButton:focus-visible,
.lto-expand:focus-visible,
.lto-sessionMain:focus-visible,
.lto-searchInput:focus-visible,
.lto-searchClear:focus-visible,
.lto-toastMain:focus-visible,
.lto-toastClose:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
@media (hover: hover) {
  .lto-button:hover,
  .lto-filter:hover,
  .lto-remove:hover,
  .lto-close:hover,
  .lto-expand:hover,
  .lto-searchClear:hover,
  .lto-toastClose:hover {
    background: var(--dsw-alias-bg-layer-2);
    color: var(--dsw-alias-label-primary);
  }
  .lto-footerButton:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
  .lto-row:hover,
  .lto-sessionRow:hover {
    background: var(--dsw-alias-bg-layer-2);
  }
  .lto-remove:hover {
    color: var(--dsw-alias-state-error-primary);
  }
}
.lto-stateWaiting {
  --lto-state-accent: var(--dsw-alias-state-warn-primary);
}
.lto-stateFailed {
  --lto-state-accent: var(--dsw-alias-state-error-primary);
}
.lto-stateCompletedNew {
  --lto-state-accent: var(--dsw-alias-state-success-primary);
}
.lto-row.lto-stateWaiting,
.lto-sessionRow.lto-stateWaiting,
.lto-row.lto-stateFailed,
.lto-sessionRow.lto-stateFailed,
.lto-row.lto-stateCompletedNew,
.lto-sessionRow.lto-stateCompletedNew {
  border-color: var(--lto-state-accent);
  background: color-mix(in srgb, var(--lto-state-accent) 10%, var(--dsw-alias-bg-layer-1));
  box-shadow: inset 2px 0 0 var(--lto-state-accent);
}
.lto-row.lto-stateWaiting,
.lto-sessionRow.lto-stateWaiting,
.lto-row.lto-stateFailed,
.lto-sessionRow.lto-stateFailed {
  animation: lto-attention-pulse 1.6s ease-in-out infinite;
}
.lto-row.lto-stateCompletedNew,
.lto-sessionRow.lto-stateCompletedNew {
  animation: lto-complete-flash 1.4s ease-out 2;
}
@keyframes lto-attention-pulse {
  0%, 100% { box-shadow: inset 2px 0 0 var(--lto-state-accent), 0 0 0 0 transparent; }
  50% { box-shadow: inset 2px 0 0 var(--lto-state-accent), 0 0 0 2px color-mix(in srgb, var(--lto-state-accent) 28%, transparent); }
}
@keyframes lto-complete-flash {
  0% { box-shadow: inset 2px 0 0 var(--lto-state-accent), 0 0 0 4px color-mix(in srgb, var(--lto-state-accent) 30%, transparent); }
  100% { box-shadow: inset 2px 0 0 var(--lto-state-accent), 0 0 0 0 transparent; }
}
@media (max-width: 767px) {
  .lto-rowMain {
    padding: 10px 4px 10px 10px;
  }
  .lto-rowTrailing {
    padding-right: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lto-spinner,
  .lto-statusGlyphRunning svg,
  .lto-row.lto-stateWaiting,
  .lto-sessionRow.lto-stateWaiting,
  .lto-row.lto-stateFailed,
  .lto-sessionRow.lto-stateFailed,
  .lto-row.lto-stateCompletedNew,
  .lto-sessionRow.lto-stateCompletedNew,
  .lto-lightBlink,
  .lto-toast {
    animation: none;
  }
}
`

    function OverviewIcon({ size }) {
      const edge = typeof size === 'number' && size > 0 ? size : 18
      return h('svg', {
        viewBox: '0 0 24 24', width: edge, height: edge, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
        style: { display: 'block' },
      },
      h('circle', { cx: '5.2', cy: '6.5', r: '1.5', fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: '5.2', cy: '12', r: '1.5', fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: '5.2', cy: '17.5', r: '1.5', fill: 'currentColor', stroke: 'none' }),
      h('path', { d: 'M10 6.5h9M10 12h7M10 17.5h9' }))
    }

    function StatusIcon({ status }) {
      const running = status === 'running'
      return h('span', {
        className: 'lto-statusIcon lto-status-' + status + (running ? ' lto-statusGlyphRunning' : ''),
        'aria-hidden': true,
      }, h('svg', {
        viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }, status === 'running'
        ? h('path', { d: 'M8 2.5a5.5 5.5 0 1 1-5.2 7.3' })
        : status === 'waiting'
          ? [h('circle', { key: 'c', cx: 8, cy: 8, r: 5.5 }), h('path', { key: 'p', d: 'M8 4.8V8l2.2 1.4' })]
          : status === 'completed'
            ? [h('circle', { key: 'c', cx: 8, cy: 8, r: 5.5 }), h('path', { key: 'p', d: 'M5.2 8.2l1.9 1.9 3.7-3.9' })]
            : [h('circle', { key: 'c', cx: 8, cy: 8, r: 5.5 }), h('path', { key: 'p', d: 'M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6' })]))
    }

    function TrashIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M3 4.5h10M6.2 4.5V3.2h3.6v1.3M4.4 4.5l.5 8.1h6.2l.5-8.1M6.8 7v3.4M9.2 7v3.4' }))
    }

    function CloseIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'M4 4l8 8M12 4l-8 8' }))
    }

    function ChevronIcon({ expanded }) {
      return h('svg', {
        viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }, h('path', { d: expanded ? 'M3.5 6l4.5 4.5L12.5 6' : 'M6 3.5l4.5 4.5L6 12.5' }))
    }

    function isChildInfo(info) {
      return info.parentSessionId !== null && CHILD_ORIGINS.has(info.origin)
    }

    function isActiveTask(task) {
      return task.status === 'running' || task.status === 'waiting'
    }

    function compareTasks(left, right) {
      const leftActive = isActiveTask(left)
      const rightActive = isActiveTask(right)
      if (leftActive !== rightActive) return leftActive ? -1 : 1
      if (leftActive) {
        if (left.status !== right.status) return left.status === 'running' ? -1 : 1
        return (right.createdAt ?? 0) - (left.createdAt ?? 0)
      }
      return ((right.completedAt ?? right.updatedAt) ?? 0) - ((left.completedAt ?? left.updatedAt) ?? 0)
    }

    function collectInfoTasks(info) {
      const tasks = [...info.tasks]
      for (const child of info.children) tasks.push(...collectInfoTasks(child))
      return tasks
    }

    function aggregateStatus(tasks) {
      let waiting = false
      let running = false
      for (const task of tasks) {
        if (task.status === 'waiting') waiting = true
        else if (task.status === 'running') running = true
      }
      if (waiting) return 'waiting'
      if (running) return 'running'
      // Ignore an older failure after a newer task has settled the session.
      let latest = null
      let latestAt = -Infinity
      for (const task of tasks) {
        const at = task.completedAt ?? task.updatedAt ?? 0
        if (at > latestAt) {
          latest = task
          latestAt = at
        }
      }
      return latest?.status === 'failed' ? 'failed' : 'completed'
    }

    function compareInfo(left, right) {
      const leftStatus = aggregateStatus(collectInfoTasks(left))
      const rightStatus = aggregateStatus(collectInfoTasks(right))
      const leftActive = leftStatus === 'running' || leftStatus === 'waiting'
      const rightActive = rightStatus === 'running' || rightStatus === 'waiting'
      if (leftActive !== rightActive) return leftActive ? -1 : 1
      const leftTasks = collectInfoTasks(left)
      const rightTasks = collectInfoTasks(right)
      const leftTime = Math.max(0, ...leftTasks.map(task => task.completedAt ?? task.updatedAt ?? 0))
      const rightTime = Math.max(0, ...rightTasks.map(task => task.completedAt ?? task.updatedAt ?? 0))
      return rightTime - leftTime
    }

    function groupTasks(tasks) {
      const infos = new Map()
      for (const task of tasks) {
        if (task === null || typeof task !== 'object' || typeof task.sessionId !== 'string' || task.sessionId.length === 0) continue
        let info = infos.get(task.sessionId)
        if (info === undefined) {
          info = {
            id: task.sessionId,
            title: typeof task.sessionTitle === 'string' && task.sessionTitle.length > 0 ? task.sessionTitle : null,
            workspaceTitle: typeof task.workspaceTitle === 'string' && task.workspaceTitle.length > 0 ? task.workspaceTitle : null,
            parentSessionId: typeof task.parentSessionId === 'string' && task.parentSessionId.length > 0 ? task.parentSessionId : null,
            parentSessionTitle: typeof task.parentSessionTitle === 'string' && task.parentSessionTitle.length > 0 ? task.parentSessionTitle : null,
            origin: typeof task.origin === 'string' && task.origin.length > 0 ? task.origin : null,
            tasks: [],
            children: [],
          }
          infos.set(task.sessionId, info)
        }
        info.tasks.push(task)
        if (info.workspaceTitle === null && typeof task.workspaceTitle === 'string' && task.workspaceTitle.length > 0) {
          info.workspaceTitle = task.workspaceTitle
        }
      }
      for (const info of infos.values()) info.tasks.sort(compareTasks)
      for (const info of [...infos.values()]) {
        if (!isChildInfo(info)) continue
        if (info.parentSessionId === info.id) {
          info.parentSessionId = null
          continue
        }
        if (infos.has(info.parentSessionId)) continue
        const synthetic = {
          id: info.parentSessionId,
          title: info.parentSessionTitle,
          workspaceTitle: info.workspaceTitle,
          parentSessionId: null,
          parentSessionTitle: null,
          origin: null,
          tasks: [],
          children: [],
        }
        infos.set(synthetic.id, synthetic)
      }
      const roots = []
      for (const info of infos.values()) {
        const parent = isChildInfo(info) ? infos.get(info.parentSessionId) : undefined
        if (parent !== undefined && parent !== info) parent.children.push(info)
        else roots.push(info)
      }
      for (const info of infos.values()) info.children.sort(compareInfo)
      roots.sort(compareInfo)
      return roots
    }

    function sessionSubtreeIds(tasks, rootId) {
      const children = new Map()
      for (const task of tasks) {
        if (!CHILD_ORIGINS.has(task.origin)) continue
        if (typeof task.parentSessionId !== 'string' || task.parentSessionId.length === 0) continue
        if (!children.has(task.parentSessionId)) children.set(task.parentSessionId, new Set())
        children.get(task.parentSessionId).add(task.sessionId)
      }
      const ids = new Set([rootId])
      const queue = [rootId]
      while (queue.length > 0) {
        const parent = queue.shift()
        for (const child of children.get(parent) ?? []) {
          if (ids.has(child)) continue
          ids.add(child)
          queue.push(child)
        }
      }
      return ids
    }

    function normalizeSearchText(value) {
      if (typeof value !== 'string' || value.length === 0) return ''
      return value.normalize('NFKD').replace(/[\u0300-\u036f]/gu, '').toLocaleLowerCase()
    }

    function searchTermsOf(query) {
      const normalized = normalizeSearchText(query).trim()
      return normalized.length === 0 ? [] : normalized.split(/\s+/u)
    }

    function fuzzyTermMatches(haystack, term) {
      if (haystack.includes(term)) return true
      let index = 0
      for (const char of term) {
        index = haystack.indexOf(char, index)
        if (index === -1) return false
        index += char.length
      }
      return true
    }

    function textFieldsMatch(fields, terms) {
      const normalized = fields
        .filter(field => typeof field === 'string' && field.length > 0)
        .map(normalizeSearchText)
      return normalized.length > 0 && terms.every(term => normalized.some(field => fuzzyTermMatches(field, term)))
    }

    function taskMatchesSearch(task, terms) {
      return textFieldsMatch([task.title, task.error], terms)
    }

    function sessionMatchesSearch(info, terms) {
      return textFieldsMatch([info.title, info.workspaceTitle], terms)
    }

    function filterInfoForSearch(info, terms) {
      const selfMatch = sessionMatchesSearch(info, terms)
      const tasks = info.tasks.filter(task => taskMatchesSearch(task, terms))
      const children = info.children
        .map(child => filterInfoForSearch(child, terms))
        .filter(child => child !== null)
      if (!selfMatch && tasks.length === 0 && children.length === 0) return null
      return { ...info, tasks, children, summaryTasks: collectInfoTasks(info) }
    }

    function sessionTitleOf(info, t) {
      if (info.title !== null) return info.title
      const own = info.tasks.find(task => typeof task.title === 'string' && task.title.length > 0)
      if (own !== undefined) return own.title
      const pending = [...info.children]
      while (pending.length > 0) {
        const child = pending.shift()
        if (child.title !== null) return child.title
        const nested = child.tasks.find(task => typeof task.title === 'string' && task.title.length > 0)
        if (nested !== undefined) return nested.title
        pending.push(...child.children)
      }
      return t('session.untitled')
    }

    function formatTime(ms, t) {
      const date = new Date(ms)
      if (Number.isNaN(date.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(t('time.locale'), {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    function reasonText(reason, t) {
      if (typeof reason !== 'string' || !REASONS.has(reason)) return null
      return t('reason.' + reason)
    }

    function TaskRow({ task, removing, removeDisabled, alert, onOpen, onRemove, t }) {
      const title = task.title && task.title.length > 0
        ? task.title
        : task.sessionTitle && task.sessionTitle.length > 0
          ? task.sessionTitle
          : t('task.untitled')
      const workspace = task.workspaceTitle && task.workspaceTitle.length > 0
        ? task.workspaceTitle
        : t('task.workspaceUnknown')
      const time = task.status === 'completed'
        ? t('task.completedAt', { time: formatTime(task.completedAt ?? task.updatedAt, t) })
        : task.status === 'failed'
          ? t('task.endedAt', { time: formatTime(task.completedAt ?? task.updatedAt, t) })
          : t('task.startedAt', { time: formatTime(task.createdAt, t) })
      let detail = null
      if (task.status === 'waiting') {
        detail = t('task.waitingDetail')
      } else if (task.status === 'failed') {
        const reason = reasonText(task.reason, t)
        if (task.error && task.error.length > 0) detail = t('task.error', { message: task.error })
        else if (reason) detail = t('task.reason', { reason })
      } else if (task.status === 'completed' && task.reason && task.reason !== 'completed') {
        const reason = reasonText(task.reason, t)
        if (reason) detail = t('task.reason', { reason })
      }
      const metaItems = [workspace]
      if (task.sessionTitle && task.sessionTitle.length > 0 && task.sessionTitle !== title) {
        metaItems.push(task.sessionTitle)
      }
      metaItems.push(time)
      const stateClass = alert === 'waiting'
        ? ' lto-stateWaiting'
        : alert === 'failed'
          ? ' lto-stateFailed'
          : alert === 'completed'
            ? ' lto-stateCompletedNew'
            : ''
      return h('li', { className: 'lto-row' + stateClass },
        h('button', {
          type: 'button', className: 'lto-rowMain',
          onClick: () => { onOpen(task.sessionId, task.id, task.turn) },
        },
          h('span', { className: 'lto-iconColumn' }, h(StatusIcon, { status: task.status })),
          h('span', { className: 'lto-rowBody' },
            h('span', { className: 'lto-rowTitle' }, title),
            h('span', { className: 'lto-rowMeta' },
              metaItems.map((item, index) => h('span', { key: index, className: 'lto-metaItem' }, item))),
            detail ? h('span', { className: 'lto-rowDetail' }, detail) : null),
          h('span', { className: 'lto-pill lto-status-' + task.status }, t('status.' + task.status))),
        h('span', { className: 'lto-rowTrailing' },
          h('button', {
            type: 'button', className: 'lto-remove',
            'aria-label': t('task.removeNamed', { title }),
            title: t('task.removeNamed', { title }),
            disabled: removeDisabled,
            'aria-busy': removing ? 'true' : undefined,
            onClick: () => { onRemove(task.id) },
          }, removing ? h('span', { className: 'lto-spinner', 'aria-hidden': true }) : h(TrashIcon))))
    }

    function SessionGroup(props) {
      const { info, depth, expandedIds, searchActive, alerts, onToggle, onOpen, onRemove, onRemoveSession, removingId, removingSessionId, t } = props
      const allTasks = info.summaryTasks ?? collectInfoTasks(info)
      const status = aggregateStatus(allTasks)
      const alertKinds = new Set(allTasks.map(task => alerts.get(task.id)).filter(Boolean))
      const stateClass = alertKinds.has('waiting')
        ? ' lto-stateWaiting'
        : alertKinds.has('failed')
          ? ' lto-stateFailed'
          : alertKinds.has('completed')
            ? ' lto-stateCompletedNew'
            : ''
      const expanded = searchActive || expandedIds.has(info.id)
      const metaItems = []
      if (info.workspaceTitle !== null) metaItems.push(info.workspaceTitle)
      metaItems.push(t('session.taskCount', { count: info.summaryTasks === undefined ? allTasks.length : info.tasks.length }))
      if (info.children.length > 0) metaItems.push(t('session.childCount', { count: info.children.length }))
      const body = []
      if (info.children.length > 0) {
        body.push(h('div', { key: 'children-label', className: 'lto-sectionLabel' }, t('session.children')))
        body.push(h('ul', { key: 'children', className: 'lto-sessionList' },
          info.children.map(child => h(SessionGroup, {
            key: child.id, info: child, depth: depth + 1, expandedIds, searchActive, alerts, onToggle, onOpen, onRemove, onRemoveSession,
            removingId, removingSessionId, t,
          }))))
      }
      if (info.tasks.length > 0) {
        body.push(h('div', { key: 'tasks-label', className: 'lto-sectionLabel' }, t('session.tasks')))
        body.push(h('ul', { key: 'tasks', className: 'lto-list' },
          info.tasks.map(task => h(TaskRow, {
            key: task.id, task, t,
            removing: removingId === task.id,
            removeDisabled: removingId !== null || removingSessionId !== null,
            alert: alerts.get(task.id) ?? null,
            onOpen, onRemove,
          }))))
      }
      const label = expanded ? t('session.collapse') : t('session.expand')
      const sessionTitle = sessionTitleOf(info, t)
      const removeLabel = t('session.removeNamed', { title: sessionTitle })
      return h('li', { className: 'lto-session' + (depth > 0 ? ' lto-sessionChild' : '') },
        h('div', { className: 'lto-sessionRow' + stateClass },
          h('button', {
            type: 'button', className: 'lto-expand',
            'aria-expanded': expanded ? 'true' : 'false',
            'aria-label': label, title: label,
            onClick: () => { onToggle(info.id) },
          }, h(ChevronIcon, { expanded })),
          h('button', { type: 'button', className: 'lto-sessionMain', onClick: () => { onOpen(info.id) } },
            h('span', { className: 'lto-iconColumn' }, h(StatusIcon, { status })),
            h('span', { className: 'lto-rowBody' },
              h('span', { className: 'lto-rowTitle' }, sessionTitle),
              h('span', { className: 'lto-rowMeta' },
                metaItems.map((item, index) => h('span', { key: index, className: 'lto-metaItem' }, item)))),
            h('span', { className: 'lto-pill lto-status-' + status }, t('status.' + status))),
          h('button', {
            type: 'button', className: 'lto-remove',
            'aria-label': removeLabel, title: removeLabel,
            disabled: removingId !== null || removingSessionId !== null,
            'aria-busy': removingSessionId === info.id ? 'true' : undefined,
            onClick: () => { onRemoveSession(info.id) },
          }, removingSessionId === info.id ? h('span', { className: 'lto-spinner', 'aria-hidden': true }) : h(TrashIcon))),
        expanded && body.length > 0 ? h('div', { className: 'lto-sessionBody' }, body) : null)
    }

    function TaskStatusLights({ tasks, alerts, t }) {
      const hasRunning = tasks.some(task => task.status === 'running')
      let hasCompletedAlert = false
      let hasFailedAlert = false
      let hasWaitingAlert = false
      for (const kind of alerts.values()) {
        if (kind === 'completed') hasCompletedAlert = true
        else if (kind === 'failed') hasFailedAlert = true
        else if (kind === 'waiting') hasWaitingAlert = true
      }
      const attentionOn = hasFailedAlert || hasWaitingAlert
      const attentionTitle = hasFailedAlert
        ? t('lights.failed')
        : hasWaitingAlert ? t('lights.waiting') : t('lights.attentionIdle')
      return h('div', { className: 'lto-lights', role: 'group', 'aria-label': t('lights.label') },
          h('span', {
            className: 'lto-light lto-lightRunning' + (hasRunning ? ' lto-lightOn lto-lightBlink' : ''),
            role: 'img',
            'aria-label': t(hasRunning ? 'lights.running' : 'lights.runningIdle'),
            title: t(hasRunning ? 'lights.running' : 'lights.runningIdle'),
          }),
          h('span', {
            className: 'lto-light lto-lightCompleted' + (hasCompletedAlert ? ' lto-lightOn' : ''),
            role: 'img',
            'aria-label': t(hasCompletedAlert ? 'lights.completed' : 'lights.completedIdle'),
            title: t(hasCompletedAlert ? 'lights.completed' : 'lights.completedIdle'),
          }),
          h('span', {
            className: 'lto-light'
              + (attentionOn ? ' lto-lightError lto-lightOn lto-lightBlink' : ''),
            role: 'img',
            'aria-label': attentionTitle,
            title: attentionTitle,
          }))
    }

    function TaskTabLights(props) {
      const { useTaskState, t } = props
      const state = useTaskState(value => value)
      return h(React.Fragment, null,
        h('style', null, CSS),
        h(TaskStatusLights, { tasks: state.tasks, alerts: state.alerts, t }))
    }

    function ToastStack(props) {
      const { useToasts, dismissToast, openToast, t } = props
      const toasts = useToasts(value => value)
      if (toasts.length === 0) return null
      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { className: 'lto-toasts', role: 'region', 'aria-label': t('toasts.label') },
          toasts.map((toast) => {
            const title = toast.title && toast.title.length > 0
              ? toast.title
              : toast.sessionTitle && toast.sessionTitle.length > 0
                ? toast.sessionTitle
                : t('task.untitled')
            const message = toast.kind === 'failed'
              ? t('toast.failed', { title })
              : t('toast.completed', { title })
            const meta = [toast.sessionTitle, toast.workspaceTitle]
              .filter((value, index, array) => typeof value === 'string' && value.length > 0 && value !== title && array.indexOf(value) === index)
              .join(' · ')
            return h('div', {
              key: toast.id,
              className: 'lto-toast ' + (toast.kind === 'failed' ? 'lto-toastFailed' : 'lto-toastCompleted'),
              role: 'status',
            },
            h('button', {
              type: 'button', className: 'lto-toastMain',
              onClick: () => { openToast(toast) },
            },
            h('span', { className: 'lto-iconColumn' }, h(StatusIcon, { status: toast.kind })),
            h('span', { className: 'lto-toastBody' },
              h('span', { className: 'lto-toastTitle' }, message),
              meta.length > 0 ? h('span', { className: 'lto-toastMeta' }, meta) : null)),
            h('button', {
              type: 'button', className: 'lto-toastClose',
              'aria-label': t('toast.dismiss'), title: t('toast.dismiss'),
              onClick: () => { dismissToast(toast.id) },
            }, h(CloseIcon)))
          })))
    }

    function TaskOverviewPage(props) {
      const { removeTask, removeSession, openSession, revealTurn, acknowledgeAlerts, retryTasks, closePanel, useOpen, useTaskState, t } = props
      const open = useOpen(value => value)
      const taskState = useTaskState(value => value)
      const { tasks, phase, alerts, refreshFailed } = taskState
      const [filter, setFilter] = useState('all')
      const [query, setQuery] = useState('')
      const [removingId, setRemovingId] = useState(null)
      const [removingSessionId, setRemovingSessionId] = useState(null)
      const [removeError, setRemoveError] = useState(false)
      const [openError, setOpenError] = useState(false)
      const [expandedIds, setExpandedIds] = useState(() => new Set())
      const [pendingReveal, setPendingReveal] = useState(null)

      const retry = retryTasks

      const handleRemove = useCallback(async (id) => {
        if (removingId !== null || removingSessionId !== null) return
        setRemovingId(id)
        setRemoveError(false)
        try {
          await removeTask(id)
          setRemoveError(false)
        } catch {
          setRemoveError(true)
        } finally {
          setRemovingId(null)
        }
      }, [removeTask, removingId, removingSessionId])

      const handleRemoveSession = useCallback(async (sessionId) => {
        if (removingId !== null || removingSessionId !== null) return
        setRemovingSessionId(sessionId)
        setRemoveError(false)
        try {
          await removeSession(sessionId)
          setRemoveError(false)
        } catch {
          setRemoveError(true)
        } finally {
          setRemovingSessionId(null)
        }
      }, [removeSession, removingId, removingSessionId])

      const handleOpen = useCallback((sessionId, taskId, turn) => {
        setOpenError(false)
        if (openSession(sessionId) === false) {
          setOpenError(true)
          return
        }
        acknowledgeAlerts(sessionId, taskId)
        if (Number.isFinite(turn) && turn >= 0) {
          setPendingReveal({ sessionId, turn: Math.trunc(turn) })
        }
      }, [openSession, acknowledgeAlerts])

      useEffect(() => {
        if (pendingReveal === null) return
        let cancelled = false
        let timer = null
        let attempts = 0
        const attempt = () => {
          if (cancelled) return
          if (revealTurn(pendingReveal.sessionId, pendingReveal.turn)) {
            setPendingReveal(current => current === pendingReveal ? null : current)
            return
          }
          attempts += 1
          if (attempts >= 120) {
            setPendingReveal(current => current === pendingReveal ? null : current)
            return
          }
          timer = setTimeout(attempt, 150)
        }
        attempt()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [pendingReveal, revealTurn])

      const toggleExpanded = useCallback((id) => {
        setExpandedIds((previous) => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      const counts = useMemo(() => {
        const next = { all: tasks.length, running: 0, waiting: 0, completed: 0, failed: 0 }
        for (const task of tasks) {
          if (task.status === 'running' || task.status === 'waiting' || task.status === 'completed' || task.status === 'failed') {
            next[task.status] += 1
          }
        }
        return next
      }, [tasks])

      const visible = useMemo(() => (
        filter === 'all' ? tasks : tasks.filter(task => task.status === filter)
      ), [tasks, filter])

      const searchTerms = useMemo(() => searchTermsOf(query), [query])
      const searchActive = searchTerms.length > 0
      const sessionGroups = useMemo(() => {
        const roots = groupTasks(visible)
        if (searchTerms.length === 0) return roots
        return roots
          .map(info => filterInfoForSearch(info, searchTerms))
          .filter(info => info !== null)
      }, [visible, searchTerms])

      let body = null
      if (phase === 'loading') {
        body = h('div', { className: 'lto-state' },
          h('span', { className: 'lto-loadingRow' },
            h('span', { className: 'lto-spinner', 'aria-hidden': true }),
            t('loading')))
      } else if (phase === 'error') {
        body = h('div', { className: 'lto-state' },
          h('h2', { className: 'lto-stateTitle' }, t('loadError')),
          h('button', { type: 'button', className: 'lto-button', onClick: retry }, t('retry')))
      } else {
        const rows = sessionGroups.length > 0
          ? h('ul', { className: 'lto-sessionList', 'aria-label': t('list.label') },
            sessionGroups.map(info => h(SessionGroup, {
              key: info.id, info, depth: 0, expandedIds, searchActive, alerts,
              onToggle: toggleExpanded, onOpen: handleOpen, onRemove: handleRemove, onRemoveSession: handleRemoveSession,
              removingId, removingSessionId, t,
            })))
          : h('div', { className: 'lto-state' },
            h('span', { className: 'lto-stateGlyph' }, h(OverviewIcon, { size: 28 })),
            h('h2', { className: 'lto-stateTitle' }, searchTerms.length > 0
              ? t('search.empty')
              : filter === 'all' ? t('empty.title') : t('emptyFilter')),
            filter === 'all' && searchTerms.length === 0 ? h('p', { className: 'lto-stateText' }, t('empty.hint')) : null)
        body = h(React.Fragment, null,
          h('div', { className: 'lto-filters', role: 'group', 'aria-label': t('filter.label') },
            FILTERS.map(key => h('button', {
              key, type: 'button', className: 'lto-filter',
              'aria-pressed': filter === key ? 'true' : 'false',
              onClick: () => {
                setFilter(key)
                setRemoveError(false)
                setOpenError(false)
              },
            }, t('status.' + key), h('span', { className: 'lto-filterCount' }, String(counts[key]))))),
          removeError ? h('div', { className: 'lto-banner lto-bannerError', role: 'alert' }, t('removeError')) : null,
          openError ? h('div', { className: 'lto-banner lto-bannerError', role: 'alert' }, t('openError')) : null,
          rows)
      }

      if (!open) return null
      return h('div', { className: 'lto-panel' },
        h('style', null, CSS),
        h('header', { className: 'lto-panelHeader' },
          h('div', { className: 'lto-headingText' },
            h('h2', { className: 'lto-title' }, t('title'))),
          h(TaskStatusLights, { tasks, alerts, t }),
          closePanel
            ? h('button', {
              type: 'button', className: 'lto-close',
              'aria-label': t('panel.close'), title: t('panel.close'),
              onClick: closePanel,
            }, h(CloseIcon))
            : null),
        h('div', { className: 'lto-panelBody' },
          h('div', { className: 'lto-searchRow' },
            h('input', {
              type: 'search', className: 'lto-searchInput',
              value: query,
              'aria-label': t('search.label'),
              placeholder: t('search.placeholder'),
              onChange: (event) => { setQuery(event.target.value) },
              onKeyDown: (event) => {
                if (event.key === 'Escape' && query.length > 0) {
                  event.preventDefault()
                  setQuery('')
                }
              },
            }),
            query.length > 0
              ? h('button', {
                type: 'button', className: 'lto-searchClear',
                'aria-label': t('search.clear'), title: t('search.clear'),
                onClick: () => { setQuery('') },
              }, h(CloseIcon))
              : null),
          refreshFailed && phase === 'ready'
            ? h('div', { className: 'lto-banner', role: 'status' },
              h('span', null, t('refreshError')),
              h('button', { type: 'button', className: 'lto-button', onClick: retry }, t('retry')))
            : null,
          body))
    }

    function TaskOverviewToggle(props) {
      const { wide, toggle, useOpen, t } = props
      const open = useOpen(value => value)
      const label = open ? t('panel.close') : t('panel.open')
      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', {
          type: 'button',
          className: 'lto-footerButton' + (wide ? '' : ' lto-footerButtonRail'),
          'aria-label': label,
          'aria-pressed': open ? 'true' : 'false',
          title: label,
          onClick: toggle,
        },
        h(OverviewIcon, { size: wide ? 16 : 18 }),
        wide ? h('span', { className: 'lto-footerLabel' }, t('panel.toggle')) : null))
    }

    function TaskOverviewIcon(props) {
      return h(OverviewIcon, { size: props && props.size })
    }

export const inject = ['slots', 'locale', 'uiWorkspace', 'layout', 'sessions']

export function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'local-task-overview: dictionaries')
        const t = ctx.locale.bind(NS)
        const loadTasks = async () => {
          const response = await fetch(API_STATE, {
            method: 'GET', cache: 'no-store', credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error('HTTP ' + response.status)
          return await response.json()
        }
        const removeTask = async (id) => {
          const response = await fetch(API_REMOVE, {
            method: 'POST', cache: 'no-store', credentials: 'same-origin',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ id }),
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            payload = null
          }
          if (!response.ok || payload === null || payload.ok !== true) {
            throw new Error(payload && typeof payload.error === 'string' ? payload.error : 'HTTP ' + response.status)
          }
          return payload.state
        }
        const removeSession = async (sessionId) => {
          const response = await fetch(API_REMOVE_SESSION, {
            method: 'POST', cache: 'no-store', credentials: 'same-origin',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            payload = null
          }
          if (!response.ok || payload === null || payload.ok !== true) {
            throw new Error(payload && typeof payload.error === 'string' ? payload.error : 'HTTP ' + response.status)
          }
          return payload.state
        }
        const openSession = (sessionId) => {
          try {
            ctx.uiWorkspace.openSession(sessionId)
            return true
          } catch {
            return false
          }
        }
        const turnLoads = new Map()
        const revealTurn = (sessionId, turn) => {
          if (!Number.isFinite(turn) || turn < 0 || typeof document === 'undefined') return false
          const turnValue = Math.trunc(turn)
          const sessionRoots = [...document.querySelectorAll('[data-conversation-session]')]
            .filter(root => root.getAttribute('data-conversation-session') === sessionId
              && root.closest('[data-rightbar-col]') === null)
          for (const root of sessionRoots) {
            for (const flow of root.querySelectorAll('[data-chat-flow]')) {
              const target = [...flow.querySelectorAll(`[data-chat-turn="${turnValue}"]`)]
                .find(element => element.closest('[hidden]') === null)
              if (target !== undefined) {
                target.scrollIntoView({ block: 'start', behavior: 'smooth' })
                return true
              }
            }
          }
          const sessionsService = typeof ctx.get === 'function' ? ctx.get('sessions') : ctx.sessions
          const binding = sessionsService?.binding?.(sessionId)
          const session = binding?.session
          if (session !== undefined && typeof session.loadThrough === 'function') {
            const outline = session.projections?.get?.('turnOutline')
            const entry = Array.isArray(outline)
              ? outline.find(item => item !== null && typeof item === 'object' && item.turn === turnValue && Number.isFinite(item.seq))
              : undefined
            if (entry !== undefined) {
              const key = `${sessionId}:${turnValue}`
              if (!turnLoads.has(key)) {
                let promise
                promise = Promise.resolve(session.loadThrough(entry.seq))
                  .catch(() => {})
                  .finally(() => {
                    if (turnLoads.get(key) === promise) turnLoads.delete(key)
                  })
                turnLoads.set(key, promise)
              }
            }
          }
          return false
        }
        const taskListeners = new Set()
        let taskSnapshot = { phase: 'loading', tasks: [], alerts: new Map(), refreshFailed: false }
        const taskStateSource = {
          getSnapshot: () => taskSnapshot,
          subscribe: (listener) => {
            taskListeners.add(listener)
            return () => { taskListeners.delete(listener) }
          },
        }
        let reportedCompletedUnread = -1
        const reportTaskAttention = () => {
          const bridge = typeof window === 'undefined' ? undefined : window.dshDesktop?.taskAttention
          if (bridge === undefined || typeof bridge.setCompletedUnread !== 'function') return
          const count = [...taskSnapshot.alerts.values()].filter(kind => kind === 'completed').length
          if (count === reportedCompletedUnread) return
          reportedCompletedUnread = count
          try {
            void Promise.resolve(bridge.setCompletedUnread(count)).catch(() => {})
          } catch {
            // Native attention is best-effort and never changes task state.
          }
        }
        const publishTaskState = (patch) => {
          taskSnapshot = { ...taskSnapshot, ...patch }
          reportTaskAttention()
          for (const listener of [...taskListeners]) listener()
        }
        let previousStatuses = new Map()
        let statusesInitialized = false
        const alertKindOf = (task) => (
          task.status === 'waiting' || task.status === 'failed' || task.status === 'completed'
            ? task.status
            : null
        )
        const loadAcknowledged = () => {
          const map = new Map()
          try {
            const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(ACK_KEY)
            if (raw === null) return map
            const parsed = JSON.parse(raw)
            if (!Array.isArray(parsed)) return map
            for (const entry of parsed) {
              if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue
              if (entry[1] !== 'waiting' && entry[1] !== 'failed' && entry[1] !== 'completed') continue
              map.set(entry[0], entry[1])
            }
          } catch {
            // Storage is unavailable or holds invalid data; start without acknowledgements.
          }
          return map
        }
        const acknowledged = loadAcknowledged()
        const saveAcknowledged = () => {
          try {
            if (typeof window !== 'undefined') {
              window.localStorage.setItem(ACK_KEY, JSON.stringify([...acknowledged]))
            }
          } catch {
            // Storage is unavailable; acknowledgements still last for this window.
          }
        }
        const toastListeners = new Set()
        let toastSnapshot = []
        let toastSeq = 0
        const toastTimers = new Map()
        const toastSource = {
          getSnapshot: () => toastSnapshot,
          subscribe: (listener) => {
            toastListeners.add(listener)
            return () => { toastListeners.delete(listener) }
          },
        }
        const publishToasts = (next) => {
          toastSnapshot = next
          for (const listener of [...toastListeners]) listener()
        }
        const dismissToast = (id) => {
          const timer = toastTimers.get(id)
          if (timer !== undefined) {
            clearTimeout(timer)
            toastTimers.delete(id)
          }
          if (!toastSnapshot.some(toast => toast.id === id)) return
          publishToasts(toastSnapshot.filter(toast => toast.id !== id))
        }
        const pushToasts = (items) => {
          if (items.length === 0) return
          const created = items.map(item => ({ ...item, id: ++toastSeq }))
          publishToasts([...toastSnapshot, ...created])
          for (const toast of created) {
            const timer = setTimeout(() => {
              toastTimers.delete(toast.id)
              publishToasts(toastSnapshot.filter(item => item.id !== toast.id))
            }, toast.kind === 'failed' ? 8000 : 6000)
            toastTimers.set(toast.id, timer)
          }
        }
        const dismissToastsForTasks = (taskIds) => {
          if (taskIds.size === 0) return
          let changed = false
          const remaining = []
          for (const toast of toastSnapshot) {
            if (taskIds.has(toast.taskId)) {
              const timer = toastTimers.get(toast.id)
              if (timer !== undefined) {
                clearTimeout(timer)
                toastTimers.delete(toast.id)
              }
              changed = true
            } else {
              remaining.push(toast)
            }
          }
          if (changed) publishToasts(remaining)
        }
        const applyTasks = (nextTasks) => {
          const list = Array.isArray(nextTasks) ? nextTasks : []
          const tasksById = new Map(list.map(task => [task.id, task]))
          let ackChanged = false
          for (const [id, kind] of [...acknowledged]) {
            const task = tasksById.get(id)
            if (task === undefined || task.status !== kind) {
              acknowledged.delete(id)
              ackChanged = true
            }
          }
          const nextStatuses = new Map()
          for (const task of list) nextStatuses.set(task.id, task.status)
          const wasInitialized = statusesInitialized
          const activeSessions = new Set()
          for (const task of list) {
            if (task.status === 'running' || task.status === 'waiting') activeSessions.add(task.sessionId)
          }
          const alertNow = new Map()
          for (const task of list) {
            const kind = alertKindOf(task)
            if (kind === null) continue
            if (!wasInitialized) {
              if ((kind === 'waiting' || kind === 'failed') && acknowledged.get(task.id) !== kind) {
                alertNow.set(task.id, kind)
              }
              continue
            }
            if (previousStatuses.get(task.id) === kind) continue
            alertNow.set(task.id, kind)
          }
          for (const id of alertNow.keys()) {
            if (acknowledged.delete(id)) ackChanged = true
          }
          const previousAlerts = taskSnapshot.alerts
          const nextAlerts = new Map()
          const canceledCompleted = new Set()
          for (const [id, kind] of previousAlerts) {
            const task = tasksById.get(id)
            if (task === undefined || task.status !== kind || alertNow.has(id)) continue
            if (kind === 'completed' && activeSessions.has(task.sessionId)) {
              canceledCompleted.add(id)
              continue
            }
            nextAlerts.set(id, kind)
          }
          for (const id of canceledCompleted) {
            if (acknowledged.delete(id)) ackChanged = true
          }
          for (const [id, kind] of alertNow) {
            const task = tasksById.get(id)
            if (kind === 'completed' && task !== undefined && activeSessions.has(task.sessionId)) {
              canceledCompleted.add(id)
              continue
            }
            nextAlerts.set(id, kind)
          }
          previousStatuses = nextStatuses
          statusesInitialized = true
          const alertsUnchanged = nextAlerts.size === previousAlerts.size
            && [...nextAlerts].every(([id, kind]) => previousAlerts.get(id) === kind)
          publishTaskState({
            tasks: list,
            alerts: alertsUnchanged ? previousAlerts : nextAlerts,
            phase: 'ready',
            refreshFailed: false,
          })
          dismissToastsForTasks(canceledCompleted)
          if (ackChanged) saveAcknowledged()
          if (wasInitialized) {
            const notices = []
            for (const [id, kind] of alertNow) {
              if (kind !== 'completed' && kind !== 'failed') continue
              if (canceledCompleted.has(id)) continue
              const task = tasksById.get(id)
              if (task === undefined) continue
              notices.push({
                taskId: task.id,
                sessionId: task.sessionId,
                turn: task.turn,
                kind,
                title: task.title,
                sessionTitle: task.sessionTitle,
                workspaceTitle: task.workspaceTitle,
              })
            }
            pushToasts(notices)
          }
        }
        let disposed = false
        let pollTimer = null
        let inFlight = false
        const pollTick = async () => {
          if (disposed) return
          if (typeof document !== 'undefined' && document.hidden) {
            pollTimer = setTimeout(pollTick, POLL_MS)
            return
          }
          if (inFlight) return
          inFlight = true
          try {
            const payload = await loadTasks()
            if (disposed) return
            if (payload && payload.ready === true) applyTasks(payload.tasks)
            else publishTaskState({ phase: taskSnapshot.phase === 'ready' ? 'ready' : 'loading' })
          } catch {
            if (disposed) return
            publishTaskState({
              phase: taskSnapshot.phase === 'ready' ? 'ready' : 'error',
              refreshFailed: true,
            })
          } finally {
            inFlight = false
            if (!disposed) pollTimer = setTimeout(pollTick, POLL_MS)
          }
        }
        const onTaskVisibility = () => {
          if (disposed || (typeof document !== 'undefined' && document.hidden)) return
          if (pollTimer !== null) {
            clearTimeout(pollTimer)
            pollTimer = null
          }
          if (!inFlight) void pollTick()
        }
        const retryTasks = () => {
          if (disposed) return
          publishTaskState({ refreshFailed: false })
          if (pollTimer !== null) {
            clearTimeout(pollTimer)
            pollTimer = null
          }
          if (!inFlight) void pollTick()
        }
        const acknowledgeAlerts = (sessionId, taskId) => {
          const previous = taskSnapshot.alerts
          if (previous.size === 0) return
          const next = new Map(previous)
          let changed = false
          const cleared = []
          if (taskId === undefined) {
            const scope = sessionSubtreeIds(taskSnapshot.tasks, sessionId)
            const taskById = new Map(taskSnapshot.tasks.map(task => [task.id, task]))
            for (const [id] of next) {
              const task = taskById.get(id)
              if (task === undefined || scope.has(task.sessionId)) {
                const kind = next.get(id)
                if (kind !== undefined) cleared.push([id, kind])
                next.delete(id)
                changed = true
              }
            }
          } else if (next.has(taskId)) {
            const kind = next.get(taskId)
            if (kind !== undefined) cleared.push([taskId, kind])
            next.delete(taskId)
            changed = true
          }
          if (changed) {
            if (cleared.length > 0) {
              for (const [id, kind] of cleared) acknowledged.set(id, kind)
              saveAcknowledged()
            }
            publishTaskState({ alerts: next })
          }
        }
        const openToast = (toast) => {
          dismissToast(toast.id)
          try {
            ctx.uiWorkspace.openSession(toast.sessionId)
          } catch {
            return
          }
          acknowledgeAlerts(toast.sessionId, toast.taskId)
        }
        const removeTaskRecord = async (id) => {
          const state = await removeTask(id)
          if (state && state.ready === true) applyTasks(state.tasks)
          return state
        }
        const removeSessionRecord = async (sessionId) => {
          const state = await removeSession(sessionId)
          if (state && state.ready === true) applyTasks(state.tasks)
          return state
        }
        ctx.effect(() => {
          if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onTaskVisibility)
          void pollTick()
          return () => {
            disposed = true
            if (pollTimer !== null) {
              clearTimeout(pollTimer)
              pollTimer = null
            }
            for (const timer of toastTimers.values()) clearTimeout(timer)
            toastTimers.clear()
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onTaskVisibility)
          }
        }, 'local-task-overview: task polling')
        const supportsLeftbar = typeof ctx.layout.openLeftbar === 'function'
          && typeof ctx.slots.spec === 'function'
          && ctx.slots.spec('leftbar') !== undefined
        if (!supportsLeftbar) {
          // Older core without the leftbar slot: keep the page and sidebar entry working.
          const alwaysOpen = { getSnapshot: () => true, subscribe: () => () => {} }
          ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main', key: PANEL_ID, locale: NS,
            inject: () => ({
              removeTask: removeTaskRecord, removeSession: removeSessionRecord,
              openSession, revealTurn, acknowledgeAlerts, retryTasks,
              hooks: { open: alwaysOpen, taskState: taskStateSource },
            }),
          }, TaskOverviewPage)), 'local-task-overview: main page')
          ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS,
            label: () => t('panel'),
          }, TaskOverviewIcon)), 'local-task-overview: sidebar entry')
          return
        }
        ctx.effect(() => ctx.slots.inject('desktop.tabs.leading', () => ctx.slots.register({
          name: 'desktop.tabs.leading', id: 'local-task-overview-lights', order: 10, locale: NS,
          inject: () => ({ hooks: { taskState: taskStateSource } }),
        }, TaskTabLights)), 'local-task-overview: desktop tab lights')
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'local-task-overview-toasts', order: 30, locale: NS,
          inject: () => ({ hooks: { toasts: toastSource }, dismissToast, openToast }),
        }, ToastStack)), 'local-task-overview: toast notices')
        const readOpen = () => {
          try {
            const raw = window.localStorage.getItem(PANEL_OPEN_KEY)
            return raw === null ? true : raw === '1'
          } catch {
            return true
          }
        }
        let open = readOpen()
        const listeners = new Set()
        const openSource = {
          getSnapshot: () => open,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
        }
        const setOpen = (next) => {
          if (next === open) return
          open = next
          try {
            window.localStorage.setItem(PANEL_OPEN_KEY, open ? '1' : '0')
          } catch {
            // Storage is unavailable; the panel still opens and closes for this window.
          }
          if (open) ctx.layout.openLeftbar()
          else ctx.layout.closeLeftbar()
          for (const listener of [...listeners]) listener()
        }
        ctx.effect(() => {
          if (open) ctx.layout.openLeftbar()
          return () => { ctx.layout.closeLeftbar() }
        }, 'local-task-overview: leftbar visibility')
        ctx.effect(() => ctx.slots.inject('leftbar', () => ctx.slots.register({
          name: 'leftbar', locale: NS,
          inject: () => ({
            removeTask: removeTaskRecord, removeSession: removeSessionRecord,
            openSession, revealTurn, acknowledgeAlerts, retryTasks,
            closePanel: () => setOpen(false),
            hooks: { open: openSource, taskState: taskStateSource },
          }),
        }, TaskOverviewPage)), 'local-task-overview: leftbar panel')
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: PANEL_ID, order: 20, locale: NS,
          label: () => t('panel.toggle'),
          inject: () => ({
            hooks: { open: openSource },
            toggle: () => setOpen(!open),
          }),
        }, TaskOverviewToggle)), 'local-task-overview: toggle entry')
    }
