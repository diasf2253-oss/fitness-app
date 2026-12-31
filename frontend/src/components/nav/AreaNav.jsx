/** Navigation around the three areas: the phone's bar, the top bar with the
 *  Settings gear, and the computer's sidebar. */
import React from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { AREAS, areaForPath, homeOf } from '../../areas/areas'
import { useT } from '../../i18n/I18nProvider'
import AreaMark from './AreaMark'
import AreaSwitch from './AreaSwitch'
import NavIcon from './NavIcon'

const active = ({ isActive }) => (isActive ? 'active' : undefined)

/** Phone: this area's four pages, with the area button in the middle. */
export function BottomNav({ areas, area }) {
  const { t } = useT()
  const single = areas.length === 1
  const link = ({ to, label, icon }) => (
    <NavLink key={to} to={to} end={to === homeOf(area)} className={active}>
      <span className="nav-icon"><NavIcon name={icon} /></span>
      <span>{t(label)}</span>
    </NavLink>
  )
  const { tabs } = AREAS[area]
  return (
    <>
      <nav className={`nav${single ? ' is-single' : ''}`} data-tour="tabs" aria-label={t(`areas.${area}`)}>
        {tabs.slice(0, 2).map(link)}
        {!single && <i aria-hidden="true" />}
        {tabs.slice(2).map(link)}
      </nav>
      {!single && <AreaSwitch areas={areas} current={area} />}
    </>
  )
}

/** On every page: which area this is, and the way into Settings. */
export function TopBar({ area }) {
  const { t } = useT()
  const shared = areaForPath(useLocation().pathname) === null   // Settings, Admin: offer the way back
  return (
    <div className="top-bar">
      {shared
        ? <Link className="tap" to={homeOf(area)}>‹ {t(`areas.${area}`)}</Link>
        : <span>{t(`areas.${area}`)}</span>}
      <NavLink to="/settings" className={({ isActive }) => `top-bar-gear${isActive ? ' active' : ''}`}
        aria-label={t('nav.settings')} data-tour="settings">
        <NavIcon name="settings" />
      </NavLink>
    </div>
  )
}

/** Computer: the areas on top, the current one's pages below. */
export function Sidebar({ areas, area, isAdmin, children }) {
  const { t } = useT()
  return (
    <aside className="sidebar">
      <div className="wordmark"><AreaMark />tracker</div>
      {areas.length > 1 && (
        <nav className="sidebar-areas" data-tour="switch" aria-label={t('areas.title')}>
          {areas.map(k => (
            <Link key={k} to={homeOf(k)} data-for={k} aria-current={k === area ? 'true' : undefined}>
              <NavIcon name={k} />{t(`areas.${k}`)}
            </Link>
          ))}
        </nav>
      )}
      <nav data-tour="tabs" aria-label={t(`areas.${area}`)}>
        <div className="sidebar-label">{t(`areas.${area}`)}</div>
        {[...AREAS[area].tabs, ...AREAS[area].more].map(({ to, label, icon }) => (
          <NavLink key={to} to={to} end={to === homeOf(area)} className={active}>
            <NavIcon name={icon} />{t(label)}
          </NavLink>
        ))}
      </nav>
      {isAdmin && (
        <nav>
          <div className="sidebar-label">{t('nav.sectionAdmin')}</div>
          <NavLink to="/admin" className={active}><NavIcon name="admin" />{t('nav.admin')}</NavLink>
        </nav>
      )}
      {children}
    </aside>
  )
}
