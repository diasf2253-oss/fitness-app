/** Diet · Nutrients — vitamins and minerals against their daily targets. */
import React from 'react'
import NutrientBreakdown from '../../components/health/NutrientBreakdown'
import { ErrorBox, Loading } from '../../components/ui/States'
import { useDashboard } from '../../lib/useDashboard'
import { useT } from '../../i18n/I18nProvider'
import MicroList from '../../components/diet/MicroList'
import { useDiet } from './useDiet'

export default function DietNutrients() {
  const { t } = useT()
  const { data, loading, error } = useDiet()
  const { data: dash } = useDashboard()
  const micros = dash?.nutrition_today.micros ?? {}
  return (
    <div className="page">
      <h1>{t('areas.tabs.nutrients')}</h1>
      <ErrorBox error={error} />
      {loading && <Loading />}
      {data && <NutrientBreakdown nutrients={data.nutrients} days={data.nutrient_days} />}
      {Object.keys(micros).length > 0 && <div className="card"><MicroList micros={micros} /></div>}
    </div>
  )
}
