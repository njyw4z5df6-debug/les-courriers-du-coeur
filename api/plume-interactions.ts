import { createHash, createHmac, randomBytes } from 'node:crypto'

const MAIN = 'https://www.lescourriersducoeur.fr'
const RELAY = 'https://lcdc-mesure-inscriptions.vercel.app'
const MAX_AGE = 30 * 60 * 1000
const hash = (value:string) => createHash('sha256').update(value).digest('hex')
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

type AdsReq = { method?: string; headers: Record<string, string | undefined>; body?: { action?: string; consent?: boolean; startedAt?: number; receipt?: string } }
type AdsRes = { setHeader: (name:string, value:string)=>void; status: (code:number)=>{json:(body:unknown)=>void} }
export async function adsSignupReceipt(req:AdsReq,res:AdsRes) {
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
  const report = (stage:string, code:number) => {
    // Fixed operational codes only; never log request or user information.
    console.info('[ads-signup-receipt] '+stage)
    return res.status(code).json({})
  }
  const url = process.env.VITE_SUPABASE_URL?.replace(/\/$/,'')
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  const secret = process.env.ADS_RECEIPT_SECRET
  if (process.env.ADS_RELAY_ENABLED !== 'true' || !url || !service || !anon || !secret || secret.length < 64) return report('unavailable',503)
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
      if (!u.ok) return report('issue:auth',u.status===401||u.status===403?403:503)
      const user = await u.json()
      const created = Date.parse(user.created_at || '')
      const confirmed = Date.parse(user.email_confirmed_at || '')
      if (!uuid.test(user.id || '') || user.is_anonymous || !Number.isFinite(created) || !Number.isFinite(confirmed) ||
          created < start-1000 || created>confirmed || confirmed>now || now-created>MAX_AGE) return report('issue:ineligible',403)
      // The server-side age declaration must agree with the adult measurement choice; unknown age is ineligible.
      const age = await fetch(url+'/rest/v1/member_age_declarations?select=age_band&limit=1',{headers:{apikey:anon,Authorization:auth},signal:AbortSignal.timeout(3000)})
      if(!age.ok) return report('issue:age-unavailable',503)
      const declaration=await age.json()
      if(!Array.isArray(declaration)||declaration.length!==1||declaration[0].age_band!=='18_plus') return report('issue:age-ineligible',403)
      const fingerprint = createHmac('sha256',secret).update('ads-signup-dedup/v1:'+user.id).digest('hex')
      const receipt = randomBytes(32).toString('hex')
      // Remove only receipts old enough that their accounts cannot be eligible anymore.
      await fetch(table+'?created_at=lt.'+encodeURIComponent(new Date(now-86400000).toISOString()),{method:'DELETE',headers,signal:AbortSignal.timeout(3000)}).catch(()=>null)
      const row = await fetch(table,{method:'POST',headers:{...headers,Prefer:'return=minimal'},
        body:JSON.stringify({member_fingerprint:fingerprint,receipt_hash:hash(receipt)}),signal:AbortSignal.timeout(3000)})
      if (!row.ok) return report(row.status===409?'issue:conflict':'issue:storage-error',row.status===409?409:503)
      console.info('[ads-signup-receipt] issue:issued')
      return res.status(200).json({receipt})
    }
    if (origin === RELAY && req.body?.action === 'claim') {
      const receipt = req.body.receipt
      if (typeof receipt !== 'string' || !/^[a-f0-9]{64}$/.test(receipt)) return res.status(400).json({})
      const now = new Date().toISOString()
      const filter = '?receipt_hash=eq.'+hash(receipt)+'&claimed_at=is.null&expires_at=gt.'+encodeURIComponent(now)+'&select=event_id'
      const row = await fetch(table+filter,{method:'PATCH',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify({claimed_at:now}),signal:AbortSignal.timeout(3000)})
      if (!row.ok) return report('claim:storage-error',503)
      const records = await row.json()
      if (!Array.isArray(records)||records.length !== 1 || !uuid.test(records[0].event_id || '')) return report('claim:not-eligible',403)
      console.info('[ads-signup-receipt] claim:consumed')
      return res.status(200).json({eventId:records[0].event_id})
    }
    return res.status(403).json({})
  } catch { return report('request:failed',503) }
}

type Req = { method?: string; headers: Record<string, string | undefined>; body?: { slot?: number } }
type Res = { setHeader: (name:string, value:string)=>void; status: (code:number)=>{json:(body:unknown)=>void} }
async function christmasCard(req:Req,res:Res) {
 res.setHeader('Cache-Control','private, no-store')
 if(req.method!=='GET'&&req.method!=='POST') return res.status(405).json({error:'Méthode non autorisée'})
 const url=process.env.VITE_SUPABASE_URL?.replace(/\/$/,'')
 const key=process.env.VITE_SUPABASE_ANON_KEY
 const auth=req.headers.authorization
 if(!auth?.startsWith('Bearer '))return res.status(401).json({error:'Connexion requise'})
 if(!url||!key)return res.status(503).json({error:'Service indisponible'})
 const slot=req.method==='POST'?req.body?.slot:null
 if(req.method==='POST'&&(!Number.isInteger(slot)||Number(slot)<0||Number(slot)>2))return res.status(400).json({error:'Carte invalide'})
 try {
  const identity=await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:auth}})
  if(!identity.ok)return res.status(401).json({error:'Session expirée'})
  const result=await fetch(url+'/rest/v1/rpc/christmas_daily_card',{method:'POST',headers:{apikey:key,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({p_slot:slot})})
  if(!result.ok)return res.status(result.status===401||result.status===403?401:503).json({error:'Tirage indisponible'})
  return res.status(200).json(await result.json())
 } catch {return res.status(503).json({error:'Tirage indisponible'})}
}

const config = () => ({
  url: process.env.VITE_SUPABASE_URL?.replace(/\/$/, ''),
  key: process.env.SUPABASE_SERVICE_ROLE_KEY,
  anon: process.env.VITE_SUPABASE_ANON_KEY,
})
const todayParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export default async function handler(req: any, res: any) {
  if (req.query?.feature === 'ads-signup-receipt') return adsSignupReceipt(req, res)
  if (req.query?.feature === 'christmas-card') return christmasCard(req, res)
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Méthode non autorisée.' })
  const { url, key, anon } = config()
  if (!url || !key || !anon) return res.status(503).json({ error: 'Service indisponible.' })
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
  try {
    const id = Number(req.method === 'GET' ? req.query?.plume_id : req.body?.plume_id)
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Plume invalide.' })
    const plume = await fetch(url + '/rest/v1/plumes_du_jour?select=id&publication_date=lte.' + todayParis() + '&id=eq.' + id + '&limit=1', { headers })
    if (!plume.ok || !(await plume.json()).length) return res.status(404).json({ error: 'Plume introuvable.' })
    const authHeader = String(req.headers.authorization || '')
    let user: any = null
    if (authHeader.startsWith('Bearer ')) {
      const auth = await fetch(url + '/auth/v1/user', { headers: { apikey: anon, Authorization: authHeader } })
      if (auth.ok) user = await auth.json()
    }
    if (req.method === 'POST') {
      if (!user?.id) return res.status(401).json({ error: 'Connectez-vous pour réagir.' })
      const action = String(req.body?.action || '')
      if (action === 'heart') {
        const existing = await fetch(url + '/rest/v1/plume_reactions?select=id&plume_id=eq.' + id + '&user_id=eq.' + user.id, { headers })
        if (!existing.ok) { console.error('Heart lookup failed', existing.status, await existing.text()); throw new Error('Impossible de consulter les cœurs enregistrés.') }
        const found = await existing.json()
        const response = found.length
          ? await fetch(url + '/rest/v1/plume_reactions?id=eq.' + found[0].id, { method: 'DELETE', headers })
          : await fetch(url + '/rest/v1/plume_reactions', { method: 'POST', headers, body: JSON.stringify({ plume_id: id, user_id: user.id }) })
        if (!response.ok) { console.error('Heart write failed', response.status, await response.text()); throw new Error('Impossible de sauvegarder le cœur dans la base de données.') }
        return res.status(200).json({ ok: true })
      }
      if (action === 'comment') {
        const message = String(req.body?.message || '').trim()
        const pseudo = String(user.user_metadata?.pseudo || '').trim().slice(0, 40)
        if (!pseudo || !message || message.length > 2000) return res.status(400).json({ error: 'Message invalide.' })
        const response = await fetch(url + '/rest/v1/plume_commentaires', { method: 'POST', headers, body: JSON.stringify({ plume_id: id, user_id: user.id, pseudo, message, statut: 'en_attente' }) })
        if (!response.ok) throw new Error('Comment failed')
        return res.status(200).json({ ok: true, pending: true })
      }
      return res.status(400).json({ error: 'Action invalide.' })
    }
    const [hearts, comments] = await Promise.all([
      fetch(url + '/rest/v1/plume_reactions?select=user_id&plume_id=eq.' + id, { headers }),
      fetch(url + '/rest/v1/plume_commentaires?select=id,pseudo,message,created_at&plume_id=eq.' + id + '&statut=eq.valide&order=created_at.asc&limit=200', { headers }),
    ])
    if (!hearts.ok || !comments.ok) return res.status(503).json({ error: 'Réactions indisponibles pour le moment.' })
    const heartRows = await hearts.json()
    return res.status(200).json({ hearts: heartRows.length, liked: !!user && heartRows.some((r: any) => r.user_id === user.id), comments: await comments.json() })
  } catch (error) {
    console.error('Plume interaction failed', error)
    return res.status(503).json({ error: error instanceof Error ? error.message : 'Réactions indisponibles pour le moment.' })
  }
}

