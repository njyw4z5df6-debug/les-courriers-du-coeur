import { getFreshUserSession } from './userAuth'

export type CafeStatus = { unread: number; last_read: number; suspended: boolean; internal: boolean; push: boolean; pending?: number }
export type CafeMessage = {
  id: number
  author: string | null
  mine: boolean
  pseudo: string
  avatar: string | null
  body: string
  sent_at: string
  reply_to: { pseudo: string; body: string } | null
}
export type CafeHistory = { messages: CafeMessage[]; first_unread: number | null; older: boolean; newer: boolean }
export type CafeBlocked = { author: string; pseudo: string }
export type CafeReport = CafeMessage & { hidden: boolean; suspended: boolean | null; reports: number; reasons: string | null }
export type CafeSubmission = Pick<CafeMessage, 'id' | 'pseudo' | 'body' | 'sent_at'>

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export async function cafeMember<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const session = await getFreshUserSession()
  if (!session) throw new Error('Reconnectez-vous pour accéder au Café.')
  const response = await fetch(url + '/rest/v1/rpc/cafe_member', {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, data }),
    signal: AbortSignal.timeout(10_000),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const permitted = ['22023', '42501'].includes(result?.code) && typeof result?.message === 'string'
    throw new Error(permitted ? result.message : 'Le Café est momentanément indisponible. Réessayez dans un instant.')
  }
  return result as T
}

export async function cafeAdmin<T>(token: string, action: string, data: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch('/api/admin-courriers', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'x-cafe-moderation': '1' },
    body: JSON.stringify({ action, ...data }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error || 'La gestion du Café est indisponible.')
  return result as T
}

export function watchCafe(onChange: () => void) {
  let active = true
  let disconnect = () => {}
  if (!url || !key) return disconnect
  void import('@supabase/realtime-js').then(({ RealtimeClient }) => {
    if (!active) return
    const realtime = new RealtimeClient(url.replace(/^http/, 'ws') + '/realtime/v1', {
      params: { apikey: key },
      accessToken: async () => (await getFreshUserSession())?.accessToken ?? null,
    })
    disconnect = () => { void realtime.removeAllChannels(); realtime.disconnect() }
    realtime.channel('cafe-du-coeur')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cafe_revision' }, onChange)
      .subscribe(status => { if (status === 'SUBSCRIBED') onChange() })
  }).catch(() => { /* The periodic refresh remains active if the socket is unavailable. */ })
  return () => { active = false; disconnect() }
}

export const cafeTime = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short', timeStyle: 'short',
})
