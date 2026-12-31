/**
 * The Supabase client — the app's login service.
 *
 * Supabase handles everything about *signing in*: email + password, the
 * Google button, "forgot password" emails, keeping you signed in (it saves
 * the session in this device's localStorage and quietly renews the
 * short-lived access token). The app's own backend still decides who is
 * *allowed in* — invite code, admin approval — see src/auth/auth.jsx.
 *
 * Every API request carries the current access token as
 * `Authorization: Bearer <token>` (src/lib/api.js, src/local/sync.js); the
 * backend verifies it (backend/app/core/supabase_auth.py).
 *
 * Configured at build time with two Vite env vars — both public by design
 * (the publishable key only identifies the project; it unlocks nothing):
 *   VITE_SUPABASE_URL              https://<project-ref>.supabase.co
 *   VITE_SUPABASE_PUBLISHABLE_KEY  the project's publishable (or legacy anon) key
 * Missing ⇒ `supabase` is null and the app shows a "login isn't set up" screen.
 */
// Only its sign-in part: the app never uses Supabase's database, storage or
// realtime clients, and the whole package is several times the size.
import { AuthClient } from '@supabase/auth-js'

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY)

/**
 * Email links (confirm address, reset password) and Google sign-ins come
 * back to the app with the outcome in the URL fragment
 * (`#access_token=…&type=recovery`, or `#error_description=…`). supabase-js
 * reads and then clears that fragment while it starts up, so capture the two
 * things the UI needs first: "this is a password-reset visit" and any error.
 */
export function readLandingFragment(hash) {
  try {
    const params = new URLSearchParams(String(hash || '').replace(/^#/, ''))
    return {
      recovery: params.get('type') === 'recovery',
      error: params.get('error_description') || params.get('error') || null,
    }
  } catch {
    return { recovery: false, error: null }
  }
}

export const landing = readLandingFragment(
  typeof window === 'undefined' ? '' : window.location.hash,
)

/** Where the session is saved: the name supabase-js uses, so nobody who was
 *  signed in before is signed out. Never change it. */
export const sessionKey = url => `sb-${new URL(url).hostname.split('.')[0]}-auth-token`

export const supabase = supabaseConfigured
  ? {
      auth: new AuthClient({
        url: `${SUPABASE_URL}/auth/v1`,
        headers: { Authorization: `Bearer ${SUPABASE_KEY}`, apikey: SUPABASE_KEY },
        storageKey: sessionKey(SUPABASE_URL),
        persistSession: true,      // stay signed in across launches of the phone app
        autoRefreshToken: true,    // renew the ~1-hour access token before it lapses
        detectSessionInUrl: true,  // finish Google / email-link sign-ins that land here
        // The default today, pinned on purpose: the admin's password-reset
        // links (made server-side) only work with the implicit flow.
        flowType: 'implicit',
      }),
    }
  : null

/** Who is signed in according to this device alone (no network, may have
 *  lapsed), or a value that matches nobody. */
export function savedSessionUser() {
  try {
    return JSON.parse(localStorage.getItem(sessionKey(SUPABASE_URL)))?.user?.id || 'nobody'
  } catch {
    return 'nobody'
  }
}

/** The current access token, or null when nobody is signed in. Renews an
 *  expired one first when it can; never throws. */
export async function getAccessToken() {
  if (!supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token ?? null
  } catch {
    return null
  }
}

/** Where Supabase sends people back to after an email link or Google.
 *  Must be listed under Authentication → URL Configuration → Redirect URLs. */
export function appRedirectUrl() {
  return `${window.location.origin}/`
}
