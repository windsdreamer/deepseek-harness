import { WINDOWS_CAPTION_CONTROLS_WIDTH, WINDOWS_TITLEBAR_HEIGHT } from './windows-layout.ts'
/** Workspace caption layout and menus for Windows and Linux. */
import { installLinuxCaption, LINUX_CAPTION_CONTROL_WIDTH } from './linux-caption.ts'
import { syncWindowsAppearance } from './preload-windows.ts'
import { installCaptionMenu } from './preload-menu.ts'

/** Air between the tab strip and the caption controls. */
const CAPTION_CONTROLS_GAP = 8

/** Share the workspace menu and caption geometry while keeping native overlay colors on Windows. */
export function installWorkspaceCaption(): void {
  if (process.platform !== 'win32' && process.platform !== 'linux') return
  const mark = (): void => {
    const root = document.documentElement
    root.dataset.windowsTitlebar = ''
    root.style.setProperty('--dsh-windows-titlebar-height', `${WINDOWS_TITLEBAR_HEIGHT}px`)
  }
  // The root can be absent before the HTML parser creates it.
  if ((document.documentElement as HTMLElement | null) !== null) mark()
  const install = (): void => {
    mark()
    const root = document.documentElement
    const controlsWidth = process.platform === 'win32'
      ? WINDOWS_CAPTION_CONTROLS_WIDTH
      : 3 * LINUX_CAPTION_CONTROL_WIDTH
    // Fullscreen hides the native/Linux controls; keep only the leading controls' inset.
    const syncControlsWidth = (): void => {
      const width = root.hasAttribute('data-fullscreen') ? 0 : controlsWidth + CAPTION_CONTROLS_GAP
      root.style.setProperty('--dsh-windows-controls-width', `${width}px`)
    }
    const fullscreen = new MutationObserver(syncControlsWidth)
    fullscreen.observe(root, { attributes: true, attributeFilter: ['data-fullscreen'] })
    syncControlsWidth()
    const menu = installCaptionMenu()
    const language = new MutationObserver(() => { menu.update() })
    language.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    window.addEventListener('pagehide', () => {
      language.disconnect()
      fullscreen.disconnect()
      root.style.removeProperty('--dsh-windows-controls-width')
      menu.dispose()
    }, { once: true })
    if (process.platform === 'linux') {
      installLinuxCaption()
      return
    }
    syncWindowsAppearance()
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', install, { once: true })
  else install()
}
