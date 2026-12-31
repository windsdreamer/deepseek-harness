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
