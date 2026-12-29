import React from 'react'
import { useT } from '../../i18n/I18nProvider'

const link = (href, text) => <a href={href} target="_blank" rel="noopener noreferrer">{text}</a>

/** The credits the food databases ask for (BLS: CC BY 4.0, Open Food Facts: ODbL,
 *  TACO: name the source). Keep it on the Overview page and in Settings. */
export default function FoodCredits() {
  const { t } = useT()
  return (
    <p className="muted" style={{ textAlign: 'center', fontSize: '0.8rem' }}>
      {t('diary.credits')}{' '}
      {link('https://fdc.nal.usda.gov', 'USDA FoodData Central')} · {link('https://blsdb.de', 'Max Rubner-Institut: Bundeslebensmittelschlüssel (BLS) 4.0')}
      {' '}({link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}, {t('diary.abridged')}) · {link('https://nepa.unicamp.br', 'TACO, 4ª ed., NEPA/UNICAMP, 2011')}
      {' '}· {link('https://world.openfoodfacts.org', 'Open Food Facts')} ({link('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL')})
    </p>
  )
}
