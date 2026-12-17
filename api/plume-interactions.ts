import { membershipAccess } from '../src/lib/membershipPolicy'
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
  if (req.query?.feature === 'christmas-card') return christmasCard(req, res)
  res.setHeader('Cache-Control', 'private, no-store')
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Méthode non autorisée.' })
  const { url, key, anon } = config()
  const membershipTest = process.env.VERCEL_ENV === 'preview' && process.env.SUBSCRIPTIONS_TEST_ENABLED === 'true'
  if (membershipTest && (url !== process.env.TEST_SUPABASE_URL || url !== 'https://tdobpcfmgcfrjvenjrbp.supabase.co' ||
    !Number.isFinite(Date.parse(process.env.TEST_MEMBERSHIP_CUTOVER_AT || '')))) return res.status(503).json({error: 'Environnement de test isolé requis.'})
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
    const meta = user?.app_metadata || {}
    const canExchange = !membershipTest || (!!user?.id && membershipAccess({
      createdAt: user.created_at, cutoverAt: process.env.TEST_MEMBERSHIP_CUTOVER_AT,
      stripeState: meta.subscription_status,
      trialEndsAt: meta.subscription_trial_ends_at,
      trialPaymentMethodConfirmed: meta.subscription_trial_payment_method_confirmed,
      paidUntil: meta.subscription_expires_at,
      paidInvoiceConfirmed: meta.subscription_paid_invoice_confirmed,
    }) !== 'excerpt')
    if (req.method === 'POST') {
      if (!user?.id) return res.status(401).json({ error: 'Connectez-vous pour réagir.' })
      if (!canExchange) return res.status(403).json({ error: 'Un abonnement ou un essai actif est nécessaire pour participer.' })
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
    if (!canExchange) return res.status(200).json({hearts: 0, liked: false, comments: []})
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
