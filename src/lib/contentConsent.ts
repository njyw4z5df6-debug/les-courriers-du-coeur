import { getFreshUserSession } from './userAuth'

export type ContentConsentScope = 'reply' | 'plume' | 'cafe' | 'chat' | 'voice'
export const CONTENT_CONSENT_VERSION = '2026-12-21-v1'
export async function recordContentConsent(scope: ContentConsentScope, accessToken?: string) {
  const token = accessToken ?? (await getFreshUserSession())?.accessToken
  if (!token) throw new Error('Reconnectez-vous avant d’envoyer votre message.')
  const r = await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/rpc/cdc_record_content_consent', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000),
    headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_scope: scope, p_version: CONTENT_CONSENT_VERSION })
  })
  if (!r.ok) throw new Error('Le consentement n’a pas pu être enregistré. Votre message est conservé. Réessayez.')
}
