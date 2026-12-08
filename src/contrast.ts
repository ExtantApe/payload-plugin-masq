/*
 * Colors for the banner and its Return button, and the WCAG 2.2 AA check they have to pass.
 *
 * The banner uses one complete set of four colors: the fixed set below, or a set the host passed in the
 * `bannerColors` option, which is checked at start-up. It reads no CSS variables. A `var()` chain falls back one
 * color at a time, so a site that defines some variables and not others, or gives one an invalid value, would get a
 * banner color from one source and a text color from another, and nothing could check that pair.
 */

export type MasqBannerColorSet = {
  /** Banner background. */
  background: string
  /** Banner text. */
  text: string
  /** Return button background. */
  buttonBackground: string
  /** Return button text. */
  buttonText: string
}

export type MasqBannerColors = {
  /** Used in light mode, and in dark mode too unless `dark` is given. */
  light?: MasqBannerColorSet
  /** Used when `data-theme="dark"` is set on an ancestor, as Payload and Color Theory both do. */
  dark?: MasqBannerColorSet
}

/** The colors used unless the host passes `bannerColors`. These pass AA, and a test keeps them honest. */
export const DEFAULT_BANNER_COLORS: Readonly<MasqBannerColorSet> = Object.freeze({
  background: '#7c2d12',
  text: '#ffffff',
  buttonBackground: '#ffffff',
  buttonText: '#7c2d12',
})

/** Minimum contrast for text (WCAG 1.4.3). */
export const MIN_TEXT_CONTRAST = 4.5
/** Minimum contrast for a user interface part against its surroundings (WCAG 1.4.11). */
export const MIN_UI_CONTRAST = 3

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v)
}

function channels(hex: string): [number, number, number] {
  const h = hex.slice(1)
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number]
}

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two hex colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const KEYS = ['background', 'text', 'buttonBackground', 'buttonText'] as const

/** The problems with a color set, in plain words. An empty list means it passes. */
export function bannerColorProblems(set: unknown): string[] {
  if (!set || typeof set !== 'object' || Array.isArray(set)) return ['must be an object with background, text, buttonBackground and buttonText']
  const s = set as Record<string, unknown>
  const bad = KEYS.filter((k) => !isHexColor(s[k]))
  if (bad.length) return bad.map((k) => `${k} must be a hex color such as #7c2d12`)
  const c = s as MasqBannerColorSet
  const out: string[] = []
  const check = (label: string, a: string, b: string, min: number) => {
    const r = contrastRatio(a, b)
    if (r < min) out.push(`${label} is ${r.toFixed(2)}:1, under the ${min}:1 minimum`)
  }
  check('banner text on its background', c.text, c.background, MIN_TEXT_CONTRAST)
  check('button text on its background', c.buttonText, c.buttonBackground, MIN_TEXT_CONTRAST)
  check('button against the banner', c.buttonBackground, c.background, MIN_UI_CONTRAST)
  return out
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/**
 * Reads the host's banner colors once, checks what it read, and returns frozen copies of exactly those strings.
 * Everything after start-up uses the copies, so a getter or a later change to the host's object can't swap in a value
 * that was never checked. Throws, naming the failing pair, when a set is malformed or fails WCAG 2.2 AA. Refusing is
 * the only outcome: a failing set is never used. Returns undefined when the host gave none.
 */
export function checkedBannerColors(colors: unknown): Readonly<MasqBannerColors> | undefined {
  if (colors === undefined) return undefined
  if (!isObject(colors)) throw new Error('payload-plugin-masq: bannerColors must be an object with light and/or dark')
  const extra = Object.keys(colors).filter((k) => k !== 'light' && k !== 'dark')
  if (extra.length) throw new Error(`payload-plugin-masq: bannerColors has no "${extra[0]}"; use light and dark`)
  const out: MasqBannerColors = {}
  for (const mode of ['light', 'dark'] as const) {
    const given = colors[mode]
    if (given === undefined) continue
    // One read per value. The check below, and everything later, sees only this copy.
    const copy: unknown = isObject(given) ? Object.fromEntries(KEYS.map((k) => [k, given[k]])) : given
    const problems = bannerColorProblems(copy)
    if (problems.length) throw new Error(`payload-plugin-masq: bannerColors.${mode} refused: ${problems.join('; ')}`)
    out[mode] = Object.freeze(copy as MasqBannerColorSet)
  }
  if (!out.light && !out.dark) throw new Error('payload-plugin-masq: bannerColors needs light, dark or both')
  return Object.freeze(out)
}

/** Throws when the banner colors are malformed or fail WCAG 2.2 AA. The same check as `checkedBannerColors`. */
export function assertBannerColors(colors: unknown): void {
  checkedBannerColors(colors)
}

const rules = (scope: string, s: MasqBannerColorSet) =>
  `${scope}[data-masq-banner]{background:${s.background}!important;color:${s.text}!important}` +
  `${scope}[data-masq-banner] [data-masq-return]{background:${s.buttonBackground}!important;color:${s.buttonText}!important;border-color:${s.text}!important}`

/**
 * CSS for colors the host passed in, written as plain hex values that replace the fixed colors as a whole set. The
 * values are copied and checked again here, and only the copies are written, so nothing unchecked can reach the style
 * element. `light` applies in both modes unless `dark` is given. Returns an empty string when the host gave none or
 * when a set fails the check; the banner then keeps the fixed colors in full.
 */
export function bannerColorsCss(colors: MasqBannerColors | undefined): string {
  let checked: Readonly<MasqBannerColors> | undefined
  try {
    checked = checkedBannerColors(colors)
  } catch {
    return ''
  }
  if (!checked) return ''
  return (checked.light ? rules('', checked.light) : '') + (checked.dark ? rules('[data-theme="dark"] ', checked.dark) : '')
}

