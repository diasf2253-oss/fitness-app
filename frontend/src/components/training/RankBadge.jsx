/**
 * Per-exercise rank accent + tier badge.
 *
 * Colours are NOT chosen here — they come from the rank engine
 * (backend/app/services/training/ranks.py TIER_COLORS / UNRANKED_COLOR, mirrored 1:1 in
 * src/local/api/ranks.js) via GET /api/ranks/exercises, so the body map and the
 * exercise cards can never drift apart. Tune the thresholds in ranks.py
 * (EXERCISE_BENCHMARK / COMMON_ANCHORS), not in this file.
 */
import React, { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { useT } from '../../i18n/I18nProvider'

/**
 * {exercise_id: {ranked, tier, division, lp, color}} for every visible
 * exercise. Keyed by whatever the API calls `id` (a uuid in local-first mode),
 * so a lookup works in both modes. Failures degrade to "everything unranked"
 * rather than breaking the page.
 */
export function useExerciseRanks() {
  const [ranks, setRanks] = useState({})
  useEffect(() => {
    let alive = true
    apiFetch('/api/ranks/exercises')
      .then(r => { if (alive) setRanks(r || {}) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return ranks
}

/**
 * A tier colour made readable as text: the dark ones (Wood, Bronze, Champion,
 * Titan) are mixed with white until they stand out from a card. Emblems, borders and the
 * body map keep the real colour.
 */
export function rankText(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return hex
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const light = ([r, g, b]) => [r, g, b]
    .map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  let mixed = rgb
  for (let w = 0.05; light(mixed) < 0.35 && w < 1; w += 0.05) mixed = rgb.map(v => Math.round(v + (255 - v) * w))
  return `#${mixed.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

/** Left-edge accent for an exercise card, tinted by rank (muted when unranked). */
export function rankAccent(rank) {
  return { borderLeft: `4px solid ${rank?.color || 'var(--color-border)'}` }
}

/** "Gold II" pill in the tier colour. Renders nothing for an unranked exercise. */
export function RankBadge({ rank, style }) {
  const { term } = useT()
  if (!rank?.ranked) return null
  return (
    <span
      className="badge"
      title={`${term('ranks.tiers', rank.tier)} ${rank.division} · ${rank.lp} LP`}
      style={{ background: 'transparent', color: rankText(rank.color), borderColor: rank.color, ...style }}
    >
      {term('ranks.tiers', rank.tier)} {rank.division}
    </span>
  )
}
