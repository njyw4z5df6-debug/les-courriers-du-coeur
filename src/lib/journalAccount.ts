import { getFreshUserSession } from './userAuth'
export async function journalAccount() {
  const session = await getFreshUserSession()
  if (!session) return null
  const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/auth/v1/user', {headers:{apikey:import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization:'Bearer '+session.accessToken}, cache:'no-store'})
  if (!response.ok) return null
  const data = await response.json()
  if (typeof data.id !== 'string') return null
  return {id:data.id, pseudo:session.pseudo}
}
export async function journalPayment(action:'start'|'verify', sessionId?:string) {
  const session = await getFreshUserSession()
  if (!session) throw new Error('Reconnectez-vous.')
  const response = await fetch('/api/journal-checkout', {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.accessToken},body:JSON.stringify({action,sessionId}),cache:'no-store'})
  if (!response.ok) throw new Error('Paiement test indisponible ou non confirmé.')
  return response.json()
}
