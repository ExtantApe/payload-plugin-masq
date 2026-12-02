import { describe, expect, it } from 'vitest'

import { pickText } from '../src/text.js'

describe('pickText', () => {
  it('returns a string as is, and null for blank or unusable values', () => {
    expect(pickText('Hi')).toBe('Hi')
    for (const v of [undefined, null, '', '  ', 5, {}, { en: '' }, { en: 3 }]) expect(pickText(v, 'en')).toBeNull()
  })
  it('picks the exact language, then the base language, then en, then the first', () => {
    const t = { en: 'Hello', fr: 'Bonjour', 'pt-BR': 'Olá' }
    expect(pickText(t, 'fr')).toBe('Bonjour')
    expect(pickText(t, 'FR-ca')).toBe('Bonjour')
    expect(pickText(t, 'pt-br')).toBe('Olá')
    expect(pickText(t, 'de')).toBe('Hello')
    expect(pickText({ fr: 'Bonjour' }, 'de')).toBe('Bonjour')
    expect(pickText(t, undefined)).toBe('Hello')
  })
})
