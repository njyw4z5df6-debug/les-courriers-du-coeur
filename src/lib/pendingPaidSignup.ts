import { SITE_HOST } from '../config/site'
import { readAudiencePreference } from './audienceMeasurement'
import { ADS_CLICK_MAX_AGE, isFreshTimestamp, isNeutralAdLanding, isNeutralSignupUrl } from './googleAdsPolicy'

const KEY = 'cdc_paid_signup_pending_v1'
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type AuthUser = {
  id?: unknown
  created_at?: unknown
  email_confirmed_at?: unknown
  identities?: { provider?: unknown }[]
}

type Pending = { salt: string; digest: string; startedAt: number }

function eligibleDirectUrl() {
  return location.hostname === SITE_HOST && readAudiencePreference() === 'accepted'
    && isNeutralSignupUrl(new URL(location.href))
}

function dateValue(value: unknown) {
  return typeof value === 'string' ? Date.parse(value) : NaN
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function digest(salt: string, id: string, createdAt: number) {
  const input = new TextEncoder().encode(salt + ':' + id.toLowerCase() + ':' + createdAt)
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)))
}

function parse(raw: string | null): Pending | null {
  try {
    const value = JSON.parse(raw || 'null')
    return value && typeof value.salt === 'string' && /^[a-f0-9]{32}$/.test(value.salt)
      && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest)
      && typeof value.startedAt === 'number' && isFreshTimestamp(String(value.startedAt), ADS_CLICK_MAX_AGE)
      ? value : null
  } catch { return null }
}

export function clearPendingPaidSignup() {
  try { localStorage.removeItem(KEY) } catch { /* fail closed */ }
}

export function syncPendingPaidSignupContext() {
  try {
    const url = new URL(location.href)
    const endpoint = url.pathname === '/' || url.pathname === '/compte'
    // The existing Supabase email link may open a new tab. Keep the pending
    // receipt during this navigation only; never consume it on a callback URL.
    const signupCallback = endpoint && !url.search && new URLSearchParams(url.hash.slice(1)).get('type') === 'signup'
    const publicHome = url.pathname === '/' && !url.search && !url.hash
    if (url.hostname !== SITE_HOST || readAudiencePreference() !== 'accepted'
      || !(publicHome || isNeutralAdLanding(url) || isNeutralSignupUrl(url) || signupCallback)
      || !parse(localStorage.getItem(KEY))) clearPendingPaidSignup()
  } catch { clearPendingPaidSignup() }
}

// Only a direct signup response known to be new can establish a receipt.
// Shared storage lets the same browser profile continue in a second tab.
// Persist only a fresh salt + a pseudonymous digest, never raw Auth IDs,
// email, credentials, page URLs, click IDs, or text. Nothing here is an
// authorization decision and nothing is sent to Google.
export async function rememberPendingPaidSignup(user: AuthUser | null | undefined, startedAt: number) {
  try {
    if (!eligibleDirectUrl() || !navigator.locks?.request || !user || typeof user.id !== 'string'
      || !UUID.test(user.id) || !Array.isArray(user.identities)
      || !user.identities.some(identity => identity.provider === 'email') || user.email_confirmed_at
      || !isFreshTimestamp(String(startedAt), ADS_CLICK_MAX_AGE)) return
    const id = user.id
    const createdAt = dateValue(user.created_at)
    if (!Number.isFinite(createdAt) || createdAt < startedAt || createdAt > Date.now()) return
    await navigator.locks.request(KEY, { ifAvailable: true }, async lock => {
      if (!lock) return
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
      const proof = await digest(salt, id, createdAt)
      if (!eligibleDirectUrl() || !isFreshTimestamp(String(startedAt), ADS_CLICK_MAX_AGE)) return
      localStorage.setItem(KEY, JSON.stringify({ salt, digest: proof, startedAt }))
    })
  } catch { /* tracking must not interfere with account creation */ }
}

export async function consumeConfirmedPaidSignup(user: AuthUser | null | undefined): Promise<boolean> {
  try {
    if (!eligibleDirectUrl() || !navigator.locks?.request) return false
    return await navigator.locks.request(KEY, { ifAvailable: true }, async lock => {
      if (!lock) return false
      const raw = localStorage.getItem(KEY)
      const pending = parse(raw)
      const createdAt = dateValue(user?.created_at)
      const confirmedAt = dateValue(user?.email_confirmed_at)
      if (!pending || typeof user?.id !== 'string' || !UUID.test(user.id)
        || !Number.isFinite(createdAt) || !Number.isFinite(confirmedAt)
        || createdAt < pending.startedAt || confirmedAt < createdAt || confirmedAt > Date.now()) {
        clearPendingPaidSignup()
        return false
      }
      const proof = await digest(pending.salt, user.id, createdAt)
      // Fail closed on revocation, navigation or a different receipt while
      // hashing; only one tab may claim the same unaltered receipt.
      if (localStorage.getItem(KEY) !== raw || !eligibleDirectUrl() || !parse(raw)) return false
      clearPendingPaidSignup()
      return proof === pending.digest
    })
  } catch { return false }
}
