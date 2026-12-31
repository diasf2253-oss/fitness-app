import React, { useCallback, useEffect, useMemo, useState, Suspense, lazy } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { apiFetch } from './lib/api'
import { AuthProvider, useAuth } from './auth/auth'
import { ConfirmHost } from './components/ui/ConfirmSheet'
import { QuickLogHost } from './components/training/QuickLog'
// Coach page killed per workbook H9 (grade D) — code kept at pages/Coach.jsx
import Login from './pages/Login'
import Join from './pages/Join'
import FinishJoin from './pages/FinishJoin'
import SetNewPassword from './pages/SetNewPassword'
import AccountStatus from './pages/AccountStatus'
import Tour, { TourContext } from './components/onboarding/Tour'
import { TOUR_DONE_PAYLOAD, shouldShowTour } from './components/onboarding/tourLogic'
import ErrorBoundary from './components/ui/ErrorBoundary'
import StagingBadge from './components/StagingBadge'
import { Loading } from './components/ui/States'
import { PageSkeleton } from './components/loading/Skeleton'
import { SplashHold, settleSplash, splashSteps } from './components/loading/splash'
import { isLocalFirst } from './local/mode'
import { onSyncStep } from './local/syncProgress'
import { ensureFirstSync } from './local/sync'
import AreaBackdrop from './components/backdrop/AreaBackdrop'
import { AreasProvider, useAreas } from './areas/AreasContext'
import { AREA_KEYS, areaForPath, enabledAreas, homeOf, openingArea, readLastArea } from './areas/areas'
import { BottomNav, Sidebar, TopBar } from './components/nav/AreaNav'
import { I18nProvider, useT } from './i18n/I18nProvider'
import { hasDeviceLanguage, readDeviceLanguage } from './i18n'
import HealthSyncBanner from './components/health/HealthSyncBanner'
import { freshnessLabel, useSyncStatus } from './components/health/HealthSync'
import { SYNC_COMPLETE_EVENT } from './local/sync'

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

/** Old links to the manual log now open the same day on the Calendar. */
function LogRedirect() {
  return <Navigate to={`/calendar${useLocation().search}`} replace />
}

/**
 * Each page is its own file, so the app opens without waiting for all of them.
 * Once it is up and idle, the rest is fetched too (preloadPages): changing
 * page stays instant. Offline, the service worker has them all (public/sw.js).
 */
const pages = []
function page(load) {
  pages.push(load)
  return lazy(load)
}
const HealthToday = page(() => import('./pages/HealthToday'))
const Calendar = page(() => import('./pages/Calendar'))
const Insights = page(() => import('./pages/Insights'))
const Report = page(() => import('./pages/Report'))
const Workout = page(() => import('./pages/Workout'))
const Routines = page(() => import('./pages/Routines'))
const History = page(() => import('./pages/History'))
const Ranks = page(() => import('./pages/Ranks'))
const Generator = page(() => import('./pages/Generator'))
const Exercises = page(() => import('./pages/Exercises'))
const ExerciseDetail = page(() => import('./pages/ExerciseDetail'))
const DietToday = page(() => import('./pages/diet/DietToday'))
const DietPlan = page(() => import('./pages/diet/DietPlan'))
const DietOverview = page(() => import('./pages/diet/DietOverview'))
const DietGoal = page(() => import('./pages/diet/DietGoal'))
const Settings = page(() => import('./pages/Settings'))
// Rarely or never needed: not fetched ahead
const Onboarding = lazy(() => import('./components/Onboarding'))
const Admin = lazy(() => import('./pages/Admin'))
const ScanTrial = lazy(() => import('./pages/ScanTrial'))   // staging only

function preloadPages() {
  const start = () => pages.forEach(load => load().catch(() => {}))   // retried when opened
  if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 5000 })
  else setTimeout(start, 1500)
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
  const { adoptLanguage, setLanguage } = useT()
  const { areas, known, area, setAreas } = useAreas()
  const { pathname } = useLocation()

  useEffect(preloadPages, [])

  useEffect(() => {
    apiFetch('/api/settings')
      .then(s => {
        // The account's language wins. An account that never chose one takes
        // the choice made on this device's sign-in screen, if any.
        if (s.language) adoptLanguage(s.language)
        else if (hasDeviceLanguage()) setLanguage(readDeviceLanguage())
        setAreas(enabledAreas(s))
        setOnboarded(s.onboarded !== false); setTouring(shouldShowTour(s))
      })
      .catch(() => { setAreas(AREA_KEYS); setOnboarded(true) })   // never block the app on a settings error
    // Areas switched on or off on another device arrive with a sync
    const refreshAreas = () => apiFetch('/api/settings').then(s => setAreas(enabledAreas(s))).catch(() => {})
    window.addEventListener(SYNC_COMPLETE_EVENT, refreshAreas)
    return () => {
      window.removeEventListener(SYNC_COMPLETE_EVENT, refreshAreas)
      setAreas(null)   // signing out forgets this account's choice
    }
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
        <Suspense fallback={<Loading />}>
          <Onboarding onDone={on => { if (on) setAreas(on); setOnboarded(true); setTouring(true) }} />
        </Suspense>
      </>
    )
  }

  // Which areas are on decides where to open, so wait for it (a moment)
  if (!known) return <SplashHold />

  const isAdmin = user.role === 'admin'
  const home = homeOf(openingArea(areas, readLastArea()))
  const pageArea = areaForPath(pathname)

  return (
    <TourContext.Provider value={tour}>
      <StagingBadge />
      <ScrollToTop />
      <Sidebar areas={areas} area={area} isAdmin={isAdmin}><SyncStatus /></Sidebar>

      <div className="main-content">
        <TopBar area={area} />
        <HealthSyncBanner />
        {pageArea && !areas.includes(pageArea) ? <Navigate to={home} replace /> : (
          // One page crashing leaves the navigation usable; another page clears it
          <ErrorBoundary key={pathname}>
          <Suspense fallback={<PageSkeleton path={pathname} />}>
          <Routes>
            <Route path="/health"         element={<HealthToday />} />
            <Route path="/calendar"       element={<Calendar />} />
            <Route path="/insights"       element={<Insights />} />
            <Route path="/report"         element={<Report />} />

            <Route path="/workout"        element={<Workout />} />
            <Route path="/routines"       element={<Routines />} />
            <Route path="/history"        element={<History />} />
            <Route path="/ranks"          element={<Ranks />} />
            <Route path="/generator"      element={<Generator />} />
            <Route path="/exercises"      element={<Exercises />} />
            <Route path="/exercise/:id"   element={<ExerciseDetail />} />

            <Route path="/diet"           element={<DietToday />} />
            <Route path="/diet/plan"      element={<DietPlan />} />
            <Route path="/diet/overview"  element={<DietOverview />} />
            <Route path="/diet/nutrients" element={<Navigate to="/diet/overview" replace />} />
            <Route path="/diet/goal"      element={<DietGoal />} />

            <Route path="/settings"       element={<Settings />} />
            <Route path="/scan-trial"     element={<ScanTrial />} />
            <Route path="/admin"          element={isAdmin ? <Admin /> : <Navigate to={home} replace />} />
            <Route path="/log"            element={<LogRedirect />} />
            <Route path="*"               element={<Navigate to={home} replace />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        )}
      </div>

      <BottomNav areas={areas} area={area} />

      {touring && <Tour onClose={endTour} canSwitch={areas.length > 1} />}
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
  // The steps come in only if this really is a first sync (it takes a moment)
  useEffect(() => {
    if (ready) return undefined
    const steps = [t('splash.connect'), t('splash.get'), t('splash.save')]
    let stop
    const timer = setTimeout(() => { stop = onSyncStep(done => splashSteps(steps, done)) }, 400)
    return () => { clearTimeout(timer); stop?.() }
  }, [ready, t])
  useEffect(() => {
    if (ready) return undefined
    let alive = true
    ensureFirstSync(user?.id).then(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [])   // once per sign-in (the gate is keyed by user id)
  if (!ready) return <SplashHold />
  return children
}

/** Picks the screen from src/auth/auth.jsx's status — see the list there. */
function AppShell() {
  const { status, user } = useAuth()
  switch (status) {
    case 'loading':      return <SplashHold />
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
  useEffect(settleSplash, [])   // a screen that needs no waiting (signed out): let it go
  return (
    <I18nProvider>
      <AuthProvider>
        <AreasProvider>
          {/* The area's drawn scene, behind every screen */}
          <AreaBackdrop />
          <AppShell />
          {/* One-tap weight / steps / sleep logging (openQuickLog) */}
          <QuickLogHost />
        </AreasProvider>
        {/* In-app "Are you sure?" sheet used instead of window.confirm() */}
        <ConfirmHost />
      </AuthProvider>
    </I18nProvider>
  )
}
