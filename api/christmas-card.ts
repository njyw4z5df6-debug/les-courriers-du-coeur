type Req = { method?: string; headers: Record<string, string | undefined>; body?: { slot?: number } }
type Res = { setHeader: (name:string, value:string)=>void; status: (code:number)=>{json:(body:unknown)=>void} }
export default async function handler(req:Req,res:Res) {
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
