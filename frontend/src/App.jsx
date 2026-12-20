import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Routes, Route, Navigate, NavLink, useLocation } from 'react-router-dom'
import { apiFetch } from './lib/api'
import { AuthProvider, useAuth } from './auth/auth'
import { ConfirmHost } from './components/ui/ConfirmSheet'
import { QuickLogHost } from './components/training/QuickLog'
import Dashboard from './pages/Dashboard'
import Workout from './pages/Workout'
import Routines from './pages/Routines'
import Exercises from './pages/Exercises'
import History from './pages/History'
import ExerciseDetail from './pages/ExerciseDetail'
import Settings from './pages/Settings'
import Log from './pages/Log'
import Insights from './pages/Insights'
import Ranks from './pages/Ranks'
import Generator from './pages/Generator'
import Report from './pages/Report'
import Diet from './pages/Diet'
// Coach page killed per workbook H9 (grade D) — code kept at pages/Coach.jsx
import Login from './pages/Login'
import Join from './pages/Join'
import FinishJoin from './pages/FinishJoin'
import SetNewPassword from './pages/SetNewPassword'
import AccountStatus from './pages/AccountStatus'
import Admin from './pages/Admin'
import Onboarding from './components/Onboarding'
import Tour, { TourContext } from './components/onboarding/Tour'
import { TOUR_DONE_PAYLOAD, TOUR_TARGET_BY_ROUTE, shouldShowTour } from './components/onboarding/tourLogic'
import StagingBadge from './components/StagingBadge'
import { Loading } from './components/ui/States'
import { isLocalFirst } from './local/mode'
import { ensureFirstSync } from './local/sync'
import ForestBackdrop from './components/backdrop/ForestBackdrop'
import { I18nProvider, useT } from './i18n/I18nProvider'
import { hasDeviceLanguage, readDeviceLanguage } from './i18n'
import HealthSyncBanner from './components/health/HealthSyncBanner'
import { freshnessLabel, useSyncStatus } from './components/health/HealthSync'

// Crisp stroke icons (inherit currentColor → active state recolors for free)
const Icon = {
  home: (
    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10" />
  ),
  workout: (
    <path d="M4 9v6 M7 7v10 M17 7v10 M20 9v6 M7 12h10" />
  ),
  routines: (
    <path d="M8 3h8v3H8z M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2 M9 12h6 M9 16h6" />
  ),
  history: (
    <path d="M22 12h-4l-3 8L9 4l-3 8H2" />
  ),
  settings: (
    <path d="M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6" />
  ),
  exercises: (
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
  ),
  log: (
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7 M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z" />
  ),
  insights: (
    <path d="M3 3v18h18 M7 14l4-4 3 3 5-6" />
  ),
  coach: (
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z" />
  ),
  ranks: (
    <path d="M8 21h8 M12 17v4 M7 4h10v6a5 5 0 0 1-10 0z M7 6H4a1 1 0 0 0-1 1 4 4 0 0 0 4 4 M17 6h3a1 1 0 0 1 1 1 4 4 0 0 1-4 4" />
  ),
  diet: (
    <path d="M12 8c-1.5-3-6-3-7 0-1 3 2 8 5 11 1 1 3 1 4 0 3-3 6-8 5-11-1-3-5.5-3-7 0 M12 8V4 M12 4c0-1 1-2 2-2" />
  ),
  admin: (
    <path d="M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6z M9 12l2 2 4-4" />
  ),
}

function NavIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {Icon[name]}
    </svg>
  )
}

// Bottom navigation (phone) — the five primary destinations
const NAV_ITEMS = [
  { to: '/',        label: 'nav.home',     icon: 'home' },
  { to: '/workout', label: 'nav.workout',  icon: 'workout' },
  { to: '/diet',    label: 'nav.diet',     icon: 'diet' },
  { to: '/history', label: 'nav.history',  icon: 'history' },
  { to: '/settings',label: 'nav.settings', icon: 'settings' },
]

// Sidebar (desktop ≥1024px) — same destinations, grouped like a workspace
const SIDEBAR_SECTIONS = [
  {
    label: 'nav.sectionGeneral',
    items: [
      { to: '/',         label: 'nav.dashboard', icon: 'home' },
      { to: '/workout',  label: 'nav.workout',   icon: 'workout' },
      { to: '/routines', label: 'nav.routines',  icon: 'routines' },
      { to: '/history',  label: 'nav.history',   icon: 'history' },
      { to: '/diet',     label: 'nav.diet',      icon: 'diet' },
      { to: '/insights', label: 'nav.insights',  icon: 'insights' },
      { to: '/report',   label: 'nav.report',    icon: 'insights' },
      { to: '/ranks',    label: 'nav.ranks',     icon: 'ranks' },
    ],
  },
  {
    label: 'nav.sectionTools',
    items: [
      { to: '/generator', label: 'nav.generator', icon: 'workout' },
      { to: '/exercises', label: 'nav.exercises', icon: 'exercises' },
      { to: '/log',       label: 'nav.manualLog', icon: 'log' },
      { to: '/settings',  label: 'nav.settings',  icon: 'settings' },
    ],
  },
]

/**
 * Quiet "is data flowing" line at the sidebar foot.
 *
 * Reads /api/health/sync-status rather than settings.health_last_ingest: the
 * latter is served from IndexedDB in local-first mode, where it defaults to
 * null, so this used to read "Not synced yet" even on a perfectly synced
 * phone. Freshness of the actual rows is both truer and computable offline.
 */
function SyncStatus() {
  const { status, unreachable } = useSyncStatus()
  const { t } = useT()

  // Every check has failed — say so rather than disappearing, which would
  // otherwise look identical to "still loading" forever.
  if (unreachable) {
    return (
      <div className="sidebar-sync">
        <span className="sync-dot" style={{ background: 'var(--color-warning)' }} />
        {t('health.sidebar.checkFailed')}
      </div>
    )
  }
  if (!status) return null
  const days = status.stalest_days
  const fresh = days !== null && days <= 1
  return (
    <div className="sidebar-sync">
      <span
        className="sync-dot"
        style={{
          background: fresh ? 'var(--color-success)'
            : days === null ? 'var(--color-muted)' : 'var(--color-warning)',
        }}
      />
      {status.has_any_data ? t('health.sidebar.status', { when: freshnessLabel(days) }) : t('health.sidebar.notSynced')}
    </div>
  )
}

// Navigating to a new page should land at the top, not inherit scroll depth
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Sidebar({ isAdmin }) {
  const { t } = useT()
  return (
    <aside className="sidebar">
      {/* Wordmark — placeholder name, easy to rebrand later */}
      <div className="wordmark">tracker<span className="text-primary">.</span></div>
      {SIDEBAR_SECTIONS.map(section => (
        <nav key={section.label}>
          <div className="sidebar-label">{t(section.label)}</div>
          {section.items.map(({ to, label, icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              data-tour={TOUR_TARGET_BY_ROUTE[to]}
              className={({ isActive }) => isActive ? 'active' : undefined}
            >
              <NavIcon name={icon} />
              {t(label)}
            </NavLink>
          ))}
        </nav>
      ))}
      {isAdmin && (
        <nav>
          <div className="sidebar-label">{t('nav.sectionAdmin')}</div>
          <NavLink to="/admin" className={({ isActive }) => isActive ? 'active' : undefined}>
            <NavIcon name="admin" />
            {t('nav.admin')}
          </NavLink>
        </nav>
      )}
      <SyncStatus />
    </aside>
  )
}

/** Everything shown once the account is confirmed active. */
function AuthedApp({ user }) {
  // First-run gate: show the onboarding wizard only when settings say the
  // user hasn't onboarded. `null` = still loading (render nothing wizard-wise).
  // Declared before any conditional return — hooks must run unconditionally.
  const [onboarded, setOnboarded] = useState(null)
  // The "how the app works" tour: shown once after the intro (tour_seen ===
  // false), or on demand from Settings via the TourContext.
  const [touring, setTouring] = useState(false)
  const { t, adoptLanguage, setLanguage } = useT()

  useEffect(() => {
    apiFetch('/api/settings')
      .then(s => {
        // The account's language wins. An account that never chose one takes
        // the choice made on this device's sign-in screen, if any.
        if (s.language) adoptLanguage(s.language)
        else if (hasDeviceLanguage()) setLanguage(readDeviceLanguage())
        setOnboarded(s.onboarded !== false); setTouring(shouldShowTour(s))
      })
      .catch(() => setOnboarded(true))   // never block the app on a settings error
  }, [])

  const endTour = useCallback(() => {
    setTouring(false)
    // Best effort: if this fails, the tour simply shows again next launch.
    apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(TOUR_DONE_PAYLOAD) }).catch(() => {})
  }, [])
  const tour = useMemo(() => ({ startTour: () => setTouring(true) }), [])

  if (onboarded === false) {
    return (
      <>
        <StagingBadge />
        {/* The intro saves tour_seen: false, so the tour follows it. */}
        <Onboarding onDone={() => { setOnboarded(true); setTouring(true) }} />
      </>
    )
  }

  const isAdmin = user.role === 'admin'

  return (
    <TourContext.Provider value={tour}>
      <StagingBadge />
      <ScrollToTop />
      <Sidebar isAdmin={isAdmin} />

      <div className="main-content">
        <HealthSyncBanner />
        <Routes>
          <Route path="/"             element={<Dashboard />} />
          <Route path="/workout"      element={<Workout />} />
          <Route path="/routines"     element={<Routines />} />
          <Route path="/exercises"    element={<Exercises />} />
          <Route path="/history"      element={<History />} />
          <Route path="/exercise/:id" element={<ExerciseDetail />} />
          <Route path="/log"          element={<Log />} />
          <Route path="/insights"     element={<Insights />} />
          <Route path="/ranks"        element={<Ranks />} />
          <Route path="/generator"    element={<Generator />} />
          <Route path="/report"       element={<Report />} />
          <Route path="/diet"         element={<Diet />} />
          <Route path="/settings"     element={<Settings />} />
          <Route path="/admin"        element={isAdmin ? <Admin /> : <Navigate to="/" replace />} />
          <Route path="/login"        element={<Navigate to="/" replace />} />
          <Route path="/join"         element={<Navigate to="/" replace />} />
          <Route path="*"             element={<Navigate to="/" replace />} />
        </Routes>
      </div>

      {/* Fixed bottom navigation bar (phone only — hidden at desktop) */}
      <nav className="nav">
        {NAV_ITEMS.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            data-tour={TOUR_TARGET_BY_ROUTE[to]}
            className={({ isActive }) => isActive ? 'active' : undefined}
          >
            <span className="nav-icon"><NavIcon name={icon} /></span>
            {t(label)}
          </NavLink>
        ))}
      </nav>

      {touring && <Tour onClose={endTour} />}
    </TourContext.Provider>
  )
}

/** Everything shown while signed out — no data, no sidebar, no nav. */
function AnonApp() {
  return (
    <>
      <StagingBadge />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/join"  element={<Join />} />
        <Route path="*"      element={<Navigate to="/login" replace />} />
      </Routes>
    </>
  )
}

/** Signed in with Supabase, but not (yet) let into the app. */
function Gate({ children }) {
  return (
    <>
      <StagingBadge />
      {children}
    </>
  )
}

/**
 * Local-first only: on a device that has never synced for this account, wait
 * for the first sync before showing the app. Otherwise every screen opens on
 * an empty local copy (no exercises, no history) and doesn't refresh when the
 * data lands — and empty local settings would show an existing account the
 * new-account intro. Already-synced devices pass straight through, and the
 * wait is capped (see ensureFirstSync), so an offline open still gets in.
 */
export function FirstSyncGate({ user, children }) {
  const { t } = useT()
  const [ready, setReady] = useState(() => !isLocalFirst())
  useEffect(() => {
    if (ready) return undefined
    let alive = true
    ensureFirstSync(user?.id).then(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [])   // once per sign-in (the gate is keyed by user id)
  if (!ready) return <Gate><Loading label={t('states.firstSync')} /></Gate>
  return children
}

/** Picks the screen from src/auth/auth.jsx's status — see the list there. */
function AppShell() {
  const { status, user } = useAuth()
  switch (status) {
    case 'loading':      return null
    case 'ready':        return <FirstSyncGate key={user?.id} user={user}><AuthedApp user={user} /></FirstSyncGate>
    case 'needs_invite': return <Gate><FinishJoin /></Gate>
    case 'recovery':     return <Gate><SetNewPassword /></Gate>
    case 'pending':
    case 'disabled':
    case 'unreachable':
    case 'server_error':
    case 'unconfigured': return <Gate><AccountStatus kind={status} /></Gate>
    default:             return <AnonApp />   // 'signed_out'
  }
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        {/* Decorative scene behind every screen — rendered once, never scrolls */}
        <ForestBackdrop />
        <AppShell />
        {/* In-app "Are you sure?" sheet used instead of window.confirm() */}
        <ConfirmHost />
        {/* One-tap weight / steps / sleep logging (openQuickLog) */}
        <QuickLogHost />
      </AuthProvider>
    </I18nProvider>
  )
}
