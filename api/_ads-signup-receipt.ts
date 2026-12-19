import { createHash, createHmac, randomBytes } from 'node:crypto'

const MAIN = 'https://www.lescourriersducoeur.fr'
const RELAY = 'https://lcdc-mesure-inscriptions.vercel.app'
const MAX_AGE = 30 * 60 * 1000
const hash = (value:string) => createHash('sha256').update(value).digest('hex')
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

type Req = { method?: string; headers: Record<string, string | undefined>; body?: { action?: string; consent?: boolean; startedAt?: number; receipt?: string } }
type Res = { setHeader: (name:string, value:string)=>void; status: (code:number)=>{json:(body:unknown)=>void} }
export async function adsSignupReceipt(req:Req,res:Res) {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Vary','Origin')
  const origin = req.headers.origin
  if (origin === RELAY) {
    res.setHeader('Access-Control-Allow-Origin', RELAY)
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers','Content-Type')
  }
  if (req.method === 'OPTIONS' && origin === RELAY) return res.status(200).json({})
  if (req.method !== 'POST' || !origin || ![MAIN,RELAY].includes(origin)) return res.status(403).json({})
  const url = process.env.VITE_SUPABASE_URL?.replace(/\/$/,'')
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  const secret = process.env.ADS_RECEIPT_SECRET
  if (process.env.ADS_RELAY_ENABLED !== 'true' || !url || !service || !anon || !secret || secret.length < 64) return res.status(503).json({})
  const headers = {apikey:service, Authorization:'Bearer '+service,'Content-Type':'application/json'}
  const table = url+'/rest/v1/ads_signup_receipts'
  try {
    if (origin === MAIN && req.body?.action === 'issue') {
      const auth = req.headers.authorization
      if (typeof auth !== 'string' || !auth.startsWith('Bearer ') || req.body?.consent !== true) return res.status(403).json({})
      if (typeof req.body?.startedAt !== 'number' || !Number.isSafeInteger(req.body.startedAt)) return res.status(400).json({})
      const now = Date.now()
      const start = req.body.startedAt
      if (start>now || now-start>MAX_AGE) return res.status(400).json({})
      const u = await fetch(url+'/auth/v1/user',{headers:{apikey:anon,Authorization:auth},signal:AbortSignal.timeout(3000)})
      if (!u.ok) return res.status(403).json({})
      const user = await u.json()
      const created = Date.parse(user.created_at || '')
      const confirmed = Date.parse(user.email_confirmed_at || '')
      if (!uuid.test(user.id || '') || user.is_anonymous || !Number.isFinite(created) || !Number.isFinite(confirmed) ||
          created < start-1000 || created>confirmed || confirmed>now || now-created>MAX_AGE) return res.status(403).json({})
      const fingerprint = createHmac('sha256',secret).update('ads-signup-dedup/v1:'+user.id).digest('hex')
      const receipt = randomBytes(32).toString('hex')
      // Remove only receipts old enough that their accounts cannot be eligible anymore.
      await fetch(table+'?created_at=lt.'+encodeURIComponent(new Date(now-86400000).toISOString()),{method:'DELETE',headers,signal:AbortSignal.timeout(3000)}).catch(()=>null)
      const row = await fetch(table,{method:'POST',headers:{...headers,Prefer:'return=minimal'},
        body:JSON.stringify({member_fingerprint:fingerprint,receipt_hash:hash(receipt)}),signal:AbortSignal.timeout(3000)})
      if (!row.ok) return res.status(409).json({})
      return res.status(200).json({receipt})
    }
    if (origin === RELAY && req.body?.action === 'claim') {
      const receipt = req.body.receipt
      if (typeof receipt !== 'string' || !/^[a-f0-9]{64}$/.test(receipt)) return res.status(400).json({})
      const now = new Date().toISOString()
      const filter = '?receipt_hash=eq.'+hash(receipt)+'&claimed_at=is.null&expires_at=gt.'+encodeURIComponent(now)+'&select=event_id'
      const row = await fetch(table+filter,{method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify({claimed_at:now}),signal:AbortSignal.timeout(3000)})
      if (!row.ok) return res.status(403).json({})
      const records = await row.json()
      if (records.length !== 1 || !uuid.test(records[0].event_id || '')) return res.status(403).json({})
      return res.status(200).json({eventId:records[0].event_id})
    }
    return res.status(403).json({})
  } catch { return res.status(503).json({}) }
}
