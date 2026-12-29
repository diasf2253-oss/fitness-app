import React, { useEffect, useState } from 'react'
import { isStagingBuild, probeStagingApi } from '../lib/env'
import { useT } from '../i18n/I18nProvider'

/** True once we know this frontend talks to the staging API. */
export function useStaging() {
  const [staging, setStaging] = useState(isStagingBuild)
  useEffect(() => {
    if (staging) return
    let alive = true
    probeStagingApi().then(yes => { if (alive && yes) setStaging(true) })
    return () => { alive = false }
  }, [staging])
  return staging
}

/**
 * Fixed "STAGING" pill, shown whenever this frontend talks to the staging
 * API. Build-time signals show it immediately; otherwise a one-shot ping
 * probe catches a staging backend whose domain doesn't say so.
 */
export default function StagingBadge() {
  const { t } = useT()
  if (!useStaging()) return null
  return <div className="staging-badge" aria-label={t('staging.label')}>STAGING</div>
}
