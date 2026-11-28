import type { MasqPermissionArgs, MasqPhase, ResolvedMasqOptions } from './types.js'

/** Only an answer of exactly `true` passes; anything else, a thrown error included, is no. */
export async function exactlyTrue(check: () => unknown): Promise<boolean> {
  try {
    return (await check()) === true
  } catch {
    return false
  }
}

/**
 * `canMasquerade` answered exactly `true`: a truthy value or an error is a no. The phase is a separate argument
 * set by the caller in this plugin, and it is written last, so nothing in `args` can change it.
 */
export const mayMasquerade = (opts: Pick<ResolvedMasqOptions, 'canMasquerade'>, phase: MasqPhase, args: Omit<MasqPermissionArgs, 'phase'>) =>
  exactlyTrue(() => opts.canMasquerade({ ...args, phase }))
