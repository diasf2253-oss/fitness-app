/**
 * Translations — a deliberately small helper instead of a library.
 *
 * Every piece of text on screen has a short name ("key") like
 * "settings.language.title". Each language has one file (en.json, pt-BR.json,
 * de.json) mapping keys to its wording; screens call t('some.key') and get the
 * right text back. Three extras beyond swapping text:
 *
 *   - Placeholders: "Hi {name}" + { name: 'Ana' } → "Hi Ana". A placeholder
 *     may also be a React element (a <strong>, a <Link>); then t() returns an
 *     array of pieces that React renders in place.
 *   - Plurals: a key whose value is { "one": "…", "other": "…" } picks the
 *     right form for {count} using the browser's Intl.PluralRules.
 *   - Fallback: a key missing in pt-BR/de shows the English text, and a key
 *     missing everywhere shows the key itself (easy to spot, never a crash).
 *
 * The chosen language lives on the account (settings.language; NULL ⇒ English)
 * and is mirrored on the device in localStorage, so the sign-in screens and
 * an offline start-up show the right language before the account loads.
 * Twin of the allowed list: backend/app/services/user_settings.py LANGUAGES.
 */
import { cloneElement, isValidElement } from 'react'
import en from './en.json'

export const DEFAULT_LANGUAGE = 'en'
/** Allowed languages, in picker order. `label` is each language's own name. */
export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'de', label: 'Deutsch' },
]
/** Loaded so far. English is always there (it is the fallback); the others are
 *  files of their own, fetched when first needed. */
export const MESSAGES = { en }
const FILES = {
  'pt-BR': () => import('./pt-BR.json'),
  de: () => import('./de.json'),
}

/** Make a language's texts available. Rejects when its file can't be fetched. */
export async function loadLanguage(code) {
  const lang = normalizeLanguage(code)
  if (!MESSAGES[lang]) MESSAGES[lang] = (await FILES[lang]()).default
}
const STORAGE_KEY = 'language'

/** A known language code, or English for anything else (including NULL). */
export function normalizeLanguage(code) {
  return LANGUAGES.some(l => l.code === code) ? code : DEFAULT_LANGUAGE
}

/** The language last used on this device (English if none / storage blocked). */
export function readDeviceLanguage() {
  try { return normalizeLanguage(localStorage.getItem(STORAGE_KEY)) } catch { return DEFAULT_LANGUAGE }
}

/** True when this device has an explicit choice saved (not just the default). */
export function hasDeviceLanguage() {
  try { return localStorage.getItem(STORAGE_KEY) != null } catch { return false }
}

export function writeDeviceLanguage(code) {
  try { localStorage.setItem(STORAGE_KEY, normalizeLanguage(code)) } catch { /* private mode */ }
}

/** Follow a dotted key ("a.b.c") into a nested messages object. */
function lookup(messages, key) {
  let node = messages
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined
    node = node[part]
  }
  return node
}

const pluralRules = {}
function pluralForm(lang, count) {
  pluralRules[lang] ||= new Intl.PluralRules(lang)
  return pluralRules[lang].select(count)
}

/** Fill {placeholders}. Returns a string, or an array when a value is a React element. */
export function interpolate(text, vars) {
  if (!vars) return text
  const parts = text.split(/\{(\w+)\}/)
  // split with a capture group alternates: text, name, text, name, …
  let rich = false
  const out = parts.map((part, i) => {
    if (i % 2 === 0) return part
    if (!(part in vars)) return `{${part}}`
    const v = vars[part]
    if (v !== null && typeof v === 'object') { rich = true; return v }
    return String(v)
  })
  if (!rich) return out.join('')
  // Give element pieces stable keys so React doesn't warn about lists.
  return out.filter(p => p !== '').map((p, i) =>
    isValidElement(p) && p.key == null ? cloneElement(p, { key: `t${i}` }) : p)
}

/** Translate `key` into `lang`. */
export function translate(lang, key, vars) {
  lang = normalizeLanguage(lang)
  let value = lookup(MESSAGES[lang], key)   // undefined while its file loads
  if (value === undefined && lang !== DEFAULT_LANGUAGE) value = lookup(MESSAGES[DEFAULT_LANGUAGE], key)
  if (value === undefined) return key
  if (value !== null && typeof value === 'object') {
    const count = Number(vars?.count ?? 0)
    // Plural forms: pick by the language's rules, fall back to "other".
    const form = pluralForm(lang, count)
    value = value[form] ?? value.other
    if (typeof value !== 'string') return key
  }
  return interpolate(value, vars)
}

/**
 * Translate a word that comes from the data (a muscle group, equipment, a
 * rank tier): `group.<value in lower case>` when that key exists, otherwise
 * the value unchanged — so a user's own custom name is never mangled.
 */
export function translateTerm(lang, group, value) {
  if (value == null || value === '') return value
  const key = `${group}.${String(value).toLowerCase()}`
  const out = translate(lang, key)
  return out === key ? value : out
}

/* ------------------------------------------------------------------ */
/* Current language for code outside React components                   */
/* ------------------------------------------------------------------ */

// The provider (I18nProvider.jsx) keeps this in step with its state, so plain
// helpers (friendlyAuthError, tour steps, …) can call t() at the moment
// they run. Components should use the useT() hook so they re-render on change.
let current = readDeviceLanguage()
export function setCurrentLanguage(code) { current = normalizeLanguage(code) }
export function getCurrentLanguage() { return current }
export const t = (key, vars) => translate(current, key, vars)
export const term = (group, value) => translateTerm(current, group, value)

/**
 * Put an API error's message into the current language, in place.
 *
 * Server and on-device twin errors carry a `code` (+ `params`) — see backend
 * app/core/errors.py. A code with an `errors.<code>` message gets it; a 5xx
 * gets a generic "server" message; anything else keeps its text. The original
 * English stays in `error.detail` (code that compares messages only ever sees
 * uncoded errors, which are left alone).
 */
export function localizeError(error) {
  if (!error || typeof error !== 'object') return error
  if (error.detail === undefined) error.detail = error.message
  const params = { ...(error.params || {}) }
  if (params.what) params.what = translateTerm(current, 'errors.things', params.what)
  for (const [k, v] of Object.entries(params)) if (typeof v === 'number') params[k] = formatNumber(current, v)
  if (Array.isArray(params.fields)) params.fields = params.fields.map(f => translateTerm(current, 'errors.fields', f)).join(', ')
  let key = null
  if (error.code && lookup(MESSAGES[DEFAULT_LANGUAGE], `errors.${error.code}`) !== undefined) key = `errors.${error.code}`
  else if (error.status >= 500) key = 'errors.server'
  if (key) error.message = translate(current, key, params)
  return error
}

/* ------------------------------------------------------------------ */
/* Numbers and dates                                                    */
/* ------------------------------------------------------------------ */

/** 82.5 → "82.5" (en) / "82,5" (pt-BR, de). Options are Intl.NumberFormat's. */
export function formatNumber(lang, value, options) {
  if (value == null || !Number.isFinite(Number(value))) return ''
  return new Intl.NumberFormat(normalizeLanguage(lang), options).format(Number(value))
}

/** Exactly `digits` decimals, e.g. fixed('de', 82.5, 1) → "82,5" (the toFixed of each language). */
export function formatFixed(lang, value, digits = 1) {
  return formatNumber(lang, value, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** A Date or 'YYYY-MM-DD' string, formatted for the language. */
export function formatDate(lang, value, options = { month: 'short', day: 'numeric' }) {
  if (value == null || value === '') return ''
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(value + 'T00:00:00')   // a bare date is a local calendar day
    : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(normalizeLanguage(lang), options)
}

/* Current-language shortcuts for plain helpers (see `t` above). */
export const fmtNumber = (value, options) => formatNumber(current, value, options)
export const fmtFixed = (value, digits) => formatFixed(current, value, digits)
export const fmtDate = (value, options) => formatDate(current, value, options)
/** "82.5 kg × 5" (how the API writes a set) with this language's decimals. */
export const localSet = set => String(set ?? '').replace(/^\d+(\.\d+)?/, n => fmtNumber(n))
