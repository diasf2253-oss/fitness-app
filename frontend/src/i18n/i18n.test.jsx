/**
 * The translation layer: every key exists in all three languages with the
 * same {placeholders}, plurals have their forms, and the helper behaves
 * (fallbacks, interpolation, number/date formatting).
 */
import React from 'react'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LANGUAGE, LANGUAGES, MESSAGES, formatDate, formatNumber, interpolate,
  normalizeLanguage, translate,
} from './index'
import { LANGUAGE_CODES } from '../local/settingsRules'

const PLURAL_FORMS = ['one', 'other']

/** {"a.b": "text" | {one, other}} — a plural object is one leaf. */
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    const isPlural = v && typeof v === 'object' && Object.keys(v).every(f => PLURAL_FORMS.includes(f))
    if (v && typeof v === 'object' && !isPlural) flatten(v, key, out)
    else out[key] = v
  }
  return out
}

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
const leafPlaceholders = v => (typeof v === 'string' ? placeholders(v)
  : [...new Set(Object.values(v).flatMap(placeholders))].sort())

const english = flatten(MESSAGES.en)

describe('message files', () => {
  it('cover the same three languages everywhere', () => {
    expect(LANGUAGES.map(l => l.code)).toEqual(Object.keys(MESSAGES))
    expect(LANGUAGE_CODES).toEqual(Object.keys(MESSAGES))
  })

  for (const { code } of LANGUAGES.filter(l => l.code !== DEFAULT_LANGUAGE)) {
    const other = flatten(MESSAGES[code])

    it(`${code} has every English key and no extras`, () => {
      expect(Object.keys(other).filter(k => !(k in english))).toEqual([])
      expect(Object.keys(english).filter(k => !(k in other))).toEqual([])
    })

    it(`${code} uses the same {placeholders} as English`, () => {
      const mismatched = Object.keys(english).filter(k => k in other &&
        JSON.stringify(leafPlaceholders(english[k])) !== JSON.stringify(leafPlaceholders(other[k])))
      expect(mismatched).toEqual([])
    })
  }

  it('every value is a non-empty string or a complete plural', () => {
    for (const { code } of LANGUAGES) {
      for (const [key, v] of Object.entries(flatten(MESSAGES[code]))) {
        if (typeof v === 'string') expect(v.trim(), `${code} ${key}`).not.toBe('')
        else expect(Object.keys(v).sort(), `${code} ${key}`).toEqual(PLURAL_FORMS)
      }
    }
  })
})

describe('translate', () => {
  it('looks up nested keys per language', () => {
    expect(translate('en', 'nav.settings')).toBe('Settings')
    expect(translate('pt-BR', 'nav.settings')).toBe('Ajustes')
    expect(translate('de', 'nav.settings')).toBe('Einstellungen')
  })

  it('treats unknown or empty languages as English', () => {
    expect(normalizeLanguage(null)).toBe('en')
    expect(normalizeLanguage('fr')).toBe('en')
    expect(translate(undefined, 'nav.settings')).toBe('Settings')
  })

  it('shows the key itself when a key is missing everywhere', () => {
    expect(translate('de', 'no.such.key')).toBe('no.such.key')
  })

  it('fills placeholders and picks plural forms', () => {
    expect(translate('en', 'health.freshness.daysAgo', { count: 1 })).toBe('1 day ago')
    expect(translate('en', 'health.freshness.daysAgo', { count: 3 })).toBe('3 days ago')
    expect(translate('pt-BR', 'health.freshness.daysAgo', { count: 3 })).toBe('há 3 dias')
    expect(translate('de', 'health.freshness.daysAgo', { count: 1 })).toBe('vor 1 Tag')
  })

  it('keeps React elements as pieces with keys', () => {
    const out = interpolate('Hi {who}!', { who: <strong>Ana</strong> })
    expect(Array.isArray(out)).toBe(true)
    expect(out[0]).toBe('Hi ')
    expect(out[1].type).toBe('strong')
    expect(out[1].key).toBeTruthy()
    expect(out[2]).toBe('!')
  })

  it('leaves unknown placeholders visible', () => {
    expect(interpolate('Hi {who}', {})).toBe('Hi {who}')
  })
})

describe('formatting', () => {
  it('formats decimals per language', () => {
    expect(formatNumber('en', 82.5)).toBe('82.5')
    expect(formatNumber('pt-BR', 82.5)).toBe('82,5')
    expect(formatNumber('de', 82.5)).toBe('82,5')
    expect(formatNumber('de', null)).toBe('')
  })

  it('formats a bare date as that calendar day', () => {
    expect(formatDate('en', '2026-12-18')).toBe('Dec 18')
    expect(formatDate('de', '2026-12-18', { day: 'numeric', month: 'numeric' })).toBe('18.12.')
    expect(formatDate('en', 'nonsense')).toBe('')
  })
})
