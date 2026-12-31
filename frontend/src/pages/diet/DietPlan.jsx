/** Diet · Plan — "follow a diet?", or the meal plan itself. */
import React from 'react'
import MealPlanner from '../../components/diet/MealPlanner'
import { ErrorBox } from '../../components/ui/States'
import Skeleton from '../../components/loading/Skeleton'
import { useT } from '../../i18n/I18nProvider'
import { useDiet } from './useDiet'

export default function DietPlan() {
  const { t } = useT()
  const { data, settings, setSettings, loading, error } = useDiet()
  return (
    <div className="page">
      <h1>{t('areas.tabs.plan')}</h1>
      <ErrorBox error={error} />
      {loading && <Skeleton kind="cards" />}
      {data && settings && <MealPlanner data={data} settings={settings} onSettings={setSettings} />}
    </div>
  )
}
