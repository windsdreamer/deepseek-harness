# Taskbar Unread Attention Implementation Plan

English | [中文](2026-12-31-taskbar-unread-attention.zh.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a task-overview completion is unread, flash the Windows taskbar button while the window is unfocused and keep an unread-marked tray icon until the existing task-overview acknowledgement rules clear it.

**Architecture:** The task-overview Client remains the only unread owner and reports its completed-unread count through a narrow preload IPC bridge. A main-process `DesktopTaskAttention` controller validates the count, drives `BrowserWindow.flashFrame`, and calls the tray's unread-state setter. `DesktopTray` selects the new unread bitmap; the taskbar flash stops on window focus without clearing the tray marker.

**Tech Stack:** Electron main/preload, TypeScript, Vitest, sharp and the existing ICO renderer script, Electron Builder extra resources.

## Global Constraints

- Windows x64 only; macOS and Linux keep existing window-level reminders.
- Only task-overview alerts with kind `completed` drive system attention. `waiting` and `failed` stay in-window.
- Do not add persistence; continue using the existing in-memory `alerts` and browser `dsh.local-task-overview.ack` behaviour.
- Do not change task records, notification copy, automatic focus behaviour, update attention, or task/update authorization.
- The preload bridge is optional for browser pages and builds without the Desktop bridge.
- Run commands from `D:\my_workspace\deepseek-harness` with the bundled Node and pnpm on PATH.

---

### Task 1: Main-process task attention controller

**Files:**
- Create: `apps/desktop/src/task-attention.ts`
- Test: `apps/desktop/tests/task-attention.spec.ts`

**Interfaces:**
- Consumes: `window` reader, `tray` reader, and `platform` (default `process.platform`).
- Produces: `DesktopTaskAttention` with `setCompletedUnread(count: number): void`, `windowFocus(): void`, and `syncTray(): void`.

- [ ] **Step 1: Write the failing controller tests**

Create `apps/desktop/tests/task-attention.spec.ts`:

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

- [ ] **Step 2: Run the test and confirm it fails because the module is missing**

Run: `pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts`

Expected: FAIL with a module resolution error for `../src/task-attention.ts`.

- [ ] **Step 3: Implement the controller**

Create `apps/desktop/src/task-attention.ts`:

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

- [ ] **Step 4: Run the controller tests and confirm they pass**

Run: `pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts`

Expected: PASS for all five tests.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src/task-attention.ts apps/desktop/tests/task-attention.spec.ts
git commit -m "feat(desktop): add completed-task attention controller"
```

---

### Task 2: Unread tray bitmap, tray switching, and packaging

**Files:**
- Modify: `apps/desktop/scripts/render-tray-icon.ts`
- Create (generated): `apps/desktop/resources/tray-unread-windows.ico`
- Modify: `apps/desktop/src/tray.ts`
- Modify: `apps/desktop/tests/tray-icon.spec.ts`
- Modify: `apps/desktop/tests/tray.spec.ts`
- Modify: `apps/desktop/scripts/electron-builder-config.mjs`
- Modify: `apps/desktop/electron-builder.config.d.mts`
- Modify: `apps/desktop/tests/installer-packaging.spec.ts`

**Interfaces:**
- Produces: `TRAY_ICON_PATHS.unreadOutput`, `renderTrayUnreadIconEntries(svg, sizes?)`, `DesktopTrayOptions.unreadIconPath?`, and `DesktopTray.setUnread(unread: boolean): void`.

- [ ] **Step 1: Add failing asset, tray, and packaging assertions**

In `apps/desktop/tests/tray-icon.spec.ts`, add this test after the existing committed-icon test:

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

In `apps/desktop/tests/tray.spec.ts`, add `readonly setImage = vi.fn()` to `FakeTray`, pass the unread path in `setup`, and add this test:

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

Change `setup` to construct `DesktopTray` with:

```ts
  const tray = new DesktopTray({
    iconPath: 'C:/app/resources/tray.ico',
    unreadIconPath: 'C:/app/resources/tray-unread.ico',
    locale: () => current,
    open,
    quit,
  })
```

In `apps/desktop/tests/installer-packaging.spec.ts`, add this check beside the existing tray assertion:

```ts
      const unreadTrayIcon = config.extraResources.find(resource => resource.to === 'tray-unread.ico')
      if (platform === 'win32') {
        expect(readFileSync(unreadTrayIcon!.from)).toEqual(readFileSync(new URL('../resources/tray-unread-windows.ico', import.meta.url)))
      } else {
        expect(unreadTrayIcon).toBeUndefined()
      }
```

- [ ] **Step 2: Run the three focused tests and confirm they fail**

Run: `pnpm exec vitest run apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/installer-packaging.spec.ts`

Expected: FAIL because `unreadOutput`/the unread resource is missing, `setImage` is absent, and the packaging config has no unread resource.

- [ ] **Step 3: Extend the icon renderer**

In `apps/desktop/scripts/render-tray-icon.ts`, add the unread output path:

```ts
export const TRAY_ICON_PATHS = {
  source: fileURLToPath(new URL('../resources/icon-windows.svg', import.meta.url)),
  output: fileURLToPath(new URL('../resources/tray-windows.ico', import.meta.url)),
  unreadOutput: fileURLToPath(new URL('../resources/tray-unread-windows.ico', import.meta.url)),
} as const
```

Add this exported function after `renderTrayIconEntries`:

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

Replace `main()` with:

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

- [ ] **Step 4: Generate the committed unread icon**

Run: `pnpm --dir apps/desktop run render:tray-icon`

Expected: command exits 0 and writes `apps/desktop/resources/tray-unread-windows.ico`.

- [ ] **Step 5: Extend `DesktopTray`**

Change the electron import to include the image type:

```ts
import { Menu, nativeImage, Tray, type NativeImage } from 'electron'
```

Add this option to `DesktopTrayOptions` after `iconPath`:

```ts
  /** Optional unread-marked bitmap; absent uses iconPath. */
  readonly unreadIconPath?: string
```

Add these fields and constructor bodies:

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

Add this method after the constructor:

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

- [ ] **Step 6: Package the Windows unread bitmap**

In `apps/desktop/scripts/electron-builder-config.mjs`, replace the single Windows tray resource with:

```js
      ...(packagesWindows ? [
        { from: fileURLToPath(new URL('../resources/tray-windows.ico', import.meta.url)), to: 'tray.ico' },
        { from: fileURLToPath(new URL('../resources/tray-unread-windows.ico', import.meta.url)), to: 'tray-unread.ico' },
      ] : []),
```

In `apps/desktop/electron-builder.config.d.mts`, extend the `extraResources` `to` union with `'tray-unread.ico'`.

- [ ] **Step 7: Run the focused tests and confirm they pass**

Run: `pnpm exec vitest run apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/installer-packaging.spec.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/desktop/scripts/render-tray-icon.ts apps/desktop/src/tray.ts apps/desktop/resources/tray-unread-windows.ico apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/scripts/electron-builder-config.mjs apps/desktop/electron-builder.config.d.mts apps/desktop/tests/installer-packaging.spec.ts
git commit -m "feat(desktop): add unread tray icon"
```

---

### Task 3: Preload IPC bridge and main-process wiring

**Files:**
- Modify: `apps/desktop/src/ipc.ts`
- Modify: `apps/desktop/src/preload-app.ts`
- Modify: `apps/desktop/src/main.ts`
- Modify: `apps/desktop/tests/preload-app.spec.ts`
- Modify: `apps/desktop/tests/main-startup.spec.ts`
- Modify: `apps/desktop/tests/welcome-startup.spec.ts`

**Interfaces:**
- Consumes: `DesktopTaskAttention` from Task 1, `DesktopTrayOptions.unreadIconPath` and `setUnread` from Task 2.
- Produces: `DesktopTaskAttentionBridge.setCompletedUnread(count): Promise<void>`, `DESKTOP_IPC.taskAttentionCompletedUnread`, and the main `invoke` handler.

- [ ] **Step 1: Add failing preload and main integration tests**

In `apps/desktop/tests/preload-app.spec.ts`, add:

```ts
it('forwards completed-task unread counts through the product bridge', async () => {
  vi.stubGlobal('location', new URL('dsh-app://app/'))
  await import('../src/preload-app.ts')
  const api = electron.contextBridge.exposeInMainWorld.mock.calls.find(([name]) => name === 'dshDesktop')?.[1] as DshDesktopProductApi
  await api.taskAttention.setCompletedUnread(3)
  expect(electron.ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(DESKTOP_IPC.taskAttentionCompletedUnread, 3)
})
```

In `apps/desktop/tests/main-startup.spec.ts`, add `readonly flashFrame = vi.fn()` to `FakeWindow`, add `readonly setImage = vi.fn()` to `FakeTray`, and add this test after the tray closing test:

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

Update the mocked tray in `apps/desktop/tests/welcome-startup.spec.ts` to expose `setUnread() {}` alongside `relabel()` and `dispose()`.

- [ ] **Step 2: Run the tests and confirm the new expectations fail**

Run: `pnpm exec vitest run apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts`

Expected: FAIL because the bridge field, channel, and handler do not exist.

- [ ] **Step 3: Add the typed IPC surface and preload method**

In `apps/desktop/src/ipc.ts`, add this channel to `DESKTOP_IPC`:

```ts
  taskAttentionCompletedUnread: 'dsh-desktop:task-attention-completed-unread',
```

Add this interface before `DshDesktopProductApi`:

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

Add this field to `DshDesktopProductApi` beside `textures`:

```ts
  readonly taskAttention: DesktopTaskAttentionBridge
```

In `apps/desktop/src/preload-app.ts`, add this field to the returned product object beside `textures`:

```ts
    taskAttention: {
      setCompletedUnread: count => ipcRenderer.invoke(DESKTOP_IPC.taskAttentionCompletedUnread, count) as Promise<void>,
    },
```

- [ ] **Step 4: Wire the main process**

In `apps/desktop/src/main.ts`, import the controller beside the tray import:

```ts
import { DesktopTaskAttention } from './task-attention.ts'
```

After `let tray: DesktopTray | undefined`, add:

```ts
  const taskAttention = new DesktopTaskAttention(() => mainWindow, () => tray)
```

After the `bootFailed` handler, add:

```ts
  ipcMain.handle(DESKTOP_IPC.taskAttentionCompletedUnread, (event, count: unknown) => {
    assertProductSender(event)
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return
    taskAttention.setCompletedUnread(count)
  })
```

In `createMainWindow`, after `window.on('focus', automaticCheck)`, add:

```ts
    window.on('focus', () => { taskAttention.windowFocus() })
```

Add the unread icon path beside `trayIconPath`:

```ts
  const trayUnreadIconPath = development ? join(app.getAppPath(), 'resources', 'tray-unread-windows.ico') : join(process.resourcesPath, 'tray-unread.ico')
```

Pass the unread path for Windows and initialize the tray after creation:

```ts
      tray = new DesktopTray({ iconPath: process.platform === 'linux' ? applicationIconPath : trayIconPath,
        ...(process.platform === 'win32' ? { unreadIconPath: trayUnreadIconPath } : {}),
        locale: currentDesktopLocale,
        open: () => { focusPrimaryWindow() }, quit: () => { app.quit() } })
      taskAttention.syncTray()
```

- [ ] **Step 5: Run the focused tests and confirm they pass**

Run: `pnpm exec vitest run apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/desktop/src/ipc.ts apps/desktop/src/preload-app.ts apps/desktop/src/main.ts apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/main-startup.spec.ts apps/desktop/tests/welcome-startup.spec.ts
git commit -m "feat(desktop): bridge completed-task unread attention"
```

---

### Task 4: Task overview bridge reporting, documentation, and final checks

**Files:**
- Modify: `packages/client/ui-task-overview/src/client/plugin.js`
- Modify: `packages/client/ui-task-overview/tests/task-overview.client.spec.tsx`
- Modify: `packages/client/ui-task-overview/README.md`
- Modify: `packages/client/ui-task-overview/README.zh.md`
- Modify: `packages/client/ui-task-overview/README.i18n.yaml`
- Modify: `apps/desktop/README.md`
- Modify: `apps/desktop/README.zh.md`
- Modify: `apps/desktop/README.i18n.yaml`

**Interfaces:**
- Consumes: optional `window.dshDesktop.taskAttention.setCompletedUnread(count)` from Task 3.
- Produces: completed-unread count changes after each task snapshot publication; no new persisted state.

- [ ] **Step 1: Extend the Client tests to require bridge reporting**

In `packages/client/ui-task-overview/tests/task-overview.client.spec.tsx`, add a helper before `createClient`:

```ts
function installDesktopBridge() {
  const setCompletedUnread = vi.fn(async () => {})
  Object.defineProperty(window, 'dshDesktop', { configurable: true, value: { taskAttention: { setCompletedUnread } } })
  return setCompletedUnread
}
```

In `afterEach`, remove the stub:

```ts
    Reflect.deleteProperty(window, 'dshDesktop')
```

At the start of the completion/toast test, before `createClient`, add `const setCompletedUnread = installDesktopBridge()`. After the toast is visible and before the click, assert:

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1])
```

After the click removes the toast, assert:

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
```

At the start of the automatic-cancellation test, before `createClient`, add `const setCompletedUnread = installDesktopBridge()`. After the new running task clears the completion light, assert:

```ts
    expect(setCompletedUnread.mock.calls.map(([count]) => count)).toEqual([0, 1, 0])
```

The existing failure and no-bridge test cases run without installing `window.dshDesktop`; they must continue to pass through the optional bridge guard.

- [ ] **Step 2: Run the task-overview tests and confirm the new assertions fail**

Run: `pnpm exec vitest run packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts`

Expected: FAIL because `setCompletedUnread` has no calls.

- [ ] **Step 3: Report completed unread counts from the task snapshot**

In `packages/client/ui-task-overview/src/client/plugin.js`, immediately before `publishTaskState`, add:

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

Call `reportTaskAttention()` in `publishTaskState` immediately after updating `taskSnapshot` and before notifying listeners:

```js
        const publishTaskState = (patch) => {
          taskSnapshot = { ...taskSnapshot, ...patch }
          reportTaskAttention()
          for (const listener of [...taskListeners]) listener()
        }
```

- [ ] **Step 4: Run the task-overview tests and confirm they pass**

Run: `pnpm exec vitest run packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts`

Expected: PASS.

- [ ] **Step 5: Update the task-overview and Desktop documentation**

In `packages/client/ui-task-overview/README.md`, add a paragraph after the reminder paragraph:

> On Windows, the Desktop shell mirrors unread completed reminders outside the window: a task that becomes completed while the window is unfocused flashes its taskbar button, and the tray icon shows an unread marker while any completed reminder remains. Focusing the window stops the taskbar flash. Acknowledging the completed reminder, or canceling it by starting a new task in that session, clears the tray marker. Failed and waiting reminders keep their in-window lights only.

Add to the implementation paragraph:

> On Windows, the Client also reports the count of unread completed reminders through the optional `window.dshDesktop.taskAttention` bridge; the Desktop main process owns taskbar flashing and the tray unread icon, and this bridge never persists state.

In `packages/client/ui-task-overview/README.zh.md`, add the equivalent paragraph and implementation sentence in the same positions.

In `apps/desktop/README.md`, add a paragraph after the tray paragraph describing that completed task-overview reminders drive Windows taskbar flashing on background completion and the unread tray bitmap while completed unread alerts remain; include the new `resources/tray-unread-windows.ico` / packaged `resources/tray-unread.ico` names and note that failed and waiting alerts stay in-window. Mirror it in `apps/desktop/README.zh.md`.

- [ ] **Step 6: Refresh bilingual records and run document checks**

Run:

```bash
pnpm run verify-translation-pairing --write packages/client/ui-task-overview/README.md
pnpm run verify-translation-pairing --write apps/desktop/README.md
pnpm run test:docs
```

Expected: both records are written and `test:docs` reports 0 failed gates.

- [ ] **Step 7: Run final focused checks**

Run:

```bash
pnpm exec vitest run apps/desktop/tests/task-attention.spec.ts apps/desktop/tests/tray.spec.ts apps/desktop/tests/tray-icon.spec.ts apps/desktop/tests/installer-packaging.spec.ts apps/desktop/tests/preload-app.spec.ts packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/tests/host.spec.ts
pnpm run build:check
```

Expected: all focused tests pass and `build:check` reports both host and client checks passing.

- [ ] **Step 8: Commit**

```bash
git add packages/client/ui-task-overview/src/client/plugin.js packages/client/ui-task-overview/tests/task-overview.client.spec.tsx packages/client/ui-task-overview/README.md packages/client/ui-task-overview/README.zh.md packages/client/ui-task-overview/README.i18n.yaml apps/desktop/README.md apps/desktop/README.zh.md apps/desktop/README.i18n.yaml
git commit -m "feat(ui-task-overview): sync completed unread to desktop"
```
