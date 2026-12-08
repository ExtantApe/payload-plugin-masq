import type { Config } from 'payload'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ReturnButton } from '../src/client/ReturnButton.js'
import {
  assertBannerColors,
  bannerColorProblems,
  bannerColorsCss,
  checkedBannerColors,
  contrastRatio,
  DEFAULT_BANNER_COLORS,
  MIN_TEXT_CONTRAST,
  MIN_UI_CONTRAST,
  type MasqBannerColorSet,
} from '../src/contrast.js'
import { masqPlugin } from '../src/index.js'

const base = { collections: [{ slug: 'users', auth: true, fields: [] }] } as unknown as Config
const plugin = (o: object) => () => masqPlugin({ canMasquerade: () => true, ...o } as never)(base)

const good: MasqBannerColorSet = { background: '#1e3a5f', text: '#ffffff', buttonBackground: '#ffffff', buttonText: '#1e3a5f' }
const darkGood: MasqBannerColorSet = { background: '#f1e4d3', text: '#2b1a0e', buttonBackground: '#2b1a0e', buttonText: '#f1e4d3' }

describe('contrast ratio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#fff', '#fff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2) // the well-known just-failing gray
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2) // the well-known just-passing gray
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(contrastRatio('#000000', '#ffffff'), 8)
  })
})

describe('default banner colors, used unless the host passes bannerColors', () => {
  // The fixed hex values are the same in light and dark, so one pass covers both modes.
  for (const mode of ['light', 'dark']) {
    it(`pass WCAG 2.2 AA in ${mode} mode`, () => {
      const d = DEFAULT_BANNER_COLORS
      expect(contrastRatio(d.text, d.background)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST)
      expect(contrastRatio(d.buttonText, d.buttonBackground)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST)
      expect(contrastRatio(d.buttonBackground, d.background)).toBeGreaterThanOrEqual(MIN_UI_CONTRAST)
      expect(bannerColorProblems(d)).toEqual([])
    })
  }

  it('cannot be changed after the check', () => {
    expect(Object.isFrozen(DEFAULT_BANNER_COLORS)).toBe(true)
  })
})

describe('the banner never mixes color sources', () => {
  const button = () => renderToStaticMarkup(React.createElement(ReturnButton, { stopPath: '/api/users/masq/stop' }))

  it('the return button uses the fixed colors as literal hex and reads no CSS variable', () => {
    const out = button()
    expect(out).toContain('data-masq-return=""')
    expect(out).toContain(`border:1px solid ${DEFAULT_BANNER_COLORS.text}`)
    expect(out).toContain(`background:${DEFAULT_BANNER_COLORS.buttonBackground}`)
    expect(out).toContain(`color:${DEFAULT_BANNER_COLORS.buttonText}`)
    expect(out).not.toContain('var(')
  })

  it('a partial palette, or an invalid variable value, cannot reach the banner: no source file reads a color variable', async () => {
    // A site with --palette-primary and no --palette-on-primary, or with --masq-banner-bg set to nonsense, changes a
    // color only if the banner reads those variables. It reads none, so it keeps the fixed set in full.
    const { readFile } = await import('node:fs/promises')
    const comments = new RegExp('/\\*[\\s\\S]*?\\*/|//.*$', 'gm')
    for (const file of ['contrast.ts', 'rsc/MasqueradeBanner.tsx', 'client/ReturnButton.tsx']) {
      const code = (await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')).replace(comments, '')
      expect(code, file).not.toMatch(/var\(|--palette-|--masq-/)
    }
  })

  it('host colors are written as one whole set of literal values, never as variables', () => {
    for (const css of [bannerColorsCss({ light: good }), bannerColorsCss({ dark: darkGood }), bannerColorsCss({ light: good, dark: darkGood })]) {
      expect(css).not.toMatch(/var\(|--/)
      // Each set is written as five values: its four colors, plus the border in its text color.
      expect(css.match(/#[0-9a-f]{6}!important/g)!.length % 5).toBe(0)
    }
  })
})

describe('colors a host supplies', () => {
  it('keeps passing sets, in light and dark', () => {
    expect(plugin({ bannerColors: { light: good } })).not.toThrow()
    expect(plugin({ bannerColors: { light: good, dark: darkGood } })).not.toThrow()
    expect(plugin({ bannerColors: { dark: darkGood } })).not.toThrow()
    expect(plugin({ bannerColors: { light: { ...good, background: '#123', buttonText: '#123', text: '#FFF' } } })).not.toThrow()
  })

  it('refuses text under 4.5:1, naming the pair and the ratio', () => {
    expect(plugin({ bannerColors: { light: { ...good, text: '#8a9bb0' } } })).toThrow(/bannerColors\.light refused: banner text on its background is \d\.\d\d:1, under the 4\.5:1/)
    expect(plugin({ bannerColors: { light: good, dark: { ...darkGood, buttonText: '#4a3a2a' } } })).toThrow(/bannerColors\.dark refused: button text/)
  })

  it('refuses a button that blends into the banner (under 3:1)', () => {
    const blend = { background: '#1e3a5f', text: '#ffffff', buttonBackground: '#2a4a73', buttonText: '#ffffff' }
    expect(bannerColorProblems(blend).join()).toContain('button against the banner')
    expect(plugin({ bannerColors: { light: blend } })).toThrow(/button against the banner/)
  })

  it('accepts exactly the limits and refuses just under them', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST)
    expect(bannerColorProblems({ background: '#767676', text: '#ffffff', buttonBackground: '#ffffff', buttonText: '#767676' })).toEqual([])
    expect(bannerColorProblems({ background: '#777777', text: '#ffffff', buttonBackground: '#ffffff', buttonText: '#767676' })).not.toEqual([])
  })

  it('refuses anything that is not a plain hex color, so nothing else reaches the page', () => {
    for (const bad of ['red', 'rgb(0,0,0)', '#12', '#12345', '#gggggg', 'var(--x)', '#000000;} body{display:none', '', 5, null, undefined]) {
      expect(plugin({ bannerColors: { light: { ...good, background: bad } } })).toThrow(/background must be a hex color/)
    }
  })

  it('refuses malformed options', () => {
    for (const bad of [null, 'dark', [], {}, { light: null }, { light: 'x' }, { light: [] }, { lite: good }, { light: good, extra: good }]) {
      expect(plugin({ bannerColors: bad })).toThrow(/bannerColors/)
    }
    expect(() => assertBannerColors(undefined)).not.toThrow()
  })

  it('keeps the checked colors in the options the banner reads', () => {
    const out = masqPlugin({ canMasquerade: () => true, bannerColors: { light: good } })(base) as Config
    expect((out.custom!.masq as { bannerColors: unknown }).bannerColors).toEqual({ light: good })
    const none = masqPlugin({ canMasquerade: () => true })(base) as Config
    expect((none.custom!.masq as { bannerColors?: unknown }).bannerColors).toBeUndefined()
  })

  it('writes CSS for light and dark; light alone serves both modes', () => {
    expect(bannerColorsCss(undefined)).toBe('')
    const lightRules =
      '[data-masq-banner]{background:#1e3a5f!important;color:#ffffff!important}' +
      '[data-masq-banner] [data-masq-return]{background:#ffffff!important;color:#1e3a5f!important;border-color:#ffffff!important}'
    const darkRules =
      '[data-theme="dark"] [data-masq-banner]{background:#f1e4d3!important;color:#2b1a0e!important}' +
      '[data-theme="dark"] [data-masq-banner] [data-masq-return]{background:#2b1a0e!important;color:#f1e4d3!important;border-color:#2b1a0e!important}'
    expect(bannerColorsCss({ light: good })).toBe(lightRules)
    expect(bannerColorsCss({ light: good, dark: darkGood })).toBe(lightRules + darkRules)
    // Dark alone: light mode keeps the fixed colors in full.
    expect(bannerColorsCss({ dark: darkGood })).toBe(darkRules)
  })

  it('writes nothing for a set that fails, even if one got past start-up', () => {
    expect(bannerColorsCss({ light: { ...good, text: '#8a9bb0' } })).toBe('')
    // One failing set drops both, so the banner never shows a host set in one mode beside a refused one.
    expect(bannerColorsCss({ light: good, dark: { ...darkGood, text: '#ffffff' } })).toBe('')
    expect(bannerColorsCss({ light: { ...good, text: 'red;}x{' } } as never)).toBe('')
    expect(bannerColorsCss({} as never)).toBe('')
    expect(bannerColorsCss('x' as never)).toBe('')
  })
})

describe('host colors are read once', () => {
  const MARKUP = '#fff}</style><script>alert(1)</script>'
  /** A set whose `text` answers a passing color on the first read and something else on every later read. */
  const shifty = (later: string) => {
    let reads = 0
    const set = {
      ...good,
      get text() {
        reads += 1
        return reads === 1 ? '#ffffff' : later
      },
    }
    return { set, reads: () => reads }
  }

  it('start-up keeps a frozen copy of what it checked, and a getter that changes afterwards is never asked again', () => {
    for (const later of [MARKUP, '#1e3a5f']) {
      const { set, reads } = shifty(later)
      const out = masqPlugin({ canMasquerade: () => true, bannerColors: { light: set } })(base) as Config
      const kept = (out.custom!.masq as { bannerColors: { light: MasqBannerColorSet } }).bannerColors
      expect(reads()).toBe(1)
      expect(kept.light === set).toBe(false) // compared by hand: a matcher would read the getter to print it
      expect(kept.light).toEqual(good)
      expect(Object.isFrozen(kept)).toBe(true)
      expect(Object.isFrozen(kept.light)).toBe(true)
      // The banner writes from the copy, as often as it renders.
      const first = bannerColorsCss(kept)
      expect(bannerColorsCss(kept)).toBe(first)
      expect(first).toBe(bannerColorsCss({ light: good }))
      expect(first).not.toContain('script')
      expect(reads()).toBe(1)
    }
  })

  it('the CSS writer reads each value once too, so what it checks is what it writes', () => {
    // Later reads would give markup, or a text color that fails against the background.
    for (const later of [MARKUP, '#1e3a5f']) {
      const { set, reads } = shifty(later)
      const css = bannerColorsCss({ light: set })
      expect(reads()).toBe(1)
      expect(css).toBe(bannerColorsCss({ light: good }))
      // Asked again, the getter now gives the bad value, and that is refused whole.
      expect(bannerColorsCss({ light: set })).toBe('')
    }
  })

  it('a light or dark getter is read once as well', () => {
    let reads = 0
    const colors = {
      get light() {
        reads += 1
        return reads === 1 ? good : { ...good, text: MARKUP }
      },
    }
    expect(checkedBannerColors(colors)).toEqual({ light: good })
    expect(reads).toBe(1)
    expect(() => checkedBannerColors(colors)).toThrow(/text must be a hex color/)
  })
})
