/**
 * Ranks — a League-style ladder (Tier → Division → LP) per lift and per body
 * part, shown on a tappable body map. Strength is read from logged 1RM ÷
 * bodyweight against the configurable standards. Body parts without a
 * calibrated lift show "unranked" rather than a fake rank.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { apiFetch } from '../lib/api'
import { ErrorBox } from '../components/ui/States'
import Skeleton from '../components/loading/Skeleton'
import WidgetLabel from '../components/ui/WidgetLabel'
import RankEmblem, { overallRank, nextDivision } from '../components/training/RankEmblem'
import RankSpotlight, { LpBar, RankHover } from '../components/training/RankSpotlight'
import { IMG_W, IMG_H, MUSCLE_SHAPES } from '../data/muscleShapes'
import { detectRankUp } from '../lib/rankSignature'
import { playRankUp } from '../lib/audio'
import { useT } from '../i18n/I18nProvider'
import { localSet } from '../i18n'
import { rankText } from '../components/training/RankBadge'

// Persisted promotion score — compared on each Ranks load to fire the rank-up
// cue exactly when the ladder actually climbs (device-local; not synced data).
const RANK_SIG_KEY = 'rank_signature'

// Body map = the realistic anatomy render (front figure on the left, back on the
// right) with precise muscle outlines overlaid on top. The outlines are traced
// from a hand-drawn muscle separation (see ../data/muscleShapes) in the image's
// own 2400×1792 pixel space. A ranked muscle is filled with its tier colour (a
// flat veil plus a multiply pass so the muscle's real detail shows through);
// unranked muscles stay untinted but tappable, and the selected group is outlined.
const MUSCLE_ORDER = ['Shoulders', 'Chest', 'Biceps', 'Abs', 'Quads', 'Calves', 'Back', 'Triceps', 'Glutes', 'Hamstrings', 'Forearms', 'Adductors']
const REGIONS = MUSCLE_ORDER.map(muscle => ({ muscle, p: MUSCLE_SHAPES[muscle] || [] }))
const ptsStr = pts => pts.map(p => p.join(',')).join(' ')

function BodyMap({ byMuscle, selected, onSelect }) {
  const { t, term } = useT()
  return (
    <div style={{ width: '100%', maxWidth: 540, margin: '0 auto' }}>
      <div style={{ position: 'relative', width: '100%' }}>
        <img src="/body-map.png" alt={t('ranksPage.bodyMapAlt')} draggable={false}
          style={{ width: '100%', display: 'block', userSelect: 'none' }} />
        <svg viewBox={`0 0 ${IMG_W} ${IMG_H}`} preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {REGIONS.map((r, idx) => {
            const bp = byMuscle[r.muscle]
            const ranked = bp?.ranked
            const sel = selected === r.muscle
            return (
              <g key={idx} onClick={() => onSelect(r.muscle)} role="button" aria-label={term('muscles', r.muscle)}
                style={{ cursor: 'pointer' }}>
                {/* Ranked muscle: a flat tier-colour veil for full, even coverage, plus a
                    multiply pass so the muscle's own detail still reads through the colour.
                    Unranked: invisible but tappable (faint white when selected). */}
                {r.p.map((pts, i) => {
                  const s = ptsStr(pts)
                  if (!ranked) return <polygon key={i} points={s} fill="#ffffff" fillOpacity={sel ? 0.16 : 0.001} />
                  return (
                    <g key={i}>
                      <polygon points={s} fill={bp.color} fillOpacity={sel ? 0.52 : 0.44} />
                      <polygon points={s} fill={bp.color} fillOpacity={0.55} style={{ mixBlendMode: 'multiply' }} />
                    </g>
                  )
                })}
                {/* Crisp outline on the selected muscle (normal blend so it always shows). */}
                {sel && r.p.map((pts, i) => (
                  <polygon key={`s${i}`} points={ptsStr(pts)} fill="none"
                    stroke="#f7f4ea" strokeWidth={6} strokeLinejoin="round" />
                ))}
              </g>
            )
          })}
        </svg>
      </div>
      <div className="row" style={{ justifyContent: 'space-around', marginTop: '0.25rem' }}>
        <span className="muted" style={{ fontSize: '0.72rem' }}>{t('ranksPage.front')}</span>
        <span className="muted" style={{ fontSize: '0.72rem' }}>{t('ranksPage.back')}</span>
      </div>
    </div>
  )
}

function TierBadge({ color, tier, division, lp }) {
  const { t, term } = useT()
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0.15rem 0.6rem 0.15rem 0.3rem',
      borderRadius: 999, background: `${color}22`, border: `1px solid ${color}`, color: rankText(color),
      fontSize: '0.8rem', fontWeight: 600,
    }}>
      <RankEmblem tier={tier} division={division} color={color} size={22} />
      {term('ranks.tiers', tier)} {division}{lp != null && <span style={{ fontWeight: 400 }}>{t('ranksPage.lp', { n: lp })}</span>}
    </span>
  )
}

/** "Next: Gold I" under an LP bar, or "Top of the ladder". */
function NextLine({ tier, division }) {
  const { t, term } = useT()
  const next = nextDivision(tier, division)
  return (
    <div className="rank-card-sub">
      {next ? t('ranksPage.nextDivision', { rank: `${term('ranks.tiers', next.tier)} ${next.division}` }) : t('ranksPage.topOfLadder')}
    </div>
  )
}

/** Detail card for one body part (ranked or not). */
function BodyPartCard({ bp, needBodyweight }) {
  const { t, term } = useT()
  if (!bp.ranked) {
    return (
      <>
        <div className="rank-card-title">{t('ranksPage.notRankedYet')}</div>
        <p className="rank-card-sub" style={{ margin: '0.3rem 0 0' }}>
          {needBodyweight ? t('ranksPage.needBodyweight')
            : bp.tracked === false ? t('ranksPage.noTagged') : t('ranksPage.howToRank')}
        </p>
      </>
    )
  }
  return (
    <>
      <div className="rank-card-title" style={{ color: rankText(bp.color) }}>
        {term('ranks.tiers', bp.tier)} {bp.division} {t('ranksPage.lp', { n: bp.lp })}
      </div>
      <div className="rank-card-sub">{term('muscles', bp.muscle)} · {t('ranksPage.avgAcross', { count: bp.n_exercises })}</div>
      <LpBar value={bp.lp} color={bp.color} />
      <NextLine tier={bp.tier} division={bp.division} />
    </>
  )
}

/** The selected body part's big emblem (keyed by muscle, so its card closes on a new pick). */
function SelectedEmblem({ bp, needBodyweight }) {
  const { t, term } = useT()
  const rank = bp.ranked ? `${term('ranks.tiers', bp.tier)} ${bp.division}` : t('ranks.unranked')
  return (
    <RankSpotlight tier={bp.ranked ? bp.tier : null} division={bp.division} color={bp.ranked ? bp.color : null} size={80}
      label={t('ranksPage.showDetails', { rank: `${term('muscles', bp.muscle)} ${rank}` })}>
      <BodyPartCard bp={bp} needBodyweight={needBodyweight} />
    </RankSpotlight>
  )
}

/** Detail card for the overall rank: average LP bar, then every body part. */
function OverallCard({ overall, bodyParts, needBodyweight }) {
  const { t, term } = useT()
  if (!overall) {
    return (
      <>
        <div className="rank-card-title">{t('ranksPage.notRankedYet')}</div>
        <p className="rank-card-sub" style={{ margin: '0.3rem 0 0' }}>
          {needBodyweight ? t('ranksPage.needBodyweight') : t('ranksPage.firstRank')}
        </p>
      </>
    )
  }
  const unranked = bodyParts.filter(b => !b.ranked && b.tracked !== false).length
  return (
    <>
      <div className="rank-card-title" style={{ color: rankText(overall.color) }}>
        {term('ranks.tiers', overall.tier)} {overall.division} {t('ranksPage.lp', { n: overall.lp })}
      </div>
      <div className="rank-card-sub">{t('ranksPage.average', { count: overall.n })}</div>
      <LpBar value={overall.lp} color={overall.color} />
      <NextLine tier={overall.tier} division={overall.division} />
      <ul className="rank-card-list">
        {overall.parts.map(p => (
          <li key={p.muscle}>
            <RankEmblem tier={p.tier} division={p.division} color={p.color} size={22} />
            <span>{term('muscles', p.muscle)}</span>
            <span style={{ color: rankText(p.color), fontWeight: 600 }}>{term('ranks.tiers', p.tier)} {p.division}</span>
          </li>
        ))}
      </ul>
      {unranked > 0 && <div className="rank-card-sub" style={{ marginTop: '0.4rem' }}>{t('ranksPage.notRankedCount', { count: unranked })}</div>}
    </>
  )
}

export default function Ranks() {
  const { t, term, fmtNumber } = useT()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selected, setSelected] = useState(null)
  const [openMuscle, setOpenMuscle] = useState(null)

  function load() {
    setLoading(true)
    apiFetch('/api/ranks')
      .then(d => {
        setData(d)
        // Fire the rank-up cue if the ladder climbed since we last looked.
        let prev = null
        try {
          const stored = localStorage.getItem(RANK_SIG_KEY)
          prev = stored == null ? null : Number(stored)
        } catch { /* storage blocked — treat as first load */ }
        const { rankedUp, signature } = detectRankUp(d, prev)
        if (rankedUp) playRankUp()
        try { localStorage.setItem(RANK_SIG_KEY, String(signature)) } catch { /* ignore */ }
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const byMuscle = useMemo(
    () => Object.fromEntries((data?.body_parts || []).map(b => [b.muscle, b])),
    [data],
  )

  const sel = selected && byMuscle[selected]
  const overall = useMemo(() => overallRank(data), [data])

  return (
    <div className="page">
      <h1>{t('ranksPage.title', { em: <em>{t('ranksPage.titleEm')}</em> })}</h1>
      <p className="muted" style={{ marginBottom: '1.25rem' }}>
        {t('ranksPage.lede')}
      </p>
      <ErrorBox error={error} />
      {loading && <Skeleton kind="cards" />}

      {data && (
        <>
          {data.note && overall && <p className="muted" style={{ marginBottom: '1rem' }}>{data.note.startsWith('Log your bodyweight') ? t('ranksPage.needBodyweight') : data.note}</p>}

          {/* Overall rank hero */}
          <div className="card rank-hero" style={overall ? { '--rank-color': overall.color } : undefined}>
            <RankSpotlight tier={overall?.tier} division={overall?.division} color={overall?.color} size={104}
              label={t('ranksPage.showDetails', { rank: overall ? `${term('ranks.tiers', overall.tier)} ${overall.division}` : t('ranks.unranked') })}>
              <OverallCard overall={overall} bodyParts={data.body_parts} needBodyweight={!data.bodyweight} />
            </RankSpotlight>
            <div>
              <WidgetLabel>{t('ranksPage.overall')}</WidgetLabel>
              <div className="rank-hero-title" style={{ color: rankText(overall?.color) }}>
                {overall ? `${term('ranks.tiers', overall.tier)} ${overall.division}` : t('ranks.unranked')}
              </div>
              <p className="muted" style={{ fontSize: '0.8rem' }}>
                {overall
                  ? t('ranksPage.average', { count: overall.n })
                  : t(data.bodyweight ? 'ranksPage.firstRank' : 'ranksPage.needBodyweight')}
              </p>
            </div>
          </div>

          {/* Body map + selection detail */}
          <div className="card">
            <div className="row" style={{ marginBottom: '0.25rem' }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('ranksPage.bodyMap')}</h3>
              <WidgetLabel>{t('ranksPage.tapMuscle')}</WidgetLabel>
            </div>
            <BodyMap byMuscle={byMuscle} selected={selected} onSelect={setSelected} />

            <div style={{ marginTop: '0.5rem', paddingTop: '0.75rem', borderTop: '1px solid var(--color-border)' }}>
              {!sel ? (
                <p className="muted" style={{ fontSize: '0.85rem' }}>{t('ranksPage.selectMuscle')}</p>
              ) : sel.ranked ? (
                <div className="rank-select">
                  <SelectedEmblem key={sel.muscle} bp={sel} needBodyweight={!data.bodyweight} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: 0 }}>
                    <strong style={{ fontSize: '1rem' }}>{term('muscles', sel.muscle)}</strong>
                    <span><TierBadge color={sel.color} tier={sel.tier} division={sel.division} lp={sel.lp} /></span>
                    <span className="muted" style={{ fontSize: '0.8rem' }}>
                      {t('ranksPage.avgAcross', { count: sel.n_exercises })}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rank-select">
                  <SelectedEmblem key={sel.muscle} bp={sel} needBodyweight={!data.bodyweight} />
                  <p className="muted" style={{ fontSize: '0.85rem', margin: 0 }}>
                    <strong>{term('muscles', sel.muscle)}</strong>{sel.tracked === false
                      ? t('ranksPage.notTrackedLong')
                      : t('ranksPage.unrankedLong')}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Tier legend */}
          <div className="card">
            <WidgetLabel>{t('ranksPage.tiers')}</WidgetLabel>
            <div className="rank-legend">
              {data.tiers.map(tier => (
                <div key={tier} className="rank-legend-item">
                  <RankHover tier={tier} division="I" color={data.tier_colors[tier]} size={52} />
                  <span>{term('ranks.tiers', tier)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Per-muscle-group cards — rank = average of the muscle's exercise PRs */}
          <div className="row" style={{ marginTop: '0.5rem', marginBottom: '0.5rem' }}>
            <h3 style={{ margin: 0, flex: 1 }}>{t('ranksPage.groups')}</h3>
            <WidgetLabel>{t('ranksPage.allTime')}</WidgetLabel>
          </div>
          {data.body_parts.map(bp => {
            const open = openMuscle === bp.muscle
            return (
              <div key={bp.muscle} className="card"
                style={{ borderLeft: `4px solid ${bp.ranked ? bp.color : 'var(--color-border-str)'}`, cursor: 'pointer' }}
                onClick={() => { setSelected(bp.muscle); setOpenMuscle(open ? null : bp.muscle) }}>
                <div className="row" style={{ alignItems: 'center', gap: '0.6rem' }}>
                  <strong style={{ flex: 1 }}>{term('muscles', bp.muscle)}</strong>
                  {bp.ranked
                    ? <TierBadge color={bp.color} tier={bp.tier} division={bp.division} lp={bp.lp} />
                    : <span className="muted" style={{ fontSize: '0.78rem' }}>{bp.tracked === false ? t('ranksPage.notTracked') : t('ranks.unranked').toLowerCase()}</span>}
                  <span className="muted" style={{ fontSize: '0.75rem', minWidth: 62, textAlign: 'right' }}>
                    {bp.n_exercises ? t('ranksPage.lifts', { count: bp.n_exercises }) : '—'} {open ? '▾' : '▸'}
                  </span>
                </div>
                {open && (
                  bp.exercises.length === 0 ? (
                    <p className="muted" style={{ fontSize: '0.8rem', margin: '0.6rem 0 0' }}>
                      {bp.tracked === false
                        ? t('ranksPage.noTagged')
                        : t('ranksPage.noLifts')}
                    </p>
                  ) : (
                    <div style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {bp.exercises.map(ex => (
                        <div key={ex.exercise_name} className="row" style={{ alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span style={{ flex: 1, fontSize: '0.85rem' }}>{ex.exercise_name}</span>
                          <span className="muted tnum" style={{ fontSize: '0.75rem' }}>{t('ranksPage.e1rmLine', { n: fmtNumber(ex.best_1rm), set: localSet(ex.best_set) })}</span>
                          <TierBadge color={ex.color} tier={ex.tier} division={ex.division} lp={ex.lp} />
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}
