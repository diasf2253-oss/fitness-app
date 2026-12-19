/**
 * Meal planner on the Diet page (diet planner, phase 1 — notes/specs/DIET_PLANNER.md).
 *
 *  - Not answered yet → "Do you want to follow a diet?": no (just targets),
 *    yes with a generated plan (preset), or yes building their own (own).
 *  - A plan has 2–6 meals (renameable) and one or more day templates
 *    ("Fish day", "High-carb day"…) assigned to weekdays; today's shows first.
 *  - Every line can be re-sized, swapped for a same-group food at equal
 *    calories (showing the macro difference), or deleted; foods can be added.
 *  - When the adaptive calorie target moves, carb portions re-size (protein and
 *    fat stay put) and a note says what changed.
 *
 * The plan is one JSON value saved through PUT /api/settings (diet_plan), so
 * it syncs and works offline like the rest of settings. All math lives in
 * src/local/mealPlan.js (twin of backend services/diet/meal_plan.py).
 */
import React, { useMemo, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { parseDecimal } from '../../lib/num'
import Modal from '../ui/Modal'
import { confirmAction } from '../ui/ConfirmSheet'
import WidgetLabel from '../ui/WidgetLabel'
import { useT } from '../../i18n/I18nProvider'
import {
  DAYS_PER_MONTH, GROUPS, PROTEIN_PREFS, STYLES, allowed, costSummary, richIn, currencyFor, defaultMealNameKeys,
  foodIndex, foodName, gramsOf, itemCost, itemNutrition, nutrientGaps, resizeCarbs, swapOptions,
  templateForDay, totals,
} from '../../local/mealPlan'
import FoodsPricesSheet, { CustomFoodSheet } from './FoodsPricesSheet'
import MealTracker from './MealTracker'

const newId = () => Math.random().toString(36).slice(2, 10)
const todayWeekday = () => (new Date().getDay() + 6) % 7 // 0 = Monday
const r0 = x => Math.round(x)

const selected = on => (on ? { borderColor: 'var(--color-primary)', color: 'var(--color-text)', background: 'rgba(241, 234, 217, 0.14)' } : null)

export function Chip({ on, onClick, children, ...rest }) {
  return (
    <button type="button" className="range-chip" aria-pressed={!!on} onClick={onClick} style={selected(on)} {...rest}>
      {children}
    </button>
  )
}

/** Weekday short names in the current language, Monday first. */
function weekdayNames(lang) {
  const fmt = new Intl.DateTimeFormat(lang, { weekday: 'short' })
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i, 12))))
}

/** Money in the user's currency, e.g. "£3.20" / "R$ 3,20". */
export const fmtMoney = (lang, currency, n) =>
  new Intl.NumberFormat(lang, { style: 'currency', currency }).format(n)

export default function MealPlanner({ data, settings, onSettings }) {
  const { t, lang, fmtNumber, term } = useT()
  const e = data.energy
  const plan = settings.diet_plan
  const sex = settings.sex || 'male'
  const [asking, setAsking] = useState(false)     // reopened the "follow a diet?" question
  const [setupMode, setSetupMode] = useState(null) // 'preset' | 'own' while choosing meals/day
  const [setupMeals, setSetupMeals] = useState(3)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [activeId, setActiveId] = useState(null)
  const [swapIdx, setSwapIdx] = useState(null)
  const [addMeal, setAddMeal] = useState(null)
  const [editTpl, setEditTpl] = useState(null)     // draft template being edited / created
  const [renaming, setRenaming] = useState(null)   // meal index

  /** PUT /api/settings with a patch; the saved row comes back into the page. */
  async function saveSettings(patch) {
    setError(null)
    try {
      const row = await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(patch) })
      onSettings(row)
      return true
    } catch (err) { setError(err.message); return false }
  }
  const save = next => saveSettings({ diet_plan: next })

  const generateItems = async (meals, style = 'normal', protein_pref = 'any') =>
    (await apiFetch('/api/diet/plan/generate', {
      method: 'POST', body: JSON.stringify({ meals_per_day: meals, style, protein_pref }),
    })).items

  async function start(mode, meals) {
    setBusy(true)
    try {
      const items = mode === 'preset' ? await generateItems(meals) : []
      await save({
        mode, meals_per_day: meals, meal_names: Array(meals).fill(null), based_on_kcal: e.calorie_target,
        templates: [{ id: newId(), name: t('diet.plan.defaultDay'), weekdays: [], style: 'normal', protein_pref: 'any', items }],
      })
      setSetupMode(null)
      setAsking(false)
    } finally { setBusy(false) }
  }

  // ---------------------------------------------------------------- question
  if (!plan || asking || setupMode) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>{t('diet.plan.question')}</h3>
        {error && <p className="error-text">{error}</p>}
        {!setupMode ? (
          <>
            <p className="muted" style={{ fontSize: '0.85rem' }}>{t('diet.plan.questionLede')}</p>
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              <button onClick={() => setSetupMode('preset')}>{t('diet.plan.choosePreset')}</button>
              <button className="secondary" onClick={() => setSetupMode('own')}>{t('diet.plan.chooseOwn')}</button>
              <button className="secondary" disabled={busy} onClick={async () => {
                await save({ ...(plan || { meals_per_day: 3, meal_names: [], based_on_kcal: null, templates: [] }), mode: 'none' })
                setAsking(false)
              }}>{t('diet.plan.chooseNone')}</button>
              {plan && asking && <button className="secondary" onClick={() => setAsking(false)}>{t('common.cancel')}</button>}
            </div>
          </>
        ) : (
          <>
            <WidgetLabel>{t('diet.plan.mealsPerDay')}</WidgetLabel>
            <div className="row" style={{ gap: '0.4rem', margin: '0.5rem 0 1rem', flexWrap: 'wrap' }}>
              {[2, 3, 4, 5, 6].map(n => <Chip key={n} on={setupMeals === n} onClick={() => setSetupMeals(n)}>{n}</Chip>)}
            </div>
            <p className="muted" style={{ fontSize: '0.8rem' }}>
              {t(setupMode === 'preset' ? 'diet.plan.presetLede' : 'diet.plan.ownLede')}
            </p>
            <div className="row" style={{ justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button className="secondary" onClick={() => setSetupMode(null)}>{t('common.back')}</button>
              <button disabled={busy} onClick={() => start(setupMode, setupMeals)}>
                {busy ? t('common.saving') : t('diet.plan.start')}
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  if (plan.mode === 'none') {
    return (
      <div className="card row" style={{ justifyContent: 'space-between', gap: '0.75rem' }}>
        <span className="muted" style={{ fontSize: '0.85rem' }}>{t('diet.plan.offNote')}</span>
        <button className="secondary" onClick={() => setAsking(true)}>{t('diet.plan.setUp')}</button>
      </div>
    )
  }

  return (
    <PlanView
      {...{ plan, settings, saveSettings, e, sex, t, lang, fmtNumber, term, save, error, generateItems, activeId, setActiveId,
        swapIdx, setSwapIdx, addMeal, setAddMeal, editTpl, setEditTpl, renaming, setRenaming, setAsking }}
    />
  )
}

// ---------------------------------------------------------------------------

function PlanView(p) {
  const { plan, settings, saveSettings, e, sex, t, lang, fmtNumber, term, save, error, generateItems } = p
  const foods = useMemo(() => foodIndex(settings.custom_foods || []), [settings.custom_foods])
  const prefs = settings.dietary_prefs || []
  const dislikes = settings.disliked_foods || []
  const prices = settings.food_prices || {}
  const currency = currencyFor(settings.currency, lang)
  const money = n => fmtMoney(lang, currency, n)
  const [pricesOpen, setPricesOpen] = useState(false)
  const [newFoodFor, setNewFoodFor] = useState(null)  // meal index the new custom food goes into
  const [saveMealOf, setSaveMealOf] = useState(null)  // meal index being saved as "my meal"
  const fname = key => foodName(key, lang, foods)
  const meals = plan.meals_per_day
  const tpl = plan.templates.find(x => x.id === p.activeId) || templateForDay(plan, todayWeekday())
  const target = e.calorie_target
  const moved = plan.based_on_kcal != null && plan.based_on_kcal !== target

  // The carb re-size (Q5): show the plan sized for today's target.
  const resized = useMemo(
    () => (moved ? resizeCarbs(tpl.items, plan.based_on_kcal, target, foods) : { items: tpl.items, changes: [] }),
    [tpl, moved, plan.based_on_kcal, target, foods],
  )
  const items = resized.items
  const day = totals(items, foods)
  const dayCost = costSummary(items, prices, foods)
  const gaps = useMemo(() => nutrientGaps(items, sex), [items, sex])

  /** Save this template's items; every other template gets the same carb re-size. */
  function commit(nextItems, patch = {}) {
    const templates = plan.templates.map(x => (x.id === tpl.id
      ? { ...x, items: nextItems }
      : { ...x, items: moved ? resizeCarbs(x.items, plan.based_on_kcal, target, foods).items : x.items }))
    return save({ ...plan, based_on_kcal: target, templates, ...patch })
  }

  const setItem = (idx, next) => commit(items.map((it, i) => (i === idx ? next : it)))
  const removeItem = idx => commit(items.filter((_, i) => i !== idx))

  const mealName = m => plan.meal_names?.[m] || t(`diet.plan.meal.${defaultMealNameKeys(meals)[m]}`)
  const amountLabel = it => {
    const f = foods[it.food]
    return f.unit ? t(`diet.plan.unit.${f.unit}`, { count: it.amount }) : 'g'
  }

  async function changeMeals(n) {
    if (n === meals) return
    const preset = plan.mode === 'preset'
    if (!(await confirmAction({
      title: t('diet.plan.changeMealsTitle', { n }),
      message: t(preset ? 'diet.plan.changeMealsPreset' : 'diet.plan.changeMealsOwn'),
      confirmLabel: t('common.continue'),
    }))) return
    const templates = []
    for (const x of plan.templates) {
      templates.push({
        ...x,
        items: preset ? await generateItems(n, x.style, x.protein_pref) : x.items.filter(it => it.meal < n),
      })
    }
    const names = Array.from({ length: n }, (_, i) => plan.meal_names?.[i] ?? null)
    save({ ...plan, meals_per_day: n, meal_names: names, based_on_kcal: target, templates })
  }

  async function turnOff() {
    if (!(await confirmAction({ title: t('diet.plan.turnOffTitle'), message: t('diet.plan.turnOffMessage'), confirmLabel: t('diet.plan.turnOff') }))) return
    save({ ...plan, mode: 'none' })
  }

  const of = goal => (goal ? ` / ${fmtNumber(goal)}` : '')
  const perKg = g => (e.weight_trend_kg ? `${fmtNumber(g / e.weight_trend_kg, { maximumFractionDigits: 1 })} g/kg` : '')

  return (
    <>
      <MealTracker {...{ plan, settings, foods, e, mealName, prefs, dislikes }} />
      <div className="card">
        <div className="row" style={{ marginBottom: '0.6rem', gap: '0.5rem' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{t('diet.plan.title')}</h3>
          <WidgetLabel>{t(plan.mode === 'preset' ? 'diet.plan.modePreset' : 'diet.plan.modeOwn')}</WidgetLabel>
        </div>
        {error && <p className="error-text">{error}</p>}

        {/* Day templates */}
        <div className="row" style={{ gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          {plan.templates.map(x => (
            <Chip key={x.id} on={x.id === tpl.id} onClick={() => p.setActiveId(x.id)}>{x.name}</Chip>
          ))}
          <Chip onClick={() => p.setEditTpl({ id: tpl.id, name: tpl.name, weekdays: tpl.weekdays || [], style: tpl.style || 'normal', protein_pref: tpl.protein_pref || 'any', isNew: false })}
            aria-label={t('diet.plan.editDay')}>✎</Chip>
          {plan.templates.length < 7 && (
            <Chip onClick={() => p.setEditTpl({ id: newId(), name: '', weekdays: [], style: 'normal', protein_pref: 'any', isNew: true })}>
              {t('diet.plan.addDay')}
            </Chip>
          )}
        </div>

        {moved && resized.changes.length > 0 && (
          <div className="intro-warning" role="note" style={{ margin: '0 0 0.75rem' }}>
            <p style={{ margin: 0 }}>{t('diet.plan.resized', { from: fmtNumber(plan.based_on_kcal), to: fmtNumber(target) })}</p>
            <p className="muted" style={{ fontSize: '0.8rem', margin: '0.35rem 0' }}>
              {resized.changes.map(c => `${fname(c.food)} ${fmtNumber(c.from)} → ${fmtNumber(c.to)}`).join(' · ')}
            </p>
            <button className="secondary" onClick={() => commit(items)}>{t('diet.plan.resizedOk')}</button>
          </div>
        )}

        {Array.from({ length: meals }, (_, m) => {
          const rows = items.map((it, idx) => [it, idx]).filter(([it]) => it.meal === m)
          const mt = totals(rows.map(([it]) => it), foods)
          const mc = costSummary(rows.map(([it]) => it), prices, foods)
          return (
            <div key={m} style={{ borderTop: '1px solid var(--color-border)', padding: '0.65rem 0' }}>
              <div className="row" style={{ gap: '0.5rem', marginBottom: '0.35rem' }}>
                {p.renaming === m ? (
                  <input autoFocus defaultValue={plan.meal_names?.[m] || ''} placeholder={mealName(m)} maxLength={30}
                    aria-label={t('diet.plan.renameMeal')}
                    onBlur={ev => {
                      const v = ev.target.value.trim()
                      const names = Array.from({ length: meals }, (_, i) => plan.meal_names?.[i] ?? null)
                      names[m] = v || null
                      p.setRenaming(null)
                      save({ ...plan, meal_names: names })
                    }}
                    onKeyDown={ev => { if (ev.key === 'Enter') ev.target.blur() }}
                    style={{ flex: 1 }} />
                ) : (
                  <button type="button" className="link-button" onClick={() => p.setRenaming(m)}
                    style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', padding: 0, minHeight: 0, fontWeight: 600, color: 'var(--color-text)' }}
                    aria-label={t('diet.plan.renameMeal')}>
                    {mealName(m)}
                  </button>
                )}
                <span className="tnum muted" style={{ fontSize: '0.8rem' }}>
                  {fmtNumber(r0(mt.kcal))} kcal{mc.priced ? ` · ${money(mc.total)}` : ''}
                </span>
                {rows.length > 0 && (
                  <button className="icon-btn" onClick={() => setSaveMealOf(m)} aria-label={t('diet.plan.saveMeal')}><StarIcon /></button>
                )}
              </div>

              <div className="meal-items">
              {rows.map(([it, idx]) => {
                const n = itemNutrition(it, foods)
                const f = foods[it.food]
                const cost = itemCost(it, prices, foods)
                const rich = richIn(it, sex, foods)
                return (
                  <div key={`${idx}-${it.food}`} className="meal-item">
                    <span className="meal-item-name">{fname(it.food)}</span>
                    <div className="meal-item-actions">
                      <button className="icon-btn" onClick={() => p.setSwapIdx(idx)} aria-label={t('diet.plan.swap')}><SwapIcon /></button>
                      <button className="icon-btn" onClick={() => removeItem(idx)} aria-label={t('diet.plan.remove')}><CloseIcon /></button>
                    </div>
                    <div className="meal-item-amount">
                      <input key={`${it.food}-${it.amount}`} type="text" inputMode="decimal" defaultValue={fmtNumber(it.amount)}
                        aria-label={t('diet.plan.amount', { food: fname(it.food) })}
                        onBlur={ev => {
                          const v = parseDecimal(ev.target.value)
                          if (v != null && v > 0 && v <= 5000 && v !== it.amount) setItem(idx, { ...it, amount: v })
                          else ev.target.value = fmtNumber(it.amount)
                        }} />
                      <span className="meal-item-unit">{amountLabel(it)}</span>
                      {(f.unit || cost != null) && (
                        <span className="meal-item-detail">
                          {[f.unit ? `≈ ${fmtNumber(r0(gramsOf(it, foods)))} g` : null, cost != null ? money(cost) : null].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                    <div className="meal-item-stats">
                      <Stat value={fmtNumber(r0(n.kcal))} label="kcal" strong />
                      <Stat value={`${fmtNumber(r0(n.protein_g))} g`} label={t('diet.plan.statProtein')} />
                      <Stat value={`${fmtNumber(r0(n.carbs_g))} g`} label={t('diet.plan.statCarbs')} />
                      <Stat value={`${fmtNumber(r0(n.fat_g))} g`} label={t('diet.plan.statFat')} />
                    </div>
                    {rich.length > 0 && (
                      <span className="meal-item-rich">
                        {t('diet.plan.richIn', { list: rich.map(r => term('nutrients', r.nutrient)).join(', ') })}
                      </span>
                    )}
                  </div>
                )
              })}
              </div>
              <button className="secondary" onClick={() => p.setAddMeal(m)} style={{ marginTop: '0.25rem', fontSize: '0.8rem' }}>
                {t('diet.plan.addFood')}
              </button>
            </div>
          )
        })}

        <div className="row" style={{ gap: '0.5rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem', flexWrap: 'wrap' }}>
          <label className="muted" style={{ fontSize: '0.8rem' }} htmlFor="meals-per-day">{t('diet.plan.mealsPerDay')}</label>
          <select id="meals-per-day" value={meals} onChange={ev => changeMeals(Number(ev.target.value))} style={{ width: 'auto' }}>
            {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <span style={{ flex: 1 }} />
          <button className="secondary" onClick={() => setPricesOpen(true)}>{t('diet.plan.foodsPrices')}</button>
          <button className="secondary" onClick={turnOff}>{t('diet.plan.turnOff')}</button>
        </div>
      </div>

      {/* Day totals */}
      <div className="card">
        <div className="row" style={{ marginBottom: '0.6rem' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{t('diet.plan.totalsTitle')}</h3>
          <WidgetLabel>{tpl.name}</WidgetLabel>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem' }}>
          {[
            [t('diet.plan.kcal'), `${fmtNumber(r0(day.kcal))}${of(target)}`, e.weight_trend_kg ? `${fmtNumber(r0(day.kcal / e.weight_trend_kg))} kcal/kg` : ''],
            [t('diet.macros.protein'), `${fmtNumber(r0(day.protein_g))}${of(e.protein_target_g)} g`, perKg(day.protein_g)],
            [t('diet.macros.carbs'), `${fmtNumber(r0(day.carbs_g))}${of(e.carb_target_g)} g`, perKg(day.carbs_g)],
            [t('diet.macros.fat'), `${fmtNumber(r0(day.fat_g))}${of(e.fat_target_g)} g`, perKg(day.fat_g)],
            [t('diet.plan.fibre'), `${fmtNumber(r0(day.fiber_g))} g`, ''],
            ...(dayCost.priced ? [[t('diet.plan.costDay'), money(dayCost.total),
              `${t('diet.plan.costMonth', { n: money(dayCost.total * DAYS_PER_MONTH) })}${dayCost.unpriced ? ` · ${t('diet.plan.unpriced', { count: dayCost.unpriced })}` : ''}`]] : []),
          ].map(([label, value, sub]) => (
            <div key={label}>
              <WidgetLabel>{label}</WidgetLabel>
              <div className="stat-num tnum" style={{ fontSize: '1.25rem' }}>{value}</div>
              {sub && <div className="muted" style={{ fontSize: '0.74rem' }}>{sub}</div>}
            </div>
          ))}
        </div>
        <hr className="rule" style={{ margin: '0.9rem 0' }} />
        <WidgetLabel>{t('diet.plan.micros')}</WidgetLabel>
        {gaps.length === 0 ? (
          <p className="muted" style={{ fontSize: '0.82rem', margin: '0.4rem 0 0' }}>{t('diet.plan.microsOk')}</p>
        ) : (
          <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem', fontSize: '0.85rem' }}>
            {gaps.map(g => (
              <li key={g.nutrient}>
                {t('diet.plan.gap', {
                  nutrient: term('nutrients', g.nutrient), pct: fmtNumber(g.pct),
                  food: g.suggest ? fname(g.suggest) : '—',
                })}
              </li>
            ))}
          </ul>
        )}
      </div>

      {p.swapIdx != null && items[p.swapIdx] && (
        <SwapSheet item={items[p.swapIdx]} {...{ t, fmtNumber, amountLabel, fname }}
          options={swapOptions(items[p.swapIdx], prefs, dislikes, foods)}
          onPick={next => { setItem(p.swapIdx, next); p.setSwapIdx(null) }}
          onClose={() => p.setSwapIdx(null)} />
      )}
      {p.addMeal != null && (
        <AddFoodSheet {...{ t, lang, foods, prefs, dislikes }} mealLabel={mealName(p.addMeal)}
          savedMeals={settings.saved_meals || []}
          onPick={f => {
            commit([...items, { meal: p.addMeal, food: f.key, amount: f.unit ? 1 : 100, role: f.group }])
            p.setAddMeal(null)
          }}
          onPickMeal={sm => {
            commit([...items, ...sm.items.filter(it => foods[it.food]).map(it => ({ ...it, meal: p.addMeal }))])
            p.setAddMeal(null)
          }}
          onNewFood={() => { setNewFoodFor(p.addMeal); p.setAddMeal(null) }}
          onClose={() => p.setAddMeal(null)} />
      )}
      {pricesOpen && (
        <FoodsPricesSheet {...{ settings, saveSettings, foods, items, currency, lang }} onClose={() => setPricesOpen(false)} />
      )}
      {newFoodFor != null && (
        <CustomFoodSheet onClose={() => setNewFoodFor(null)}
          onSave={async food => {
            const ok = await saveSettings({ custom_foods: [...(settings.custom_foods || []), food] })
            if (!ok) return
            const meal = newFoodFor
            setNewFoodFor(null)
            const f = foodIndex([food])[food.key]
            commit([...items, { meal, food: food.key, amount: f.unit ? 1 : 100, role: f.group }])
          }} />
      )}
      {saveMealOf != null && (
        <SaveMealSheet {...{ t }} defaultName={mealName(saveMealOf)} onClose={() => setSaveMealOf(null)}
          onSave={async name => {
            const mealItems = items.filter(it => it.meal === saveMealOf).map(({ food, amount, role }) => ({ food, amount, role }))
            const ok = await saveSettings({ saved_meals: [...(settings.saved_meals || []), { id: newId(), name, items: mealItems }] })
            if (ok) setSaveMealOf(null)
          }} />
      )}
      {p.editTpl && (
        <TemplateSheet draft={p.editTpl} plan={plan} {...{ t, lang }}
          onClose={() => p.setEditTpl(null)}
          onSave={async (d, regenerate) => {
            const base = { id: d.id, name: d.name, weekdays: d.weekdays, style: d.style, protein_pref: d.protein_pref }
            // A weekday belongs to one template: assigning it here frees it elsewhere.
            const others = plan.templates.filter(x => x.id !== d.id)
              .map(x => ({ ...x, weekdays: (x.weekdays || []).filter(w => !d.weekdays.includes(w)) }))
            let newItems = d.isNew ? items : tpl.items
            if (plan.mode === 'preset' && (d.isNew || regenerate)) newItems = await generateItems(meals, d.style, d.protein_pref)
            const list = d.isNew
              ? [...plan.templates.map(x => others.find(o => o.id === x.id) || x), { ...base, items: newItems }]
              : plan.templates.map(x => (x.id === d.id ? { ...x, ...base, items: newItems } : others.find(o => o.id === x.id) || x))
            await save({ ...plan, templates: list, based_on_kcal: regenerate || d.isNew ? target : plan.based_on_kcal })
            p.setActiveId(d.id)
            p.setEditTpl(null)
          }}
          onDelete={plan.templates.length > 1 && !p.editTpl.isNew ? async () => {
            if (!(await confirmAction({ title: t('diet.plan.deleteDayTitle'), confirmLabel: t('common.delete'), danger: true }))) return
            await save({ ...plan, templates: plan.templates.filter(x => x.id !== p.editTpl.id) })
            p.setActiveId(null)
            p.setEditTpl(null)
          } : null} />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------

function deltaText(t, fmtNumber, delta) {
  const parts = []
  for (const [k, label] of [['protein_g', 'protein'], ['carbs_g', 'carbs'], ['fat_g', 'fat']]) {
    const d = delta[k]
    if (Math.abs(d) >= (k === 'protein_g' ? 1 : 3)) {
      parts.push(t(`diet.plan.delta.${label}`, { n: `${d > 0 ? '+' : '−'}${fmtNumber(Math.abs(d))}` }))
    }
  }
  return parts.join(' · ') || t('diet.plan.delta.same')
}

function SwapSheet({ item, options, t, fmtNumber, amountLabel, fname, onPick, onClose }) {
  const sorted = [...options].sort((a, b) => fname(a.item.food).localeCompare(fname(b.item.food)))
  return (
    <Modal title={t('diet.plan.swapTitle', { food: fname(item.food) })} onClose={onClose}>
      <p className="muted" style={{ fontSize: '0.8rem', marginTop: 0 }}>{t('diet.plan.swapLede')}</p>
      {sorted.map(o => (
        <button key={o.item.food} type="button" className="secondary" onClick={() => onPick(o.item)}
          style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.35rem', textAlign: 'left' }}>
          <span>
            {fname(o.item.food)}
            <span className="muted" style={{ display: 'block', fontSize: '0.74rem' }}>{deltaText(t, fmtNumber, o.delta)}</span>
          </span>
          <span className="tnum">{fmtNumber(o.item.amount)} {amountLabel(o.item)}</span>
        </button>
      ))}
    </Modal>
  )
}

/** Pick a food (or, unless `foodsOnly`, one of "my meals"); also used by the tracker for off-plan food. */
export function AddFoodSheet({ t, lang, foods, prefs = [], dislikes = [], mealLabel, savedMeals = [], foodsOnly = false, onPick, onPickMeal, onNewFood, onClose }) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState(null)
  const [tab, setTab] = useState('foods')
  const needle = q.trim().toLowerCase()
  const name = key => foodName(key, lang, foods)
  const list = Object.values(foods)
    .filter(f => allowed(f, prefs, dislikes))
    .filter(f => (!group || f.group === group) && (!needle || name(f.key).toLowerCase().includes(needle)))
    .sort((a, b) => (b.custom ? 1 : 0) - (a.custom ? 1 : 0) || name(a.key).localeCompare(name(b.key), lang))
  return (
    <Modal title={t('diet.plan.addFoodTitle', { meal: mealLabel })} onClose={onClose}>
      {!foodsOnly && (
        <div className="row" style={{ gap: '0.35rem', marginBottom: '0.6rem' }}>
          <Chip on={tab === 'foods'} onClick={() => setTab('foods')}>{t('diet.plan.tabFoods')}</Chip>
          <Chip on={tab === 'meals'} onClick={() => setTab('meals')}>{t('diet.plan.tabMeals', { count: savedMeals.length })}</Chip>
        </div>
      )}
      {tab === 'meals' ? (
        savedMeals.length === 0 ? <p className="muted" style={{ fontSize: '0.85rem' }}>{t('diet.plan.noSavedMeals')}</p> : savedMeals.map(sm => {
          const kcal = totals(sm.items.filter(it => foods[it.food]), foods).kcal
          return (
            <button key={sm.id} type="button" className="secondary" onClick={() => onPickMeal(sm)}
              style={{ display: 'flex', width: '100%', justifyContent: 'space-between', marginBottom: '0.3rem', textAlign: 'left' }}>
              <span>{sm.name}<span className="muted" style={{ display: 'block', fontSize: '0.74rem' }}>{sm.items.map(it => name(it.food)).join(', ')}</span></span>
              <span className="tnum muted" style={{ fontSize: '0.78rem' }}>{Math.round(kcal)} kcal</span>
            </button>
          )
        })
      ) : (
        <>
          <input type="search" value={q} onChange={ev => setQ(ev.target.value)} placeholder={t('diet.plan.search')} aria-label={t('diet.plan.search')} />
          <div className="row" style={{ gap: '0.35rem', flexWrap: 'wrap', margin: '0.6rem 0' }}>
            <Chip on={!group} onClick={() => setGroup(null)}>{t('diet.plan.groupAll')}</Chip>
            {GROUPS.map(g => <Chip key={g} on={group === g} onClick={() => setGroup(g)}>{t(`diet.plan.group.${g}`)}</Chip>)}
          </div>
          {onNewFood && <button type="button" onClick={onNewFood} style={{ width: '100%', marginBottom: '0.5rem' }}>{t('diet.plan.newFood')}</button>}
          {list.map(f => (
            <button key={f.key} type="button" className="secondary" onClick={() => onPick(f)}
              style={{ display: 'flex', width: '100%', justifyContent: 'space-between', marginBottom: '0.3rem', textAlign: 'left' }}>
              <span>{name(f.key)}{f.custom && <span className="muted" style={{ fontSize: '0.72rem' }}> · {t('diet.plan.mine')}</span>}</span>
              <span className="tnum muted" style={{ fontSize: '0.78rem' }}>{Math.round(f.kcal)} kcal / 100 g</span>
            </button>
          ))}
        </>
      )}
    </Modal>
  )
}

function SaveMealSheet({ t, defaultName, onSave, onClose }) {
  const [name, setName] = useState(defaultName)
  return (
    <Modal title={t('diet.plan.saveMeal')} onClose={onClose}>
      <p className="muted" style={{ fontSize: '0.8rem', marginTop: 0 }}>{t('diet.plan.saveMealLede')}</p>
      <div className="form-group">
        <label htmlFor="saved-meal-name">{t('diet.plan.dayName')}</label>
        <input id="saved-meal-name" value={name} maxLength={40} onChange={ev => setName(ev.target.value)} />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button disabled={!name.trim()} onClick={() => onSave(name.trim())}>{t('common.save')}</button>
      </div>
    </Modal>
  )
}

function TemplateSheet({ draft, plan, t, lang, onSave, onDelete, onClose }) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState(false)
  const days = weekdayNames(lang)
  const preset = plan.mode === 'preset'
  const toggleDay = w => setD(x => ({ ...x, weekdays: x.weekdays.includes(w) ? x.weekdays.filter(v => v !== w) : [...x.weekdays, w].sort() }))
  const run = async regenerate => {
    setBusy(true)
    try { await onSave({ ...d, name: d.name.trim() || t('diet.plan.defaultDay') }, regenerate) } finally { setBusy(false) }
  }
  return (
    <Modal title={t(draft.isNew ? 'diet.plan.newDayTitle' : 'diet.plan.editDay')} onClose={onClose}>
      <div className="form-group">
        <label htmlFor="tpl-name">{t('diet.plan.dayName')}</label>
        <input id="tpl-name" value={d.name} maxLength={40} placeholder={t('diet.plan.dayNamePlaceholder')}
          onChange={ev => setD({ ...d, name: ev.target.value })} />
      </div>
      <WidgetLabel>{t('diet.plan.weekdays')}</WidgetLabel>
      <div className="row" style={{ gap: '0.3rem', flexWrap: 'wrap', margin: '0.4rem 0 0.9rem' }}>
        {days.map((name, w) => <Chip key={w} on={d.weekdays.includes(w)} onClick={() => toggleDay(w)}>{name}</Chip>)}
      </div>
      {preset && (
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="tpl-style">{t('diet.plan.style')}</label>
            <select id="tpl-style" value={d.style} onChange={ev => setD({ ...d, style: ev.target.value })}>
              {STYLES.map(s => <option key={s} value={s}>{t(`diet.plan.styles.${s}`)}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="tpl-pref">{t('diet.plan.proteinPref')}</label>
            <select id="tpl-pref" value={d.protein_pref} onChange={ev => setD({ ...d, protein_pref: ev.target.value })}>
              {PROTEIN_PREFS.map(s => <option key={s} value={s}>{t(`diet.plan.prefs.${s}`)}</option>)}
            </select>
          </div>
        </div>
      )}
      {!preset && draft.isNew && <p className="muted" style={{ fontSize: '0.8rem' }}>{t('diet.plan.copyNote')}</p>}
      <div className="row" style={{ gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '0.5rem' }}>
        {onDelete && <button className="secondary" onClick={onDelete} style={{ marginRight: 'auto' }}>{t('common.delete')}</button>}
        {preset && !draft.isNew && <button className="secondary" disabled={busy} onClick={() => run(true)}>{t('diet.plan.regenerate')}</button>}
        <button disabled={busy} onClick={() => run(false)}>{busy ? t('common.saving') : t('common.save')}</button>
      </div>
    </Modal>
  )
}

/* Line icons (1.75 stroke, same family as the nav icons) */
const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
function SwapIcon() {
  return <svg {...svgProps}><path d="M7 4 3 8l4 4" /><path d="M3 8h14" /><path d="m17 20 4-4-4-4" /><path d="M21 16H7" /></svg>
}
function CloseIcon() {
  return <svg {...svgProps}><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg>
}
function StarIcon() {
  return <svg {...svgProps}><path d="m12 3.5 2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
}

/** One nutrition box in an ingredient tile: the number, its label under it. */
export function Stat({ value, label, strong = false }) {
  return (
    <span className={`stat-box${strong ? ' is-strong' : ''}`}>
      <span className="stat-box-value">{value}</span>
      <span className="stat-box-label">{label}</span>
    </span>
  )
}
