/** Task overview browser plugin entry. */
import { apply as pluginApply, inject } from './plugin.js'

export { inject }
export const apply: (ctx: unknown) => void = pluginApply
