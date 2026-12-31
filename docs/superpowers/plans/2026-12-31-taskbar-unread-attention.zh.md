# 任务栏未读提醒实现计划

[English](2026-12-31-taskbar-unread-attention.md) | 中文

> **面向自动化执行者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 按任务逐步执行本计划。步骤使用复选框（`- [ ]`）跟踪。

**目标：** 当任务总览有未读完成提醒时，在窗口未聚焦期间闪烁 Windows 任务栏按钮，并保留带未读标识的托盘图标，直到现有任务总览确认规则将其清除。

**架构：** 任务总览 Client 仍是唯一未读所有者，通过窄 preload IPC 桥上报已完成未读数量。主进程 `DesktopTaskAttention` 控制器校验计数、驱动 `BrowserWindow.flashFrame`，并调用托盘的未读状态设置方法。`DesktopTray` 选择新的未读位图；窗口聚焦时停止任务栏闪烁，但不清除托盘标识。

**技术栈：** Electron main/preload、TypeScript、Vitest、sharp 与现有 ICO 渲染脚本、Electron Builder extra resources。

## 全局约束

- 仅限 Windows x64；macOS 和 Linux 保持现有窗口内提醒。
- 只有任务总览中类型为 `completed` 的提醒驱动系统关注提示。`waiting` 和 `failed` 留在窗口内。
- 不新增持久化；继续使用现有内存 `alerts` 和浏览器 `dsh.local-task-overview.ack` 行为。
- 不改变任务记录、通知文案、自动聚焦行为、更新提醒或任务/更新授权。
- preload 桥对浏览器页面和没有 Desktop 桥的构建是可选的。
- 在 `D:\my_workspace\deepseek-harness` 运行命令，PATH 中包含捆绑的 Node 和 pnpm。

---

### 任务 1：主进程任务关注提示控制器

**文件：**
- 新增：`apps/desktop/src/task-attention.ts`
- 测试：`apps/desktop/tests/task-attention.spec.ts`

**接口：**
- 消费：`window` 读取器、`tray` 读取器和 `platform`（默认 `process.platform`）。
- 产出：`DesktopTaskAttention`，提供 `setCompletedUnread(count: number): void`、`windowFocus(): void` 和 `syncTray(): void`。

- [ ] **步骤 1：编写会失败的控制器测试**

创建 `apps/desktop/tests/task-attention.spec.ts`：

```ts
import { expect, it, vi } from 'vitest'
import { DesktopTaskAttention } from '../src/task-attention.ts'

function setup(platform = 'win32') {
  const window = { isFocused: vi.fn(() => false), isDestroyed: vi.fn(() => false), flashFrame: vi.fn() }
  const tray = { setUnread: vi.fn() }
  const attention = new DesktopTaskAttention(() => window, () => tray, platform)
  return { attention, window, tray }
}

it('flashes a new background completion and stops flashing on focus without clearing the tray', () => {
  const f = setup()
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame.mock.calls).toEqual([[true]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true]])
  f.attention.windowFocus()
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true]])
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
})

it('marks the tray for a foreground completion and flashes only after a later background completion', () => {
  const f = setup()
  f.window.isFocused.mockReturnValue(true)
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).toHaveBeenLastCalledWith(true)
  f.window.isFocused.mockReturnValue(false)
  f.attention.setCompletedUnread(2)
  expect(f.window.flashFrame.mock.calls).toEqual([[true]])
})

it('clears the flash and the tray marker when the unread count reaches zero', () => {
  const f = setup()
  f.attention.setCompletedUnread(2)
  f.attention.setCompletedUnread(0)
  expect(f.window.flashFrame.mock.calls).toEqual([[true], [false]])
  expect(f.tray.setUnread.mock.calls).toEqual([[true], [false]])
})

it('ignores invalid counts and still marks the tray for a destroyed window', () => {
  const f = setup()
  for (const count of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) f.attention.setCompletedUnread(count)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).not.toHaveBeenCalled()
  f.window.isDestroyed.mockReturnValue(true)
  f.attention.setCompletedUnread(1)
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).toHaveBeenLastCalledWith(true)
})

it('does not touch the taskbar or tray outside Windows', () => {
  const f = setup('darwin')
  f.attention.setCompletedUnread(1)
  f.attention.windowFocus()
  f.attention.syncTray()
  expect(f.window.flashFrame).not.toHaveBeenCalled()
  expect(f.tray.setUnread).not.toHaveBeenCalled()
})
```

- [ ] **步骤 2：运行测试并确认因模块缺失而失败**

运行：`pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts`

预期：FAIL，`../src/task-attention.ts` 模块解析失败。

- [ ] **步骤 3：实现控制器**

创建 `apps/desktop/src/task-attention.ts`：

```ts
/** Best-effort operating-system attention for completed task-overview reminders. */

/** Native window operations used by task attention. */
export interface DesktopTaskAttentionWindow {
  flashFrame(flag: boolean): void
  isDestroyed(): boolean
  isFocused(): boolean
}

/** Native tray operation used to display completed-task unread state. */
export interface DesktopTaskAttentionTray {
  setUnread(unread: boolean): void
}

/** Windows taskbar flashing and tray unread state for completed task reminders. */
export class DesktopTaskAttention {
  private count = 0
  private flashing: DesktopTaskAttentionWindow | undefined

  /**
   * @param window - Reads the current primary window.
   * @param tray - Reads the current tray.
   * @param platform - Operating-system implementation, replaceable for tests.
   */
  constructor(
    private readonly window: () => DesktopTaskAttentionWindow | undefined,
    private readonly tray: () => DesktopTaskAttentionTray | undefined,
    private readonly platform: string = process.platform,
  ) {}

  /**
   * Apply the completed-unread count reported by the task overview.
   * @param count - Completed reminders that are still unread.
   */
  setCompletedUnread(count: number): void {
    if (this.platform !== 'win32' || !Number.isSafeInteger(count) || count < 0) return
    const previous = this.count
    this.count = count
    this.syncTray()
    if (count === 0) { this.stopFlash(); return }
    if (count > previous && this.flashing === undefined) this.flash()
  }

  /** Stop taskbar flashing when the primary window receives focus; keep tray unread state. */
  windowFocus(): void { this.stopFlash() }

  /** Re-apply the unread icon when the tray is recreated. */
  syncTray(): void {
    if (this.platform !== 'win32') return
    try { this.tray()?.setUnread(this.count > 0) }
    catch (error) { console.warn('desktop task attention: tray unavailable', error) }
  }

  private flash(): void {
    const window = this.window()
    if (window === undefined || window.isDestroyed() || window.isFocused()) return
    try {
      window.flashFrame(true)
      this.flashing = window
    } catch (error) { console.warn('desktop task attention: taskbar unavailable', error) }
  }

  private stopFlash(): void {
    const window = this.flashing
    this.flashing = undefined
    if (window === undefined || window.isDestroyed()) return
    try { window.flashFrame(false) }
    catch (error) { console.warn('desktop task attention: could not stop taskbar attention', error) }
  }
}
```

- [ ] **步骤 4：运行控制器测试并确认通过**

运行：`pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts`

预期：五个测试全部 PASS。

- [ ] **步骤 5：提交**

```bash
git add apps/desktop/src/task-attention.ts apps/desktop/tests/task-attention.spec.ts
git commit -m "feat(desktop): add completed-task attention controller"
```

---

### 任务 2：未读托盘位图、托盘切换和打包

**文件：**
- 修改：`apps/desktop/scripts/render-tray-icon.ts`
- 新增（生成）：`apps/desktop/resources/tray-unread-windows.ico`
- 修改：`apps/desktop/src/tray.ts`
- 修改：`apps/desktop/tests/tray-icon.spec.ts`
- 修改：`apps/desktop/tests/tray.spec.ts`
- 修改：`apps/desktop/scripts/electron-builder-config.mjs`
- 修改：`apps/desktop/electron-builder.config.d.mts`
- 修改：`apps/desktop/tests/installer-packaging.spec.ts`

**接口：**
- 产出：`TRAY_ICON_PATHS.unreadOutput`、`renderTrayUnreadIconEntries(svg, sizes?)`、`DesktopTrayOptions.unreadIconPath?` 和 `DesktopTray.setUnread(unread: boolean): void`。

- [ ] **步骤 1：添加失败的资源、托盘和打包断言**

在 `apps/desktop/tests/tray-icon.spec.ts` 中，在现有已提交图标测试之后添加：

```ts
  it('ships an unread variant of each tray bitmap', () => {
    const normal = unpackIco(readFileSync(TRAY_ICON_PATHS.output))
    const unread = unpackIco(readFileSync(TRAY_ICON_PATHS.unreadOutput))
    expect(unread.map(entry => entry.size)).toEqual([...TRAY_ICON_SIZES])
    for (const [index, entry] of unread.entries()) {
      expect(entry.png.length).toBeGreaterThan(100)
      expect(entry.png.equals(normal[index]!.png)).toBe(false)
    }
  })
```

在 `apps/desktop/tests/tray.spec.ts` 中，为 `FakeTray` 添加 `readonly setImage = vi.fn()`，在 `setup` 中传入未读路径，并添加：

```ts
  it('switches to the unread icon and back without changing the menu or tooltip', () => {
    const f = setup()
    const tooltips = f.native.setToolTip.mock.calls.length
    const menus = native.menus.length
    f.tray.setUnread(true)
    expect(f.native.setImage).toHaveBeenLastCalledWith({ path: 'C:/app/resources/tray-unread.ico' })
    f.tray.setUnread(true)
    expect(f.native.setImage).toHaveBeenCalledTimes(1)
    f.tray.setUnread(false)
    expect(f.native.setImage).toHaveBeenLastCalledWith({ path: 'C:/app/resources/tray.ico' })
    expect(f.native.setToolTip).toHaveBeenCalledTimes(tooltips)
    expect(native.menus).toHaveLength(menus)
  })
```

把 `setup` 改为使用以下参数构造 `DesktopTray`：

```ts
  const tray = new DesktopTray({
    iconPath: 'C:/app/resources/tray.ico',
    unreadIconPath: 'C:/app/resources/tray-unread.ico',
    locale: () => current,
    open,
    quit,
  })
```

在 `apps/desktop/tests/installer-packaging.spec.ts` 中，在现有托盘断言旁添加：

```ts
      const unreadTrayIcon = config.extraResources.find(resource => resource.to === 'tray-unread.ico')
      if (platform === 'win32') {
        expect(readFileSync(unreadTrayIcon!.from)).toEqual(readFileSync(new URL('../resources/tray-unread-windows.ico', import.meta.url)))
      } else {
        expect(unreadTrayIcon).toBeUndefined()
      }
```

- [ ] **步骤 2：运行三个聚焦测试并确认它们失败**

运行：`pnpm exec vitest run apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/installer-packaging.spec.ts`

预期：FAIL，因为缺少 `unreadOutput`/未读资源、缺少 `setImage`，且打包配置没有未读资源。

- [ ] **步骤 3：扩展图标渲染器**

在 `apps/desktop/scripts/render-tray-icon.ts` 中添加未读输出路径：

```ts
export const TRAY_ICON_PATHS = {
  source: fileURLToPath(new URL('../resources/icon-windows.svg', import.meta.url)),
  output: fileURLToPath(new URL('../resources/tray-windows.ico', import.meta.url)),
  unreadOutput: fileURLToPath(new URL('../resources/tray-unread-windows.ico', import.meta.url)),
} as const
```

在 `renderTrayIconEntries` 之后添加此导出函数：

```ts
/**
 * Rasterize the same tray icon with a red unread marker in its upper-right corner.
 * @param svg - SVG document with a 1024-unit square viewBox and a `tray-glyph` group.
 * @param sizes - Bitmap edges to render.
 * @returns PNG entries in the given order.
 */
export async function renderTrayUnreadIconEntries(svg: Buffer, sizes: readonly number[] = TRAY_ICON_SIZES): Promise<IcoEntry[]> {
  const entries = await renderTrayIconEntries(svg, sizes)
  return Promise.all(entries.map(async entry => {
    const size = entry.size
    const marker = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size * 0.765}" cy="${size * 0.235}" r="${size * 0.19}" fill="#e5484d" stroke="#ffffff" stroke-width="${size * 0.07}"/></svg>`)
    return { size, png: await sharp(entry.png).composite([{ input: marker }]).png().toBuffer() }
  }))
}
```

把 `main()` 替换为：

```ts
async function main(): Promise<void> {
  const source = await readFile(TRAY_ICON_PATHS.source)
  const entries = await renderTrayIconEntries(source)
  await writeFile(TRAY_ICON_PATHS.output, packIco(entries))
  const unreadEntries = await renderTrayUnreadIconEntries(source)
  await writeFile(TRAY_ICON_PATHS.unreadOutput, packIco(unreadEntries))
  console.info(`tray icon: wrote ${TRAY_ICON_PATHS.output} and ${TRAY_ICON_PATHS.unreadOutput}`)
}
```

- [ ] **步骤 4：生成提交的未读图标**

运行：`pnpm --dir apps/desktop run render:tray-icon`

预期：命令退出码为 0，并写出 `apps/desktop/resources/tray-unread-windows.ico`。

- [ ] **步骤 5：扩展 `DesktopTray`**

把 electron 导入改为包含图像类型：

```ts
import { Menu, nativeImage, Tray, type NativeImage } from 'electron'
```

在 `iconPath` 之后为 `DesktopTrayOptions` 添加：

```ts
  /** Optional unread-marked bitmap; absent uses iconPath. */
  readonly unreadIconPath?: string
```

添加这些字段和构造函数内容：

```ts
  private readonly normalImage: NativeImage
  private readonly unreadImage: NativeImage | undefined
  private unread = false
```

```ts
    this.normalImage = nativeImage.createFromPath(options.iconPath)
    this.unreadImage = options.unreadIconPath === undefined ? undefined : nativeImage.createFromPath(options.unreadIconPath)
    const tray = new Tray(this.normalImage)
```

在构造函数之后添加：

```ts
  /**
   * Select the normal or unread-marked image without changing the menu or tooltip.
   * @param unread - Whether completed task reminders are unread.
   */
  setUnread(unread: boolean): void {
    if (this.unread === unread) return
    this.unread = unread
    this.tray?.setImage(unread ? this.unreadImage ?? this.normalImage : this.normalImage)
  }
```

- [ ] **步骤 6：打包 Windows 未读位图**

在 `apps/desktop/scripts/electron-builder-config.mjs` 中，把单个 Windows 托盘资源替换为：

```js
      ...(packagesWindows ? [
        { from: fileURLToPath(new URL('../resources/tray-windows.ico', import.meta.url)), to: 'tray.ico' },
        { from: fileURLToPath(new URL('../resources/tray-unread-windows.ico', import.meta.url)), to: 'tray-unread.ico' },
      ] : []),
```

在 `apps/desktop/electron-builder.config.d.mts` 中，把 `extraResources` 的 `to` 联合类型扩展为包含 `'tray-unread.ico'`。

- [ ] **步骤 7：运行聚焦测试并确认通过**

运行：`pnpm exec vitest run apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/installer-packaging.spec.ts`

预期：PASS。

- [ ] **步骤 8：提交**

```bash
git add apps/desktop/scripts/render-tray-icon.ts apps/desktop/src/tray.ts apps/desktop/resources/tray-unread-windows.ico apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/scripts/electron-builder-config.mjs apps/desktop/electron-builder.config.d.mts apps/desktop/tests/installer-packaging.spec.ts
git commit -m "feat(desktop): add unread tray icon"
```

---

### 任务 3：preload IPC 桥和主进程接线

**文件：**
- 修改：`apps/desktop/src/ipc.ts`
- 修改：`apps/desktop/src/preload-app.ts`
- 修改：`apps/desktop/src/main.ts`
- 修改：`apps/desktop/tests/preload-app.spec.ts`
- 修改：`apps/desktop/tests/main-startup.spec.ts`
- 修改：`apps/desktop/tests/welcome-startup.spec.ts`

**接口：**
- 消费：任务 1 的 `DesktopTaskAttention`，任务 2 的 `DesktopTrayOptions.unreadIconPath` 和 `setUnread`。
- 产出：`DesktopTaskAttentionBridge.setCompletedUnread(count): Promise<void>`、`DESKTOP_IPC.taskAttentionCompletedUnread` 和主进程 `invoke` 处理程序。

- [ ] **步骤 1：添加失败的 preload 与主进程集成测试**

在 `apps/desktop/tests/preload-app.spec.ts` 中添加：

```ts
it('forwards completed-task unread counts through the product bridge', async () => {
  vi.stubGlobal('location', new URL('dsh-app://app/'))
  await import('../src/preload-app.ts')
  const api = electron.contextBridge.exposeInMainWorld.mock.calls.find(([name]) => name === 'dshDesktop')?.[1] as DshDesktopProductApi
  await api.taskAttention.setCompletedUnread(3)
  expect(electron.ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(DESKTOP_IPC.taskAttentionCompletedUnread, 3)
})
```

在 `apps/desktop/tests/main-startup.spec.ts` 中，为 `FakeWindow` 添加 `readonly flashFrame = vi.fn()`，为 `FakeTray` 添加 `readonly setImage = vi.fn()`，并在托盘关闭测试之后添加：

```ts
  it('drives taskbar flashing and the unread tray icon from completed task unread counts', async () => {
    await readyWorkspace()
    const window = harness.windows[0]!
    const tray = harness.trays[0]!
    window.focused = false
    invoke(DESKTOP_IPC.taskAttentionCompletedUnread, 'app', 1)
    expect(window.flashFrame).toHaveBeenLastCalledWith(true)
    expect(tray.setImage).toHaveBeenLastCalledWith({ path: join('desktop-test-resources', 'tray-unread.ico') })
    window.focused = true
    window.emit('focus')
    expect(window.flashFrame).toHaveBeenLastCalledWith(false)
    expect(tray.setImage).toHaveBeenCalledTimes(1)
    invoke(DESKTOP_IPC.taskAttentionCompletedUnread, 'app', 0)
    expect(tray.setImage).toHaveBeenLastCalledWith({ path: join('desktop-test-resources', 'tray.ico') })
    expect(() => invoke(DESKTOP_IPC.taskAttentionCompletedUnread, 'shell', 1)).toThrow('unowned renderer')
  })
```

把 `apps/desktop/tests/welcome-startup.spec.ts` 中模拟的托盘更新为与 `relabel()`、`dispose()` 一起暴露 `setUnread() {}`。

- [ ] **步骤 2：运行测试并确认新断言失败**

运行：`pnpm exec vitest run apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts`

预期：FAIL，因为桥字段、通道和处理程序尚不存在。

- [ ] **步骤 3：添加类型化 IPC 接口和 preload 方法**

在 `apps/desktop/src/ipc.ts` 的 `DESKTOP_IPC` 中添加：

```ts
  taskAttentionCompletedUnread: 'dsh-desktop:task-attention-completed-unread',
```

在 `DshDesktopProductApi` 之前添加：

```ts
/** Completed-task reminders presented by the Windows taskbar and tray. */
export interface DesktopTaskAttentionBridge {
  /**
   * Sync the number of unread completed tasks.
   * @param count - Non-negative safe integer owned by the task overview.
   * @returns completion when main has updated its native attention state.
   */
  setCompletedUnread(count: number): Promise<void>
}
```

在 `DshDesktopProductApi` 中，在 `textures` 旁添加：

```ts
  readonly taskAttention: DesktopTaskAttentionBridge
```

在 `apps/desktop/src/preload-app.ts` 的返回对象中，在 `textures` 旁添加：

```ts
    taskAttention: {
      setCompletedUnread: count => ipcRenderer.invoke(DESKTOP_IPC.taskAttentionCompletedUnread, count) as Promise<void>,
    },
```

- [ ] **步骤 4：接入主进程**

在 `apps/desktop/src/main.ts` 中，在托盘导入旁导入控制器：

```ts
import { DesktopTaskAttention } from './task-attention.ts'
```

在 `let tray: DesktopTray | undefined` 之后添加：

```ts
  const taskAttention = new DesktopTaskAttention(() => mainWindow, () => tray)
```

在 `bootFailed` 处理程序之后添加：

```ts
  ipcMain.handle(DESKTOP_IPC.taskAttentionCompletedUnread, (event, count: unknown) => {
    assertProductSender(event)
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return
    taskAttention.setCompletedUnread(count)
  })
```

在 `createMainWindow` 中，在 `window.on('focus', automaticCheck)` 之后添加：

```ts
    window.on('focus', () => { taskAttention.windowFocus() })
```

在 `trayIconPath` 旁添加未读图标路径：

```ts
  const trayUnreadIconPath = development ? join(app.getAppPath(), 'resources', 'tray-unread-windows.ico') : join(process.resourcesPath, 'tray-unread.ico')
```

为 Windows 传入未读路径，并在创建后初始化托盘：

```ts
      tray = new DesktopTray({ iconPath: process.platform === 'linux' ? applicationIconPath : trayIconPath,
        ...(process.platform === 'win32' ? { unreadIconPath: trayUnreadIconPath } : {}),
        locale: currentDesktopLocale,
        open: () => { focusPrimaryWindow() }, quit: () => { app.quit() } })
      taskAttention.syncTray()
```

- [ ] **步骤 5：运行聚焦测试并确认通过**

运行：`pnpm exec vitest run apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts`

预期：PASS。

- [ ] **步骤 6：提交**

```bash
git add apps/desktop/src/ipc.ts apps/desktop/src/preload-app.ts apps/desktop/src/main.ts apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts
git commit -m "feat(desktop): bridge completed-task unread attention"
```

---

### 任务 4：任务总览桥上上报、文档和最终检查

**文件：**
- 修改：`packages/client/ui-task-overview/src/client/plugin.js`
- 修改：`packages/client/ui-task-overview/tests/task-overview.client.spec.tsx`
- 修改：`packages/client/ui-task-overview/README.md`
- 修改：`packages/client/ui-task-overview/README.zh.md`
- 修改：`packages/client/ui-task-overview/README.i18n.yaml`
- 修改：`apps/desktop/README.md`
- 修改：`apps/desktop/README.zh.md`
- 修改：`apps/desktop/README.i18n.yaml`

**接口：**
- 消费：任务 3 的可选 `window.dshDesktop.taskAttention.setCompletedUnread(count)`。
- 产出：每次任务快照发布后的已完成未读数量变化；不新增持久化状态。

- [ ] **步骤 1：扩展 Client 测试以要求桥上上报**

在 `packages/client/ui-task-overview/tests/task-overview.client.spec.tsx` 中，在 `createClient` 之前添加辅助函数：

```ts
function installDesktopBridge() {
  const setCompletedUnread = vi.fn(async () => {})
  Object.defineProperty(window, 'dshDesktop', { configurable: true, value: { taskAttention: { setCompletedUnread } } })
  return setCompletedUnread
}
```

在 `afterEach` 中移除桩：

```ts
    Reflect.deleteProperty(window, 'dshDesktop')
```

在完成/toast 测试开始时、`createClient` 之前添加 `const setCompletedUnread = installDesktopBridge()`。在 toast 可见后且点击前断言：

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1])
```

在点击移除 toast 后断言：

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
```

在自动取消测试开始时、`createClient` 之前添加 `const setCompletedUnread = installDesktopBridge()`。在新运行任务清除完成灯后断言：

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
```

现有失败和没有桥的测试用例不安装 `window.dshDesktop`，必须继续通过可选桥守卫。

- [ ] **步骤 2：运行任务总览测试并确认新断言失败**

运行：`pnpm exec vitest run packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts`

预期：FAIL，因为 `setCompletedUnread` 没有任何调用。

- [ ] **步骤 3：从任务快照上报已完成未读数量**

在 `packages/client/ui-task-overview/src/client/plugin.js` 中，紧邻 `publishTaskState` 之前添加：

```js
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
```

在 `publishTaskState` 中更新 `taskSnapshot` 之后、通知监听者之前调用 `reportTaskAttention()`：

```js
        const publishTaskState = (patch) => {
          taskSnapshot = { ...taskSnapshot, ...patch }
          reportTaskAttention()
          for (const listener of [...taskListeners]) listener()
        }
```

- [ ] **步骤 4：运行任务总览测试并确认通过**

运行：`pnpm exec vitest run packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts`

预期：PASS。

- [ ] **步骤 5：更新任务总览和 Desktop 文档**

在 `packages/client/ui-task-overview/README.md` 的提醒段落之后添加：

> On Windows, the Desktop shell mirrors unread completed reminders outside the window: a task that becomes completed while the window is unfocused flashes its taskbar button, and the tray icon shows an unread marker while any completed reminder remains. Focusing the window stops the taskbar flash. Acknowledging the completed reminder, or canceling it by starting a new task in that session, clears the tray marker. Failed and waiting reminders keep their in-window lights only.

在实现段落中追加：

> On Windows, the Client also reports the count of unread completed reminders through the optional `window.dshDesktop.taskAttention` bridge; the Desktop main process owns taskbar flashing and the tray unread icon, and this bridge never persists state.

在 `packages/client/ui-task-overview/README.zh.md` 的对应位置添加等价段落和实现说明句子。

在 `apps/desktop/README.md` 的托盘段落之后添加一段，说明已完成任务总览提醒如何驱动 Windows 后台完成时的任务栏闪烁以及已有已完成未读提醒期间的未读托盘位图；包含新的 `resources/tray-unread-windows.ico` / 打包后的 `resources/tray-unread.ico` 名称，并说明失败和等待提醒仍留在窗口内。在 `apps/desktop/README.zh.md` 中镜像该段落。

- [ ] **步骤 6：刷新双语记录并运行文档检查**

运行：

```bash
pnpm run verify-translation-pairing --write packages/client/ui-task-overview/README.md
pnpm run verify-translation-pairing --write apps/desktop/README.md
pnpm run test:docs
```

预期：两个记录被写入，`test:docs` 显示 0 个失败门禁。

- [ ] **步骤 7：运行最终的聚焦检查**

运行：

```bash
pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/installer-packaging.spec.ts apps/desktop/tests/preload-app.spec.ts packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts
pnpm run build:check
```

预期：所有聚焦测试通过，`build:check` 报告 host 和 client 两项检查均通过。

- [ ] **步骤 8：提交**

```bash
git add packages/client/ui-task-overview/src/client/plugin.js packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/README.md packages/client/ui-task-overview/README.zh.md packages/client/ui-task-overview/README.i18n.yaml apps/desktop/README.md apps/desktop/README.zh.md apps/desktop/README.i18n.yaml
git commit -m "feat(ui-task-overview): sync completed unread to desktop"
```
