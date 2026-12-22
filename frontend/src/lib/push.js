/**
 * Rest-over push notifications — the phone side.
 *
 * Flow (server side in backend/app/services/push.py):
 *   enableRestAlerts()  — from a TAP: ask permission → subscribe this device
 *                         with the server's VAPID key → send it to the server
 *   scheduleRest(secs)  — a rest started/resumed: "notify me in secs"
 *   cancelRest()        — skipped/paused/dismissed: "never mind"
 *
 * iPhone rules: push only works for the app installed on the Home Screen
 * (iOS 16.4+), and the permission prompt only appears when asked from a tap.
 *
 * All of this is best-effort: offline, unsupported or switched off, these
 * calls quietly do nothing and the in-app timer still works.
 */
import { apiFetch } from './api'

const ON_KEY = 'rest_alerts_on'
const listeners = new Set()

export function pushSupported() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** Installed to the Home Screen (iOS only allows push there). */
export function isInstalled() {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
  } catch { return false }
}

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function flagOn() {
  try { return localStorage.getItem(ON_KEY) === '1' } catch { return false }
}
function setFlag(on) {
  try { localStorage.setItem(ON_KEY, on ? '1' : '0') } catch { /* ignore */ }
  listeners.forEach(fn => { try { fn() } catch { /* ignore */ } })
}

/** Re-render hook for the Settings toggle / Workout prompt. */
export function subscribeRestAlerts(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Where this device stands:
 *  'unsupported'   — browser can't do push
 *  'needs-install' — iPhone, but opened in Safari rather than the Home Screen app
 *  'denied'        — the user said no (only fixable in iOS Settings)
 *  'on'            — subscribed
 *  'off'           — can be turned on
 */
export function restAlertStatus() {
  if (!pushSupported()) return isIOS() && !isInstalled() ? 'needs-install' : 'unsupported'
  if (isIOS() && !isInstalled()) return 'needs-install'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'granted' && flagOn()) return 'on'
  return 'off'
}

export function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

/**
 * Turn rest alerts on for this device. Call straight from a tap handler —
 * requestPermission() must be the first thing that happens.
 * Resolves to the new status; throws an Error with a user-facing message key
 * ('push.notConfigured' / 'push.failed') when the server side isn't ready.
 */
export async function enableRestAlerts() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    setFlag(false)
    return restAlertStatus()
  }
  const config = await apiFetch('/api/push/config')
  if (!config?.enabled || !config.vapid_public_key) throw new Error('push.notConfigured')
  try {
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,   // every push shows a notification (iOS requires it)
        applicationServerKey: urlBase64ToUint8Array(config.vapid_public_key),
      })
    }
    const json = sub.toJSON()
    await apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
    })
  } catch (err) {
    throw new Error('push.failed', { cause: err })
  }
  setFlag(true)
  return 'on'
}

/** Turn rest alerts off for this device (unsubscribes it everywhere). */
export async function disableRestAlerts() {
  setFlag(false)
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      const endpoint = sub.endpoint
      await sub.unsubscribe()
      await apiFetch('/api/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint }) })
    }
  } catch { /* already gone / offline — the server drops dead subscriptions itself */ }
}

/**
 * A rest started (or resumed): ask the server to notify in `seconds`.
 * Resolves to false when alerts are on but this one couldn't be booked, so
 * the screen can say so (hiding it once left Settings saying "on" while no
 * alert ever arrived). `keepalive` lets the request finish even if the app
 * is closed right after ticking the set.
 */
export function scheduleRest(seconds, { title, body } = {}) {
  if (restAlertStatus() !== 'on' || !(seconds > 0)) return Promise.resolve(true)
  return apiFetch('/api/push/rest', {
    method: 'POST',
    keepalive: true,
    body: JSON.stringify({ seconds: Math.min(3600, Math.round(seconds)), title, body }),
  }).then(res => res?.scheduled !== false, () => false)
}

/** The rest was skipped, paused or dismissed: don't notify. */
export function cancelRest() {
  if (restAlertStatus() !== 'on') return Promise.resolve()
  return apiFetch('/api/push/rest', { method: 'DELETE', keepalive: true }).catch(() => {})
}
