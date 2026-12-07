import type { Config } from 'payload'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ReturnButton } from '../src/client/ReturnButton.js'
import {
  assertBannerColors,
  BANNER_VARS,
  bannerColorProblems,
  bannerColorsCss,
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

describe('default banner colors, the last fallback in every chain', () => {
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

  it('are the hex values the CSS chains end in', () => {
    expect(BANNER_VARS.background).toMatch(new RegExp(`${DEFAULT_BANNER_COLORS.background}\\)+$`))
    expect(BANNER_VARS.text).toMatch(new RegExp(`${DEFAULT_BANNER_COLORS.text}\\)+$`))
    expect(BANNER_VARS.buttonBackground).toMatch(new RegExp(`${DEFAULT_BANNER_COLORS.buttonBackground}\\)+$`))
    expect(BANNER_VARS.buttonText).toMatch(new RegExp(`${DEFAULT_BANNER_COLORS.buttonText}\\)+$`))
  })
})

describe('the CSS variable chains', () => {
  it('read --masq-*, then Color Theory, then Payload, then the hex', () => {
    expect(BANNER_VARS.background).toBe('var(--masq-banner-bg, var(--palette-primary, var(--theme-elevation-1000, #7c2d12)))')
    expect(BANNER_VARS.text).toBe('var(--masq-banner-text, var(--palette-on-primary, var(--theme-elevation-0, #ffffff)))')
    expect(BANNER_VARS.buttonBackground).toBe('var(--masq-button-bg, var(--palette-surface, var(--theme-elevation-0, #ffffff)))')
    expect(BANNER_VARS.buttonText).toBe('var(--masq-button-text, var(--palette-text, var(--theme-elevation-1000, #7c2d12)))')
  })

  it('reach the return button', () => {
    const out = renderToStaticMarkup(React.createElement(ReturnButton, { stopPath: '/api/users/masq/stop' }))
    expect(out).toContain('var(--masq-button-bg')
    expect(out).toContain('var(--masq-button-text')
    expect(out).toContain('var(--masq-banner-text')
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

  it('writes CSS for light and dark; one set serves both', () => {
    expect(bannerColorsCss(undefined)).toBe('')
    const both = bannerColorsCss({ light: good, dark: darkGood })
    expect(both).toContain('[data-masq-banner]{--masq-banner-bg:#1e3a5f;')
    expect(both).toContain('[data-theme="dark"] [data-masq-banner]{--masq-banner-bg:#f1e4d3;')
    const one = bannerColorsCss({ light: good })
    expect(one.match(/--masq-banner-bg:#1e3a5f/g)).toHaveLength(2)
  })

  it('writes nothing for a set that fails, even if one got past start-up', () => {
    expect(bannerColorsCss({ light: { ...good, text: '#8a9bb0' } })).toBe('')
    expect(bannerColorsCss({ light: good, dark: { ...darkGood, text: '#ffffff' } })).toBe('')
    expect(bannerColorsCss({ light: { ...good, text: 'red;}x{' } } as never)).toBe('')
  })
})
