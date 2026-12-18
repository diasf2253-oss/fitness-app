/**
 * The Report page's ".md" download, in the user's language.
 *
 * local/api/report.js `reportMarkdown` (and the server's report_markdown) stay
 * the English 1:1 twins behind GET /api/report/markdown; this builds the same
 * sections from the same report object, but through the translation layer
 * (`report.*` / `reportMd.*` keys) with local number and date formats.
 */
import { fmtDate, fmtNumber, t, term } from '../i18n'

const day = iso => (iso ? fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const signed = v => `${v > 0 ? '+' : ''}${fmtNumber(v)}`

function goalText(rate) {
  if (rate < 0) return t('diet.goal.lose', { n: fmtNumber(Math.abs(rate)) })
  if (rate > 0) return t('diet.goal.gain', { n: fmtNumber(rate) })
  return t('diet.goal.maintain')
}

export function localizedReportMarkdown(r) {
  const NONE = t('reportMd.none')
  const lines = []
  lines.push(`# ${t(`reportMd.title.${r.period === 'biweekly' ? 'biweekly' : 'weekly'}`)}`, '',
    `**${day(r.start)} → ${day(r.end)}**`, '')

  lines.push(`## ${t('report.prs.title')}`, '')
  if (r.prs.items.length) {
    for (const p of r.prs.items) {
      const prev = p.previous_best ? t('reportMd.prWas', { n: fmtNumber(p.previous_best) }) : t('reportMd.prFirst')
      lines.push(t('reportMd.prLine', { exercise: p.exercise, e1rm: fmtNumber(p.estimated_1rm), prev, set: p.best_set }))
    }
  } else lines.push(t('reportMd.prsNone'))
  lines.push('')

  const s = r.streak
  lines.push(`## ${t('report.streak.title')}`, '',
    t('reportMd.streakCurrent', { count: s.current, risk: s.at_risk ? t('reportMd.atRisk') : '' }),
    t('reportMd.streakLongest', { n: s.longest }), '')

  const bw = r.bodyweight
  lines.push(`## ${t('report.weight.title')}`, '')
  if (bw) {
    const arrow = bw.direction === 'down' ? '▼' : bw.direction === 'up' ? '▲' : '→'
    lines.push(t('reportMd.bodyweight', {
      start: fmtNumber(bw.start_avg), end: fmtNumber(bw.end_avg), arrow, change: fmtNumber(Math.abs(bw.change_kg)),
    }))
  } else lines.push(NONE)
  lines.push('')

  const d = r.diet
  lines.push(`## ${t('report.diet.title')}`, '')
  if (d) {
    lines.push(
      t('reportMd.calories', { pct: d.calorie_pct, on: d.calorie_on_target, days: d.logged_days }),
      t('reportMd.protein', { pct: d.protein_pct, on: d.protein_on_target, days: d.logged_days }))
  } else lines.push(NONE)
  lines.push('')

  const sl = r.sleep
  lines.push(`## ${t('report.sleep.title')}`, '')
  if (sl) {
    const trend = sl.change_h != null ? t('reportMd.sleepTrend', { change: signed(sl.change_h) }) : ''
    lines.push(t('reportMd.sleep', { hours: fmtNumber(sl.avg_hours), count: sl.nights, trend }))
  } else lines.push(NONE)
  lines.push('')

  const p = r.plan
  lines.push(`## ${t('report.plan.title')}`, '',
    t('reportMd.calorieTarget', { kcal: fmtNumber(p.calorie_target), goal: goalText(p.goal_kg_per_week), date: day(p.next_adapt) }))
  if (p.volume_flags.length) {
    for (const f of p.volume_flags) {
      lines.push(t('reportMd.flag', {
        muscle: term('muscles', f.muscle), count: f.count,
        status: term('reportMd.status', f.status), low: f.low, high: f.high,
      }))
    }
  } else lines.push(`- ${t('report.plan.onTrack')}`)
  lines.push('')

  return lines.join('\n')
}
