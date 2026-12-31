/** Desktop system tray: the always-present way back to a hidden window and the explicit quit entry. */

import { Menu, nativeImage, Tray, type NativeImage } from 'electron'
import type { DesktopLocale } from './locale.ts'

/** Main-process actions the tray triggers; both run the same paths as the window and application menu. */
export interface DesktopTrayOptions {
  /** Windows multi-size ICO or Linux application PNG. */
  readonly iconPath: string
  /** Optional unread-marked bitmap; absent uses iconPath. */
  readonly unreadIconPath?: string
  readonly locale: () => DesktopLocale
  /** Show and focus the primary window. */
  readonly open: () => void
  /** Request quit through the same confirmation as every other quit entry. */
  readonly quit: () => void
}

/** Tray icon present for the whole run, not only while the window is hidden. */
export class DesktopTray {
  private tray: Tray | undefined
  private readonly normalImage: NativeImage
  private readonly unreadImage: NativeImage | undefined
  private unread = false

  /** @param options - Icon path, locale reader, and the open and quit actions. */
  constructor(private readonly options: DesktopTrayOptions) {
    this.normalImage = nativeImage.createFromPath(options.iconPath)
    this.unreadImage = options.unreadIconPath === undefined ? undefined : nativeImage.createFromPath(options.unreadIconPath)
    const tray = new Tray(this.normalImage)
    this.tray = tray
    tray.on('click', () => { options.open() })
    this.relabel()
  }

  /**
   * Select the normal or unread-marked image without changing the menu or tooltip.
   * @param unread - Whether completed task reminders are unread.
   */
  setUnread(unread: boolean): void {
    if (this.unread === unread) return
    this.unread = unread
    this.tray?.setImage(unread ? this.unreadImage ?? this.normalImage : this.normalImage)
  }

  /** Rebuild the tooltip and context menu in the current locale. */
  relabel(): void {
    const tray = this.tray
    if (tray === undefined) return
    const { messages } = this.options.locale()
    tray.setToolTip(messages.aboutProduct)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: messages.openApplication, click: () => { this.options.open() } },
      { type: 'separator' },
      { label: messages.quitApplication, click: () => { this.options.quit() } },
    ]))
  }

  /** Remove the icon; called once the quit is confirmed so no dead icon outlives the process. */
  dispose(): void {
    const tray = this.tray
    this.tray = undefined
    tray?.destroy()
  }
}
