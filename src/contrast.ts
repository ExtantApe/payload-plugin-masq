/*
 * Colors for the banner and its Return button, and the WCAG 2.2 AA check they have to pass.
 *
 * The banner reads four CSS variables, each with a fallback chain: `--masq-*`, then Color Theory's `--palette-*`
 * token, then Payload's `--theme-*` token, then a fixed hex. Masq doesn't import Color Theory; only the token names
 * are shared. A host that supplies hex colors through the `bannerColors` option has them checked at start-up.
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

/** The last fallback in each chain. These pass AA in light and dark, and a test keeps them honest. */
export const DEFAULT_BANNER_COLORS: MasqBannerColorSet = {
  background: '#7c2d12',
  text: '#ffffff',
  buttonBackground: '#ffffff',
  buttonText: '#7c2d12',
}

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

/** Throws, naming the failing pair, when the banner colors are malformed or fail WCAG 2.2 AA. Refusing is the only outcome: a failing set is never used. */
export function assertBannerColors(colors: unknown): void {
  if (colors === undefined) return
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) throw new Error('payload-plugin-masq: bannerColors must be an object with light and/or dark')
  const c = colors as Record<string, unknown>
  const extra = Object.keys(c).filter((k) => k !== 'light' && k !== 'dark')
  if (extra.length) throw new Error(`payload-plugin-masq: bannerColors has no "${extra[0]}"; use light and dark`)
  if (c.light === undefined && c.dark === undefined) throw new Error('payload-plugin-masq: bannerColors needs light, dark or both')
  for (const mode of ['light', 'dark'] as const) {
    if (c[mode] === undefined) continue
    const problems = bannerColorProblems(c[mode])
    if (problems.length) throw new Error(`payload-plugin-masq: bannerColors.${mode} refused: ${problems.join('; ')}`)
  }
}

const chain = (masq: string, palette: string, theme: string, hex: string) => `var(${masq}, var(${palette}, var(${theme}, ${hex})))`

/** The banner's colors as CSS values: `--masq-*`, then Color Theory, then Payload, then the fixed hex. */
export const BANNER_VARS = {
  background: chain('--masq-banner-bg', '--palette-primary', '--theme-elevation-1000', DEFAULT_BANNER_COLORS.background),
  text: chain('--masq-banner-text', '--palette-on-primary', '--theme-elevation-0', DEFAULT_BANNER_COLORS.text),
  buttonBackground: chain('--masq-button-bg', '--palette-surface', '--theme-elevation-0', DEFAULT_BANNER_COLORS.buttonBackground),
  buttonText: chain('--masq-button-text', '--palette-text', '--theme-elevation-1000', DEFAULT_BANNER_COLORS.buttonText),
} as const

const decl = (s: MasqBannerColorSet) =>
  `--masq-banner-bg:${s.background};--masq-banner-text:${s.text};--masq-button-bg:${s.buttonBackground};--masq-button-text:${s.buttonText};`

/**
 * CSS for colors the host passed in. Only values that passed the check (hex only) are written, so nothing else can
 * reach the style element. Returns an empty string when the host gave none, or when a set fails the check.
 */
export function bannerColorsCss(colors: MasqBannerColors | undefined): string {
  if (!colors || (!colors.light && !colors.dark)) return ''
  if ([colors.light, colors.dark].some((s) => s && bannerColorProblems(s).length)) return ''
  let css = ''
  if (colors.light) css += `[data-masq-banner]{${decl(colors.light)}}`
  const dark = colors.dark ?? colors.light
  if (dark) css += `[data-theme="dark"] [data-masq-banner]{${decl(dark)}}`
  return css
}
