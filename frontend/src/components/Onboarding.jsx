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
 * Hand-off to Part B (the spotlight tutorial): onDone() is called once,
 * after everything is saved.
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
  initialAnswers, planDefaults, planReasons, proteinValue, settingsPayload, stageOf,
  suggestsUpperLower, visibleSteps, weightValue, withExperience, withGoal,
} from './onboarding/introLogic'

const LOCK_NOTE = 'Unlocks with 3+ years of training'


const COPY = {
  reason: ['What brings you here?', 'Pick the one that fits best.'],
  goal: ['What’s your goal?', 'This sets the direction of your calorie target.'],
  experience: ['How long have you been training?', 'Some faster options unlock with experience.'],
  speed: ['How fast?', 'You can change this any time on the Diet page.'],
  days: ['How many days a week do you train?', 'Count gym sessions and sports.'],
  sex: ['What’s your sex?', 'Used for your calorie estimate and strength ranks.'],
  age: ['How old are you?', 'Used for your calorie estimate.'],
  height: ['How tall are you?', 'Used for your calorie estimate.'],
  weight: ['What do you weigh today?', 'Saved as today’s weigh-in.'],
  knowCalories: ['Do you know your daily calorie target?', 'If not, we’ll suggest one from your answers.'],
  plan: ['Your plan', 'Your starting point. It adjusts each week from your weight trend.'],
  health: ['Connect Apple Health', 'Send weight, steps and sleep from your iPhone automatically.'],
}

const REASONS = [
  ['lose_fat', 'Lose fat', 'flame'],
  ['build_muscle', 'Build muscle', 'dumbbell'],
  ['get_stronger', 'Get stronger', 'bolt'],
  ['get_healthier', 'Get healthier', 'heart'],
  ['exploring', 'Just exploring', 'compass'],
]
const GOALS = [
  ['cut', 'Lose fat', 'cut', 'down'],
  ['maintain', 'Maintain', 'keep your weight', 'equal'],
  ['bulk', 'Build muscle', 'bulk', 'up'],
  ['unsure', 'I’m not sure', 'start at maintenance', 'question'],
]
const EXPERIENCE = [
  ['new', 'New to training', 1],
  ['lt1', 'Under 1 year', 2],
  ['1to3', '1–3 years', 3],
  ['3plus', '3+ years', 4],
]
const SPEED_LABELS = { '-0.25': 'Steady', '-0.5': 'Moderate', '-1': 'Aggressive', '0.25': 'Lean bulk', '0.5': 'Faster bulk' }
const fmtSpeed = v => `${v > 0 ? '+' : '−'}${Number.isInteger(v) ? Math.abs(v).toFixed(1) : Math.abs(v)} kg/week`

export default function Onboarding({ onDone }) {
  const showHealth = useMemo(() => isIOS() && Boolean(HEALTH_SHORTCUT_URL), [])
  const [a, setA] = useState(initialAnswers)
  const [step, setStep] = useState('reason')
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

  const planOk = plan && caloriesValue(plan.calories) !== null && proteinValue(plan.protein) !== null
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
        onDone()
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Your answers are still here — try again.')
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
    if (step === 'health') onDone()            // already saved
    else if (step === 'plan') save()
    else go(steps[index + 1])
  }

  let [title, subtitle] = COPY[step]
  if (step === 'speed') title = a.goal === 'bulk' ? 'How fast do you want to gain?' : 'How fast do you want to lose?'

  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <header className="intro-band">
        <div className="intro-band-top">
          {index > 0 && !saved ? (
            <button type="button" className="intro-back" onClick={() => go(steps[index - 1])}
              disabled={busy} aria-label="Back">
              <Icon name="back" />
            </button>
          ) : <span className="intro-back-spacer" />}
          {index === 0 && (
            <button type="button" className="intro-skip" onClick={skip}>Skip for now</button>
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
          {busy ? 'Saving…' : step === 'health' ? 'Done' : step === 'plan' ? (showHealth ? 'Save and continue' : 'Finish') : 'Continue'}
        </button>
        {step === 'health' && (
          <button type="button" className="intro-skip intro-skip-footer" onClick={onDone}>
            Skip — I’ll connect it later
          </button>
        )}
      </footer>
    </div>
  )
}

function Stepper({ stage }) {
  return (
    <ol className="intro-stepper" aria-label="Progress">
      {STAGES.map((label, i) => {
        const state = i < stage ? 'done' : i === stage ? 'current' : 'todo'
        return (
          <li key={label} className={`intro-stage is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="intro-stage-dot">{state === 'done' ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="intro-stage-label">{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** A big tappable answer: icon · label (+ hint) · circle that becomes a check. */
function Choice({ selected, onSelect, icon, label, hint, locked }) {
  return (
    <button type="button" role="radio" aria-checked={selected} disabled={locked}
      className={`intro-card${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}`}
      onClick={onSelect}>
      <span className="intro-card-icon">{locked ? <Icon name="lock" /> : icon}</span>
      <span className="intro-card-text">
        <span className="intro-card-label">{label}</span>
        {(locked || hint) && <span className="intro-card-hint">{locked ? LOCK_NOTE : hint}</span>}
      </span>
      <span className="intro-card-mark">{selected && <Icon name="check" size={16} />}</span>
    </button>
  )
}

function Warning({ text, checked, onChange }) {
  return (
    <div className="intro-warning" role="note">
      <p>{text}</p>
      <label className="intro-ack">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
        I understand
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
  const veteran = isVeteran(a.experience)
  switch (step) {
    case 'reason':
      return (
        <div className="intro-choices" role="radiogroup">
          {REASONS.map(([v, label, icon]) => (
            <Choice key={v} selected={a.reason === v} onSelect={() => set({ reason: v })}
              icon={<Icon name={icon} />} label={label} />
          ))}
        </div>
      )
    case 'goal':
      return (
        <div className="intro-choices" role="radiogroup">
          {GOALS.map(([v, label, hint, icon]) => (
            <Choice key={v} selected={a.goal === v} onSelect={() => setA(prev => withGoal(prev, v))}
              icon={<Icon name={icon} />} label={label} hint={hint} />
          ))}
        </div>
      )
    case 'experience':
      return (
        <div className="intro-choices" role="radiogroup">
          {EXPERIENCE.map(([v, label, level]) => (
            <Choice key={v} selected={a.experience === v} onSelect={() => setA(prev => withExperience(prev, v))}
              icon={<Bars level={level} />} label={label} />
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
                label={fmtSpeed(v)} hint={SPEED_LABELS[String(v)]} />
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
                  aria-label={locked ? `${d} days — ${LOCK_NOTE}` : `${d} days`}
                  className={`intro-tile${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}`}
                  onClick={() => set({ days: d, daysAck: false })}>
                  {locked ? <Icon name="lock" size={18} /> : d}
                </button>
              )
            })}
          </div>
          {!veteran && <p className="intro-hint">7 days: {LOCK_NOTE.toLowerCase()}.</p>}
          <div className="intro-choices" role="radiogroup" style={{ marginTop: '0.75rem' }}>
            <Choice selected={a.days === 'unsure'} onSelect={() => set({ days: 'unsure', daysAck: false })}
              icon={<Icon name="question" />} label="I’m not sure" hint="We’ll suggest a 4-day plan" />
          </div>
          {a.days === 7 && (
            <Warning text={DAYS_WARNING} checked={a.daysAck} onChange={v => set({ daysAck: v })} />
          )}
        </>
      )
    case 'sex':
      return (
        <div className="intro-choices" role="radiogroup">
          <Choice selected={a.sex === 'male'} onSelect={() => set({ sex: 'male' })} icon={<Icon name="male" />} label="Male" />
          <Choice selected={a.sex === 'female'} onSelect={() => set({ sex: 'female' })} icon={<Icon name="female" />} label="Female" />
        </div>
      )
    case 'age':
      return <NumberField id="intro-age" value={a.age} onChange={v => set({ age: v })} unit="years" placeholder="25" onEnter={onEnter} hint="Between 13 and 100." />
    case 'height':
      return <NumberField id="intro-height" value={a.height} onChange={v => set({ height: v })} unit="cm" decimal placeholder="175" onEnter={onEnter} hint="Between 100 and 250 cm." />
    case 'weight':
      return <NumberField id="intro-weight" value={a.weight} onChange={v => set({ weight: v })} unit="kg" decimal placeholder="80,0" onEnter={onEnter} hint="Commas are fine, e.g. 82,5." />
    case 'knowCalories':
      return (
        <>
          <div className="intro-choices" role="radiogroup">
            <Choice selected={a.knowCalories === 'yes'} onSelect={() => set({ knowCalories: 'yes' })}
              icon={<Icon name="pencil" />} label="Yes, I’ll enter it" />
            <Choice selected={a.knowCalories === 'no'} onSelect={() => set({ knowCalories: 'no' })}
              icon={<Icon name="sparkle" />} label="No, suggest one for me" />
          </div>
          {a.knowCalories === 'yes' && (
            <NumberField id="intro-kcal" value={a.typedCalories} onChange={v => set({ typedCalories: v })}
              unit="kcal / day" placeholder="2200" onEnter={onEnter}
              hint={a.typedCalories !== '' && caloriesValue(a.typedCalories) === null
                ? `Enter at least ${MIN_CALORIES.toLocaleString()} kcal.`
                : `At least ${MIN_CALORIES.toLocaleString()} kcal.`} />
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
            iPhones don’t let web apps read Apple Health, so a free Shortcut sends your
            data here. Install it once; you can run it any time from Settings.
          </p>
          <a className="intro-link-btn" href={HEALTH_SHORTCUT_URL} target="_blank" rel="noreferrer">
            Get the Shortcut
          </a>
        </div>
      )
    default:
      return null
  }
}

function PlanSummary({ a, plan, setPlan, routineCreated }) {
  const reasons = planReasons(a)
  const calBad = caloriesValue(plan.calories) === null
  const protBad = proteinValue(plan.protein) === null
  return (
    <div className="col" style={{ gap: '0.75rem' }}>
      <div className="intro-plan-card">
        <label className="intro-plan-row" htmlFor="plan-kcal">
          <span className="intro-plan-name">Calories</span>
          <span className="intro-plan-input">
            <input id="plan-kcal" type="text" inputMode="numeric" value={plan.calories}
              aria-invalid={calBad} onChange={e => setPlan(p => ({ ...p, calories: e.target.value }))} />
            <span className="intro-unit">kcal</span>
          </span>
        </label>
        <p className={`intro-hint${calBad ? ' is-error' : ''}`}>
          {calBad ? `At least ${MIN_CALORIES.toLocaleString()} kcal.` : reasons.calories}
        </p>
        <label className="intro-plan-row" htmlFor="plan-protein">
          <span className="intro-plan-name">Protein</span>
          <span className="intro-plan-input">
            <input id="plan-protein" type="text" inputMode="numeric" value={plan.protein}
              aria-invalid={protBad} onChange={e => setPlan(p => ({ ...p, protein: e.target.value }))} />
            <span className="intro-unit">g</span>
          </span>
        </label>
        <p className={`intro-hint${protBad ? ' is-error' : ''}`}>
          {protBad ? 'Enter a whole number of grams.' : reasons.protein}
        </p>
      </div>

      <div className="intro-plan-card intro-plan-goal">
        <span className="intro-plan-name">Goal</span>
        <span>{goalLabel(a)}</span>
      </div>

      {suggestsUpperLower(a) && (
        <div className="intro-plan-card intro-plan-toggle">
          <span className="intro-card-icon"><Icon name="calendar" /></span>
          <span className="intro-card-text">
            <span className="intro-card-label">Suggested: 4-day Upper/Lower</span>
            <span className="intro-card-hint">
              {routineCreated ? 'Already created — you can change it on the Routines page.' : 'We’ll create the routines for you.'}
            </span>
          </span>
          <button type="button" role="switch" aria-checked={plan.upperLower || routineCreated}
            aria-label="Create the 4-day Upper/Lower plan" disabled={routineCreated}
            className="switch" onClick={() => setPlan(p => ({ ...p, upperLower: !p.upperLower }))} />
        </div>
      )}
    </div>
  )
}
