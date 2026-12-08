/** A line of text for the Masquerade view: one string, or one string per language code (`{ en: '…', fr: '…' }`). */
export type MasqText = string | Record<string, string>

/** Shown above the user search when the host has set up `onStart`. `onStop` alone doesn't count: it doesn't run on a timeout, a fail-closed stop or a throw. */
export const DEFAULT_LOGGED_HINT = 'This session is logged.'

/**
 * Picks the line for a language: the exact code, then its base language (`fr-CA` gives `fr`), then `en`, then the
 * first one given. Returns null for anything that isn't a non-empty string, so a bad value shows nothing.
 */
export function pickText(text: unknown, language?: string | null): string | null {
  if (typeof text === 'string') return text.trim() ? text : null
  if (!text || typeof text !== 'object') return null
  const map = text as Record<string, unknown>
  const lang = (language ?? '').toLowerCase()
  const keys = Object.keys(map)
  const find = (code: string) => keys.find((k) => k.toLowerCase() === code)
  const key = find(lang) ?? find(lang.split('-')[0]!) ?? find('en') ?? keys[0]
  const value = key === undefined ? undefined : map[key]
  return typeof value === 'string' && value.trim() ? value : null
}

/**
 * The logged line for a language, or null when none should show. `false` hides it; the host's own wording shows
 * whatever they set; with no wording, the default shows only when `onStart` is set, because Masq writes no log itself.
 * Used by the Masquerade view and the account-page button, so both say the same thing under the same rule.
 */
export function loggedHintFor(opts: { loggedHint?: unknown; onStart?: unknown }, language?: string | null): string | null {
  if (opts.loggedHint === false) return null
  if (opts.loggedHint !== undefined) return pickText(opts.loggedHint, language)
  return typeof opts.onStart === 'function' ? DEFAULT_LOGGED_HINT : null
}

/** True for a non-empty string, or a plain object with at least one key whose values are all non-empty strings. */
export function isValidText(v: unknown): boolean {
  if (typeof v === 'string') return v.trim() !== ''
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const values = Object.values(v)
  return values.length > 0 && values.every((x) => typeof x === 'string' && x.trim() !== '')
}
