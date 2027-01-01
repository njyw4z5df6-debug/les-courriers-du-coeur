export type UserSession = {
  accessToken: string
  refreshToken?: string
  pseudo: string
  email: string
  avatar?: string
  createdAt?: string
}

const SESSION_KEY = 'cdc_user_session'

export function getUserSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.accessToken || !parsed?.pseudo) return null
    return parsed
  } catch {
    return null
  }
}

export function saveUserSession(session: UserSession) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  window.dispatchEvent(new Event('cdc-auth-changed'))
}

export function clearUserSession() {
  const previous = getUserSession()
  // Retire uniquement l'inscription au chat, pas les notifications du Café.
  // Le serveur vérifie l'appartenance de l'appareil à la session précédente.
  if (previous && import.meta.env.VITE_HEART_CHAT_PREVIEW === 'true' && 'serviceWorker' in navigator) {
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = await reg?.pushManager.getSubscription()
      if (!sub) return
      await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/rpc/heart_chat', {
        method: 'POST', cache: 'no-store', keepalive: true,
        headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: 'Bearer ' + previous.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'push_off', data: { endpoint: sub.endpoint } }), signal: AbortSignal.timeout(5000),
      })
    })().catch(() => { /* Déconnexion locale même si le réseau est indisponible. */ })
  }
  localStorage.removeItem(SESSION_KEY)
  window.dispatchEvent(new Event('cdc-auth-changed'))
}

// Policy for future subscription integration; this is not a billing entitlement.
// The payment provider must independently enforce the agreed trial.
export const TRIAL_DURATION_DAYS = 7
const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000

export function isTrialActive(session: UserSession | null) {
  const end = getTrialEndDate(session)
  return end !== null && Date.now() < end.getTime()
}

export function getTrialEndDate(session: UserSession | null) {
  if (!session?.createdAt) return null
  const created = new Date(session.createdAt).getTime()
  if (!Number.isFinite(created)) return null
  return new Date(created + TRIAL_DURATION_MS)
}

export function getCurrentPseudo() {
  return getUserSession()?.pseudo || ''
}

export function getCurrentAccessToken() {
  return getUserSession()?.accessToken || ''
}

let pendingRefresh: Promise<UserSession | null> | null = null

/** Refreshes an expired Supabase session without exposing credentials in analytics. */
export async function getFreshUserSession(): Promise<UserSession | null> {
  const session = getUserSession()
  if (!session) return null
  try {
    const part = session.accessToken.split('.')[1]
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
    if (typeof claims.exp === 'number' && claims.exp * 1000 > Date.now() + 60_000) return session
  } catch { /* Invalid token: try refresh below. */ }
  if (!session.refreshToken) return null
  if (pendingRefresh) return pendingRefresh
  pendingRefresh = (async () => {
    try {
      const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refreshToken }),
      })
      if (!response.ok) return null
      const data = await response.json()
      if (!data.access_token || !data.refresh_token) return null
      const current = getUserSession()
      if (!current || current.refreshToken !== session.refreshToken) return null
      const confirmedPseudo = data.user?.user_metadata?.pseudo
      const updated = { ...current, accessToken: data.access_token, refreshToken: data.refresh_token,
        pseudo: typeof confirmedPseudo === 'string' && confirmedPseudo.trim() ? confirmedPseudo : current.pseudo }
      saveUserSession(updated)
      return updated
    } catch { return null }
  })()
  try { return await pendingRefresh } finally { pendingRefresh = null }
}
