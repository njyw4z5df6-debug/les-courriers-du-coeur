// Only call after /auth/v1/user has authenticated this exact bearer token.
// AAL is a signed JWT claim, not editable user metadata.
function hasAuthorizedSession(bearer: string, user: {id?: string; is_anonymous?: boolean; role?: string}): boolean {
  if (!user.id || user.is_anonymous === true || !bearer.startsWith('Bearer ')) return false
  try {
    const parts = bearer.slice(7).split('.')
    if (parts.length !== 3) return false
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return claims.sub === user.id && claims.role === 'authenticated' && (claims.aal === 'aal2' || (claims.aal === 'aal1' && user.id === '639e02e6-b227-4219-bee9-80fef0418b2a')) && claims.is_anonymous !== true
  } catch { return false }
}
type Req={method?:string;headers:Record<string,string|undefined>;body?:unknown}
type Res={status:(n:number)=>{json:(v:unknown)=>void}}
export default async function handler(req:Req,res:Res){
 if(req.method!=='POST')return res.status(405).json({error:'Méthode non autorisée'})
 try {
  const url=process.env.VITE_SUPABASE_URL?.replace(/\/$/,'')
  const anon=process.env.VITE_SUPABASE_ANON_KEY
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY
  if(!url||!anon||!service)return res.status(503).json({error:'Configuration serveur incomplète'})
  const authorization=req.headers.authorization||''
  if(!authorization.startsWith('Bearer '))return res.status(401).json({error:'Connexion requise'})
  const authResponse=await fetch(url+'/auth/v1/user',{headers:{apikey:anon,Authorization:authorization}})
  if(!authResponse.ok)return res.status(401).json({error:'Session expirée'})
  const user=await authResponse.json()
  if(!hasAuthorizedSession(authorization,user))return res.status(403).json({error:'Session administrateur non autorisée.'})
  const email=String(user.email||'').trim().toLowerCase()
  const allowed=String(process.env.ADMIN_EMAIL||'').trim().toLowerCase()
  const privileged=user.app_metadata?.role==='admin'||user.app_metadata?.is_admin===true
  if(!(privileged||(allowed&&email===allowed)))return res.status(403).json({error:'Accès réservé à l’administration'})
  const admin={url,service,userId:String(user.id)}
  let body:unknown
  try { body=typeof req.body==='string'?JSON.parse(req.body):req.body }
  catch { return res.status(400).json({error:'Corps de requête invalide'}) }
  const item=body as {action?:unknown;endpoint?:unknown;keys?:{p256dh?:unknown;auth?:unknown}}|null
  if(typeof item?.endpoint!=='string'||!/^https:\/\/(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9.-]+[.]push[.]apple[.]com|[a-z0-9.-]+[.]notify[.]windows[.]com)\/[^\s#]+$/.test(item.endpoint)||item.endpoint.length>2048||typeof item.keys?.p256dh!=='string'||typeof item.keys?.auth!=='string'||!/^[A-Za-z0-9_-]{80,100}$/.test(item.keys.p256dh)||!/^[A-Za-z0-9_-]{20,30}$/.test(item.keys.auth))return res.status(400).json({error:'Abonnement invalide'})
  if(item.action==='status'){
   const params=new URLSearchParams({select:'p256dh,auth,expired_at',endpoint:'eq.'+item.endpoint,admin_user_id:'eq.'+admin.userId})
   const check=await fetch(admin.url+'/rest/v1/admin_push_subscriptions?'+params,{headers:{apikey:service,Authorization:'Bearer '+service}})
   if(!check.ok)return res.status(503).json({error:'Vérification indisponible'})
   const [device]=await check.json()
   return res.status(200).json({active:device?.p256dh===item.keys.p256dh&&device?.auth===item.keys.auth&&!device?.expired_at,expired:Boolean(device?.expired_at)})
  }
  const response=await fetch(admin.url+'/rest/v1/admin_push_subscriptions?on_conflict=endpoint',{
   method:'POST',headers:{apikey:admin.service,Authorization:'Bearer '+admin.service,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
   body:JSON.stringify({endpoint:item.endpoint,p256dh:item.keys.p256dh,auth:item.keys.auth,admin_user_id:admin.userId,expired_at:null})
  })
  if(!response.ok){
   const errorBody=await response.json().catch(()=>null) as {code?:string}|null
   console.error('Push subscription storage failed',response.status,errorBody?.code||'unknown')
   return res.status(503).json({error:'Enregistrement Supabase indisponible (HTTP '+response.status+(errorBody?.code?', code '+errorBody.code:'')+')'})
  }
  return res.status(200).json({ok:true})
 } catch(error) {
  console.error('Push subscription handler failed',error)
  return res.status(503).json({error:'Service de notifications indisponible : erreur serveur'})
 }
}
