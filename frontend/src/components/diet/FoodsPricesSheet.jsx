/**
 * Diet planner phase 2 — "Foods & prices": the currency, a price for each food
 * in the day's plan (per kg, per litre, or per piece/slice/tbsp), and the
 * user's own foods (add, edit, delete). Everything is saved on settings
 * (food_prices, currency, custom_foods) through PUT /api/settings.
 */
import React, { useState } from 'react'
import Modal from '../ui/Modal'
import WidgetLabel from '../ui/WidgetLabel'
import { confirmAction } from '../ui/ConfirmSheet'
import { parseDecimal } from '../../lib/num'
import { useT } from '../../i18n/I18nProvider'
import { CURRENCIES, GROUPS, foodName, newCustomKey } from '../../local/mealPlan'

export default function FoodsPricesSheet({ settings, saveSettings, foods, items, currency, lang, onClose }) {
  const { t, fmtNumber } = useT()
  const [editing, setEditing] = useState(null) // custom food being edited, or 'new'
  const [pickedPer, setPickedPer] = useState({}) // "per" chosen before a price is typed
  const prices = settings.food_prices || {}
  const custom = settings.custom_foods || []
  const keys = [...new Set([...items.map(it => it.food), ...Object.keys(prices), ...custom.map(c => c.key)])]
    .filter(k => foods[k])
    .sort((a, b) => foodName(a, lang, foods).localeCompare(foodName(b, lang, foods), lang))

  function setPrice(key, price, per) {
    const next = { ...prices }
    if (price == null) delete next[key]
    else next[key] = { price, per }
    saveSettings({ food_prices: next })
  }

  async function removeCustom(c) {
    const plan = settings.diet_plan
    const used = (plan?.templates || []).some(x => x.items.some(it => it.food === c.key))
    if (!(await confirmAction({
      title: t('diet.prices.deleteTitle', { food: c.name }),
      message: used ? t('diet.prices.deleteUsed') : undefined,
      confirmLabel: t('common.delete'), danger: true,
    }))) return
    const nextPrices = { ...prices }
    delete nextPrices[c.key]
    // One save that drops the food everywhere it's named, so the server's
    // "unknown food" check never trips on a half-done delete.
    saveSettings({
      custom_foods: custom.filter(x => x.key !== c.key),
      food_prices: nextPrices,
      saved_meals: (settings.saved_meals || []).map(m => ({ ...m, items: m.items.filter(it => it.food !== c.key) }))
        .filter(m => m.items.length),
      disliked_foods: (settings.disliked_foods || []).filter(k => k !== c.key),
      ...(plan ? { diet_plan: { ...plan, templates: plan.templates.map(x => ({ ...x, items: x.items.filter(it => it.food !== c.key) })) } } : {}),
    })
  }

  if (editing) {
    return (
      <CustomFoodSheet initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSave={async food => {
          const list = editing === 'new' ? [...custom, food] : custom.map(c => (c.key === food.key ? food : c))
          if (await saveSettings({ custom_foods: list })) setEditing(null)
        }} />
    )
  }

  return (
    <Modal title={t('diet.prices.title')} onClose={onClose}>
      <div className="form-group">
        <label htmlFor="currency">{t('diet.prices.currency')}</label>
        <select id="currency" value={currency} onChange={ev => saveSettings({ currency: ev.target.value })}>
          {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <p className="muted" style={{ fontSize: '0.8rem' }}>{t('diet.prices.lede')}</p>
      {keys.map(k => {
        const f = foods[k]
        const p = prices[k]
        const pers = f.unit ? ['kg', 'unit'] : ['kg', 'l']
        const per = p?.per && pers.includes(p.per) ? p.per : (pickedPer[k] || 'kg')
        return (
          <div key={k} className="row" style={{ gap: '0.4rem', padding: '0.3rem 0', borderBottom: '1px solid var(--color-border)', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 140px', fontSize: '0.88rem' }}>
              {foodName(k, lang, foods)}
              {f.custom && (
                <>
                  {' '}<button type="button" className="secondary" style={{ minHeight: 0, padding: '0 0.4rem', fontSize: '0.72rem' }}
                    onClick={() => setEditing(custom.find(c => c.key === k))}>{t('diet.prices.edit')}</button>
                  {' '}<button type="button" className="secondary" style={{ minHeight: 0, padding: '0 0.4rem', fontSize: '0.72rem' }}
                    onClick={() => removeCustom(custom.find(c => c.key === k))}>{t('common.delete')}</button>
                </>
              )}
            </span>
            <input type="text" inputMode="decimal" defaultValue={p ? fmtNumber(p.price) : ''} placeholder="—"
              aria-label={t('diet.prices.priceOf', { food: foodName(k, lang, foods) })} style={{ width: 80 }}
              onBlur={ev => {
                const v = parseDecimal(ev.target.value)
                if (ev.target.value.trim() === '') { if (p) setPrice(k, null) }
                else if (v != null && v >= 0 && v !== p?.price) setPrice(k, v, per)
              }} />
            <select value={per} aria-label={t('diet.prices.per')} style={{ width: 'auto' }}
              onChange={ev => (p ? setPrice(k, p.price, ev.target.value) : setPickedPer({ ...pickedPer, [k]: ev.target.value }))}>
              {pers.map(x => <option key={x} value={x}>{t(`diet.prices.perUnit.${x === 'unit' ? f.unit : x}`)}</option>)}
            </select>
          </div>
        )
      })}
      <button type="button" style={{ width: '100%', marginTop: '0.75rem' }} onClick={() => setEditing('new')}>{t('diet.plan.newFood')}</button>
    </Modal>
  )
}

const num = v => parseDecimal(v)

/** Create or edit one custom food (values per 100 g). */
export function CustomFoodSheet({ initial, onSave, onClose }) {
  const { t } = useT()
  const [f, setF] = useState(() => ({
    name: initial?.name || '', group: initial?.group || 'protein',
    kcal: initial ? String(initial.kcal) : '', protein_g: initial ? String(initial.protein_g) : '',
    carbs_g: initial ? String(initial.carbs_g) : '', fat_g: initial ? String(initial.fat_g) : '',
    fiber_g: initial?.fiber_g ? String(initial.fiber_g) : '',
    unit: initial?.unit || '', unit_g: initial?.unit_g ? String(initial.unit_g) : '',
  }))
  const set = k => ev => setF({ ...f, [k]: ev.target.value })
  const macros = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']
  const bad = !f.name.trim()
    || [['kcal', 900], ['protein_g', 100], ['carbs_g', 100], ['fat_g', 100]].some(([k, max]) => !(num(f[k]) >= 0 && num(f[k]) <= max))
    || (f.fiber_g !== '' && !(num(f.fiber_g) >= 0 && num(f.fiber_g) <= 100))
    || (f.unit && !(num(f.unit_g) > 0 && num(f.unit_g) <= 1000))
  const submit = () => onSave({
    key: initial?.key || newCustomKey(), name: f.name.trim(), group: f.group,
    unit: f.unit || null, unit_g: f.unit ? num(f.unit_g) : null, tags: initial?.tags || [],
    kcal: num(f.kcal), protein_g: num(f.protein_g), carbs_g: num(f.carbs_g), fat_g: num(f.fat_g),
    fiber_g: f.fiber_g === '' ? 0 : num(f.fiber_g),
  })
  return (
    <Modal title={t(initial ? 'diet.prices.editFood' : 'diet.plan.newFood')} onClose={onClose}>
      <div className="form-group">
        <label htmlFor="cf-name">{t('diet.prices.foodName')}</label>
        <input id="cf-name" value={f.name} maxLength={40} onChange={set('name')} />
      </div>
      <div className="form-group">
        <label htmlFor="cf-group">{t('diet.prices.group')}</label>
        <select id="cf-group" value={f.group} onChange={set('group')}>
          {GROUPS.map(g => <option key={g} value={g}>{t(`diet.plan.group.${g}`)}</option>)}
        </select>
      </div>
      <WidgetLabel>{t('diet.prices.per100')}</WidgetLabel>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: '0.5rem', margin: '0.4rem 0 0.8rem' }}>
        {macros.map(k => (
          <div key={k} className="form-group" style={{ margin: 0 }}>
            <label htmlFor={`cf-${k}`}>{t(`diet.prices.macro.${k}`)}</label>
            <input id={`cf-${k}`} type="text" inputMode="decimal" value={f[k]} onChange={set(k)} />
          </div>
        ))}
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cf-unit">{t('diet.prices.unit')}</label>
          <select id="cf-unit" value={f.unit} onChange={set('unit')}>
            <option value="">{t('diet.prices.grams')}</option>
            {['piece', 'slice', 'tbsp'].map(u => <option key={u} value={u}>{t(`diet.prices.perUnit.${u}`)}</option>)}
          </select>
        </div>
        {f.unit && (
          <div className="form-group">
            <label htmlFor="cf-unit-g">{t('diet.prices.unitGrams')}</label>
            <input id="cf-unit-g" type="text" inputMode="decimal" value={f.unit_g} onChange={set('unit_g')} />
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button disabled={bad} onClick={submit}>{t('common.save')}</button>
      </div>
    </Modal>
  )
}
