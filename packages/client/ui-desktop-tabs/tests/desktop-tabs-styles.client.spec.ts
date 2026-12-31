/** Status lights: online, offline, and the blinking yellow in-progress dot. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/DesktopTabs.module.css', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

/**
 * Read the first rule for an exact selector, independently of CSS-module names.
 * @param selector - Selector whose declarations are inspected.
 * @returns Whitespace-normalized declarations, or undefined when absent.
 */
function rule(selector: string): string | undefined {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selectors = '', body = '']) => [selectors, body.trim().replace(/\s+/g, ' ')] as const)
    .find(([selectors]) => selectors.split(',').some(value => value.trim() === selector))?.[1]
}

/**
 * The body of the reduced-motion block.
 * @returns Concatenated declarations of matching at-rule blocks.
 */
function reducedMotion(): string {
  return [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/gu)].map(([, body = '']) => body).join(' ')
}

describe('DesktopTabs.module.css', () => {
  it('blinks the yellow in-progress light and leaves reduced motion static', () => {
    const loading = rule(".status[data-tab-status='loading']")
    expect(loading).toContain('background: var(--dsw-alias-state-warn-primary);')
    expect(loading).toContain('animation: dsh-desktop-tab-status-blink')
    expect(css).toContain('@keyframes dsh-desktop-tab-status-blink')
    expect(css).toMatch(/50%\s*\{\s*opacity:\s*0\.2;\s*\}/u)
    expect(reducedMotion().replace(/\s+/g, ' ')).toContain(".status[data-tab-status='loading'] { animation: none; }")
  })

  it('keeps the online and offline lights on the success and error tokens', () => {
    expect(rule(".status[data-tab-status='online']")).toContain('background: var(--dsw-alias-state-success-primary);')
    expect(rule(".status[data-tab-status='offline']")).toContain('background: var(--dsw-alias-state-error-primary);')
  })
})
