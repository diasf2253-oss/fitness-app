/**
 * Shared chart colours. They're CSS variables, so every chart follows the
 * area's palette (index.css) by itself; Recharts passes them on to the SVG.
 */
import { fmtDate } from '../i18n'

export const GRID = 'color-mix(in srgb, var(--color-text) 7%, transparent)'
export const AXIS = 'var(--color-muted)'
export const SAGE = 'var(--color-accent)'
export const MOSS = 'var(--color-accent-2)'
export const BONE = 'var(--color-text)'
export const KHAKI = 'var(--color-primary)'   // highlights (e.g. the weight 'now' point)
export const EMERALD = 'var(--color-elevated)'
export const TOOLTIP_STYLE = {
  background: 'var(--color-surface)',
  border: '1px solid color-mix(in srgb, var(--color-text) 12%, transparent)',
  borderRadius: 12,
  color: 'var(--color-text)',
}

/** "2026-11-14" → "Nov 14" / "14 de nov." / "14. Nov." in the current language
 * (local date, never shifted by timezone). */
export function fmtDay(iso) {
  return fmtDate(iso, { month: 'short', day: 'numeric' })
}
