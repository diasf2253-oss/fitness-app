/**
 * New-account intro — one question per screen, shown full-screen above the
 * app until settings.onboarded is true (the gate lives in App.jsx).
 *
 * Three stages: 1 Goal · 2 About you · 3 Your plan. Nothing is saved until
 * Your plan is confirmed; then, in order: today's weigh-in, the optional 4-day
 * Upper/Lower plan, and one PUT /api/settings that also sets onboarded. If a
 * step fails the answers stay on screen and a retry re-sends everything —
 * the weigh-in is an upsert by date and the generator replaces its own
 * routines, so nothing is duplicated and edits made since are picked up.
 *
 * On iOS the Apple Health screen comes *after* the save: its Shortcut link
 * leaves the app, and iOS may reload a home-screen app on return, which would
 * throw away answers that only lived on screen.
 *
 * The rules (which screens show, locked choices, the save payload) live in
 * onboarding/introLogic.js; the calorie formula in local/startingTarget.js.
 *
 * Hand-off to Part B (the spotlight tutorial): onDone(areas) is called once,
 * after everything is saved, with the areas to show (none when skipped).
 */
import React, { useMemo, useState } from 'react'
import { apiFetch } from '../lib/api'
import { HEALTH_SHORTCUT_URL } from '../lib/env'
import { todayIso } from '../local/api/util'
import { MIN_CALORIES } from '../local/startingTarget'
import { isVeteran } from '../local/settingsRules'
import { isIOS } from './health/HealthSync'
import { Bars, Icon } from './onboarding/IntroIcons'
import {
  AGGRESSIVE_CUT, CUT_WARNING, DAYS_WARNING, SPEEDS, STAGES, UPPER_LOWER_REQUEST, caloriesValue, canContinue, goalLabel,
  initialAnswers, planDefaults, planProteinGrams, planReasons, settingsPayload, stageOf,
  fmtRate, suggestsUpperLower, visibleSteps, weightValue, withExperience, withGoal,
  DIETARY_PREFS, togglePref,
} from './onboarding/introLogic'
import { AREA_KEYS, toggleArea } from '../areas/areas'
import NavIcon from './nav/NavIcon'
import { useT } from '../i18n/I18nProvider'
import { MAX_PROTEIN, MIN_PROTEIN, PROTEIN_STEP } from '../local/goalTargets'
import { goalLevel, proteinReadout } from '../lib/goalFormat'

// Copy: intro.q.<step>.title / .sub in the message files.
// [value, label key, icon] — the labels are message keys.
const REASONS = [
  ['lose_fat', 'intro.reasons.lose_fat', 'flame'],
  ['build_muscle', 'intro.reasons.build_muscle', 'dumbbell'],
  ['get_stronger', 'intro.reasons.get_stronger', 'bolt'],
  ['get_healthier', 'intro.reasons.get_healthier', 'heart'],
  ['exploring', 'intro.reasons.exploring', 'compass'],
]
const GOALS = [
  ['cut', 'intro.goals.cut', 'intro.goals.cutHint', 'down'],
  ['maintain', 'intro.goals.maintain', 'intro.goals.maintainHint', 'equal'],
  ['bulk', 'intro.goals.bulk', 'intro.goals.bulkHint', 'up'],
  ['unsure', 'intro.goals.unsure', 'intro.goals.unsureHint', 'question'],
]
const EXPERIENCE = [
  ['new', 'intro.experience.new', 1],
  ['lt1', 'intro.experience.lt1', 2],
  ['1to3', 'intro.experience.1to3', 3],
  ['3plus', 'intro.experience.3plus', 4],
]

export default function Onboarding({ onDone }) {
  const { t } = useT()
  const showHealth = useMemo(() => isIOS() && Boolean(HEALTH_SHORTCUT_URL), [])
  const [a, setA] = useState(initialAnswers)
  const [step, setStep] = useState('areas')
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // The generator already created the Upper/Lower routines (a failed save
  // after it); switching the card off can't undo that, so it locks.
  const [routineCreated, setRoutineCreated] = useState(false)
  // Everything is saved (iOS only: the Health screen comes after the save).
  const [saved, setSaved] = useState(false)

  const steps = visibleSteps(a, { showHealth })
  const index = steps.indexOf(step)
  const set = patch => setA(prev => ({ ...prev, ...patch }))

  function go(to) {
    setError(null)
    // Arriving at Your plan from the question before recomputes it, so going
    // back and changing an answer (weight, days…) is reflected.
    if (to === 'plan' && step === 'knowCalories') setPlan(planDefaults(a))
    setStep(to)
  }

  const planOk = plan && caloriesValue(plan.calories) !== null
  const ready = step === 'health' ? true : step === 'plan' ? planOk : canContinue(step, a)

  async function save() {
    if (!planOk) return
    setBusy(true)
    setError(null)
    try {
      // Re-sent on every attempt (both are upserts) so a retry carries any
      // change made after a failed save.
      await apiFetch('/api/health/weight', {
        method: 'POST',
        body: JSON.stringify({ date: todayIso(), weight_kg: weightValue(a) }),
      })
      if (suggestsUpperLower(a) && plan.upperLower) {
        await apiFetch('/api/generator/apply', { method: 'POST', body: JSON.stringify(UPPER_LOWER_REQUEST) })
        setRoutineCreated(true)
      }
      // Last, so onboarded only flips once everything else is in.
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(settingsPayload(a, plan)) })
      if (showHealth) {
        setSaved(true)
        setBusy(false)
        setStep('health')
      } else {
        onDone(a.areas)
      }
    } catch (err) {
      setError(err.message || t('intro.saveError'))
      setBusy(false)
    }
  }

  async function skip() {
    try {
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify({ onboarded: true }) })
    } catch (_) { /* still let them in — the intro reappears next launch on failure */ }
    onDone()
  }

  function next() {
    if (!ready || busy) return
    if (step === 'health') onDone(a.areas)            // already saved
    else if (step === 'plan') save()
    else go(steps[index + 1])
  }

  const title = step === 'speed'
    ? t(a.goal === 'bulk' ? 'intro.q.speed.titleGain' : 'intro.q.speed.titleLose')
    : t(`intro.q.${step}.title`)
  const subtitle = t(`intro.q.${step}.sub`)

  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <header className="intro-band">
        <div className="intro-band-top">
          {index > 0 && !saved ? (
            <button type="button" className="intro-back" onClick={() => go(steps[index - 1])}
              disabled={busy} aria-label={t('common.back')}>
              <Icon name="back" />
            </button>
          ) : <span className="intro-back-spacer" />}
          {index === 0 && (
            <button type="button" className="intro-skip" onClick={skip}>{t('intro.skip')}</button>
          )}
        </div>
        <h1 id="intro-title" className="intro-title">{title}</h1>
        <p className="intro-subtitle">{subtitle}</p>
      </header>

      <main className="intro-sheet">
        <Stepper stage={stageOf(step)} />
        <div className="intro-body" key={step}>
          <Screen step={step} a={a} set={set} setA={setA} plan={plan} setPlan={setPlan} onEnter={next}
            routineCreated={routineCreated} />
        </div>
        {error && <div className="intro-error" role="alert">{error}</div>}
      </main>

      <footer className="intro-footer">
        <button type="button" className="intro-cta" onClick={next} disabled={!ready || busy}>
          {busy ? t('common.saving') : step === 'health' ? t('common.done')
            : step === 'plan' ? (showHealth ? t('intro.saveContinue') : t('intro.finish')) : t('common.continue')}
        </button>
        {step === 'health' && (
          <button type="button" className="intro-skip intro-skip-footer" onClick={() => onDone(a.areas)}>
            {t('intro.skipHealth')}
          </button>
        )}
      </footer>
    </div>
  )
}

function Stepper({ stage }) {
  const { t } = useT()
  return (
    <ol className="intro-stepper" aria-label={t('intro.progress')}>
      {STAGES.map((label, i) => {
        const state = i < stage ? 'done' : i === stage ? 'current' : 'todo'
        return (
          <li key={label} className={`intro-stage is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="intro-stage-dot">{state === 'done' ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="intro-stage-label">{t(label)}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** A big tappable answer: icon · label (+ hint) · circle that becomes a check. */
function Choice({ selected, onSelect, icon, label, hint, locked, multi }) {
  const { t } = useT()
  return (
    <button type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={selected} disabled={locked}
      className={`intro-card${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}`}
      onClick={onSelect}>
      <span className="intro-card-icon">{locked ? <Icon name="lock" /> : icon}</span>
      <span className="intro-card-text">
        <span className="intro-card-label">{label}</span>
        {(locked || hint) && <span className="intro-card-hint">{locked ? t('intro.lockNote') : hint}</span>}
      </span>
      <span className="intro-card-mark">{selected && <Icon name="check" size={16} />}</span>
    </button>
  )
}

function Warning({ text, checked, onChange }) {
  const { t } = useT()
  return (
    <div className="intro-warning" role="note">
      <p>{t(text)}</p>
      <label className="intro-ack">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
        {t('common.iUnderstand')}
      </label>
    </div>
  )
}

function NumberField({ id, value, onChange, unit, decimal, placeholder, onEnter, hint }) {
  return (
    <div className="intro-number">
      <div className="intro-number-row">
        <input id={id} type="text" inputMode={decimal ? 'decimal' : 'numeric'} autoFocus
          placeholder={placeholder} value={value} aria-label={unit}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onEnter() }} />
        <span className="intro-unit">{unit}</span>
      </div>
      {hint && <p className="intro-hint">{hint}</p>}
    </div>
  )
}

function Screen({ step, a, set, setA, plan, setPlan, onEnter, routineCreated }) {
  const { t, fmtNumber } = useT()
  const minKcal = fmtNumber(MIN_CALORIES)
  const veteran = isVeteran(a.experience)
  switch (step) {
    case 'areas':
      return (
        <>
          <div className="intro-choices">
            {AREA_KEYS.map(k => (
              <Choice key={k} multi selected={a.areas.includes(k)}
                onSelect={() => set({ areas: toggleArea(a.areas, k) })}
                icon={<span className="intro-area-icon"><NavIcon name={k} /></span>}
                label={t(`areas.${k}`)} hint={t(`areas.about.${k}`)} />
            ))}
          </div>
          <p className="intro-hint">{t('intro.areasHint')}</p>
        </>
      )
    case 'reason':
      return (
        <div className="intro-choices" role="radiogroup">
          {REASONS.map(([v, label, icon]) => (
            <Choice key={v} selected={a.reason === v} onSelect={() => set({ reason: v })}
              icon={<Icon name={icon} />} label={t(label)} />
          ))}
        </div>
      )
    case 'goal':
      return (
        <div className="intro-choices" role="radiogroup">
          {GOALS.map(([v, label, hint, icon]) => (
            <Choice key={v} selected={a.goal === v} onSelect={() => setA(prev => withGoal(prev, v))}
              icon={<Icon name={icon} />} label={t(label)} hint={t(hint)} />
          ))}
        </div>
      )
    case 'experience':
      return (
        <div className="intro-choices" role="radiogroup">
          {EXPERIENCE.map(([v, label, level]) => (
            <Choice key={v} selected={a.experience === v} onSelect={() => setA(prev => withExperience(prev, v))}
              icon={<Bars level={level} />} label={t(label)} />
          ))}
        </div>
      )
    case 'speed': {
      const options = SPEEDS[a.goal] || []
      return (
        <>
          <div className="intro-choices" role="radiogroup">
            {options.map((v, i) => (
              <Choice key={v} selected={a.speed === v}
                locked={v === AGGRESSIVE_CUT && !veteran}
                onSelect={() => set({ speed: v, speedAck: false })}
                icon={<Bars level={i + 1} of={options.length} />}
                label={fmtRate(v, weightValue(a))} hint={goalLevel(v)} />
            ))}
          </div>
          {a.speed === AGGRESSIVE_CUT && (
            <Warning text={CUT_WARNING} checked={a.speedAck} onChange={v => set({ speedAck: v })} />
          )}
        </>
      )
    }
    case 'days':
      return (
        <>
          <div className="intro-tiles" role="radiogroup">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(d => {
              const locked = d === 7 && !veteran
              const selected = a.days === d
              return (
                <button key={d} type="button" role="radio" aria-checked={selected} disabled={locked}
                  aria-label={locked ? t('intro.days.lockedLabel', { count: d, note: t('intro.lockNote') }) : t('intro.days.label', { count: d })}
                  className={`intro-tile${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}`}
                  onClick={() => set({ days: d, daysAck: false })}>
                  {locked ? <Icon name="lock" size={18} /> : d}
                </button>
              )
            })}
          </div>
          {!veteran && <p className="intro-hint">{t('intro.days.sevenLocked')}</p>}
          <div className="intro-choices" role="radiogroup" style={{ marginTop: '0.75rem' }}>
            <Choice selected={a.days === 'unsure'} onSelect={() => set({ days: 'unsure', daysAck: false })}
              icon={<Icon name="question" />} label={t('intro.days.unsure')} hint={t('intro.days.unsureHint')} />
          </div>
          {a.days === 7 && (
            <Warning text={DAYS_WARNING} checked={a.daysAck} onChange={v => set({ daysAck: v })} />
          )}
        </>
      )
    case 'sex':
      return (
        <div className="intro-choices" role="radiogroup">
          <Choice selected={a.sex === 'male'} onSelect={() => set({ sex: 'male' })} icon={<Icon name="male" />} label={t('common.male')} />
          <Choice selected={a.sex === 'female'} onSelect={() => set({ sex: 'female' })} icon={<Icon name="female" />} label={t('common.female')} />
        </div>
      )
    case 'age':
      return <NumberField id="intro-age" value={a.age} onChange={v => set({ age: v })} unit={t('units.years')} placeholder="25" onEnter={onEnter} hint={t('intro.ageHint')} />
    case 'height':
      return <NumberField id="intro-height" value={a.height} onChange={v => set({ height: v })} unit="cm" decimal placeholder="175" onEnter={onEnter} hint={t('intro.heightHint')} />
    case 'weight':
      return <NumberField id="intro-weight" value={a.weight} onChange={v => set({ weight: v })} unit="kg" decimal placeholder="80,0" onEnter={onEnter} hint={t('intro.weightHint')} />
    case 'dietPrefs':
      return (
        <div className="intro-choices">
          <Choice multi selected={a.dietPrefs.length === 0} onSelect={() => set({ dietPrefs: [] })}
            icon={<Icon name="sparkle" />} label={t('intro.dietPrefs.none')} />
          {DIETARY_PREFS.map(k => (
            <Choice key={k} multi selected={a.dietPrefs.includes(k)} onSelect={() => set({ dietPrefs: togglePref(a.dietPrefs, k) })}
              icon={<Icon name="pencil" />} label={t(`intro.dietPrefs.${k}`)} />
          ))}
        </div>
      )
    case 'knowCalories':
      return (
        <>
          <div className="intro-choices" role="radiogroup">
            <Choice selected={a.knowCalories === 'yes'} onSelect={() => set({ knowCalories: 'yes' })}
              icon={<Icon name="pencil" />} label={t('intro.knowYes')} />
            <Choice selected={a.knowCalories === 'no'} onSelect={() => set({ knowCalories: 'no' })}
              icon={<Icon name="sparkle" />} label={t('intro.knowNo')} />
          </div>
          {a.knowCalories === 'yes' && (
            <NumberField id="intro-kcal" value={a.typedCalories} onChange={v => set({ typedCalories: v })}
              unit={t('units.kcalPerDay')} placeholder="2200" onEnter={onEnter}
              hint={a.typedCalories !== '' && caloriesValue(a.typedCalories) === null
                ? t('intro.caloriesEnterMin', { min: minKcal })
                : t('intro.caloriesMin', { min: minKcal })} />
          )}
        </>
      )
    case 'plan':
      return plan && <PlanSummary a={a} plan={plan} setPlan={setPlan} routineCreated={routineCreated} />
    case 'health':
      return (
        <div className="intro-plan-card">
          <span className="intro-card-icon"><Icon name="health" /></span>
          <p style={{ margin: '0.6rem 0 0.9rem' }}>
            {t('intro.healthBody')}
          </p>
          <a className="intro-link-btn" href={HEALTH_SHORTCUT_URL} target="_blank" rel="noreferrer">
            {t('intro.getShortcut')}
          </a>
        </div>
      )
    default:
      return null
  }
}

function PlanSummary({ a, plan, setPlan, routineCreated }) {
  const { t, fmtNumber } = useT()
  const reasons = planReasons(a)
  const calBad = caloriesValue(plan.calories) === null
  return (
    <div className="col" style={{ gap: '0.75rem' }}>
      <div className="intro-plan-card">
        <label className="intro-plan-row" htmlFor="plan-kcal">
          <span className="intro-plan-name">{t('intro.plan.calories')}</span>
          <span className="intro-plan-input">
            <input id="plan-kcal" type="text" inputMode="numeric" value={plan.calories}
              aria-invalid={calBad} onChange={e => setPlan(p => ({ ...p, calories: e.target.value }))} />
            <span className="intro-unit">kcal</span>
          </span>
        </label>
        <p className={`intro-hint${calBad ? ' is-error' : ''}`}>
          {calBad ? t('intro.caloriesMin', { min: fmtNumber(MIN_CALORIES) }) : reasons.calories}
        </p>
        <label className="intro-plan-row" htmlFor="plan-protein">
          <span className="intro-plan-name">{t('intro.plan.protein')}</span>
          <span className="intro-plan-input tnum">{proteinReadout(plan.protein, planProteinGrams(a, plan.protein))}</span>
        </label>
        <input id="plan-protein" type="range" min={MIN_PROTEIN} max={MAX_PROTEIN} step={PROTEIN_STEP}
          value={plan.protein} aria-label={t('diet.proteinAria')} style={{ width: '100%', margin: '0.25rem 0 0' }}
          onChange={e => setPlan(p => ({ ...p, protein: Number(e.target.value) }))} />
        <p className="intro-hint">{reasons.protein}</p>
      </div>

      <div className="intro-plan-card intro-plan-goal">
        <span className="intro-plan-name">{t('intro.plan.goal')}</span>
        <span>{goalLabel(a)}</span>
      </div>

      {suggestsUpperLower(a) && (
        <div className="intro-plan-card intro-plan-toggle">
          <span className="intro-card-icon"><Icon name="calendar" /></span>
          <span className="intro-card-text">
            <span className="intro-card-label">{t('intro.plan.upperLower')}</span>
            <span className="intro-card-hint">
              {routineCreated ? t('intro.plan.upperLowerCreated') : t('intro.plan.upperLowerWill')}
            </span>
          </span>
          <button type="button" role="switch" aria-checked={plan.upperLower || routineCreated}
            aria-label={t('intro.plan.upperLowerToggle')} disabled={routineCreated}
            className="switch" onClick={() => setPlan(p => ({ ...p, upperLower: !p.upperLower }))} />
        </div>
      )}
    </div>
  )
}
