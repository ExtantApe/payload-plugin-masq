import { describe, expect, it } from 'vitest'

import { DEFAULT_LOGGED_HINT, loggedHintFor, pickText } from '../src/text.js'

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

describe('loggedHintFor', () => {
  const onStart = () => undefined
  it('says nothing by default, or with only onStop, because Masq writes no log itself', () => {
    expect(loggedHintFor({})).toBeNull()
    expect(loggedHintFor({ onStop: onStart } as never)).toBeNull()
  })
  it('gives the default line only when onStart is a function', () => {
    expect(loggedHintFor({ onStart })).toBe(DEFAULT_LOGGED_HINT)
    for (const v of [true, 'yes', 1, {}]) expect(loggedHintFor({ onStart: v })).toBeNull()
  })
  it('hides it for false, even with onStart', () => {
    expect(loggedHintFor({ onStart, loggedHint: false })).toBeNull()
  })
  it('shows the host wording either way, picked by language, and nothing for a blank value', () => {
    expect(loggedHintFor({ loggedHint: 'Recorded.' })).toBe('Recorded.')
    expect(loggedHintFor({ loggedHint: { en: 'Recorded.', fr: 'Enregistré.' } }, 'fr-CA')).toBe('Enregistré.')
    // A blank value shows nothing rather than falling back to the default (start-up refuses one anyway).
    expect(loggedHintFor({ onStart, loggedHint: '  ' })).toBeNull()
  })
})
