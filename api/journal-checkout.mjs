// Preview only. Never charge real cards: reject live keys and sessions.
const product = 'ruminations-v1'
const amount = 990
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='POST') return res.status(405).json({error:'method'})
  const key=process.env.JOURNAL_STRIPE_TEST_KEY
  const origin=process.env.JOURNAL_TEST_ORIGIN
  const supabase=process.env.VITE_SUPABASE_URL
  const anon=process.env.VITE_SUPABASE_ANON_KEY
  if(!key?.startsWith('sk_test_')||!origin?.startsWith('https://')||!supabase||!anon||process.env.VERCEL_ENV==='production') return res.status(503).json({error:'disabled'})
  if(req.headers.origin!==origin||!req.headers.authorization?.startsWith('Bearer ')) return res.status(403).json({error:'auth'})
  try {
    const auth=await fetch(supabase+'/auth/v1/user',{headers:{apikey:anon,Authorization:req.headers.authorization}})
    if(!auth.ok) return res.status(401).json({error:'auth'})
    const user=await auth.json()
    if(typeof user.id!=='string') return res.status(401).json({error:'auth'})
    const {action,sessionId}=typeof req.body==='string'?JSON.parse(req.body):req.body||{}
    const headers={Authorization:'Bearer '+key}
    if(action==='start'){
      const body=new URLSearchParams({
        mode:'payment',client_reference_id:user.id,
        'metadata[product]':product,
        'line_items[0][price_data][currency]':'eur',
        'line_items[0][price_data][unit_amount]':String(amount),
        'line_items[0][price_data][product_data][name]':'Apaiser mes ruminations — TEST',
        'line_items[0][quantity]':'1',
        success_url:origin+'/carnet?checkout={CHECKOUT_SESSION_ID}',
        cancel_url:origin+'/carnet',
        'payment_method_types[0]':'card'
      })
      const result=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers,body})
      const checkout=await result.json()
      if(!result.ok||checkout.livemode!==false||typeof checkout.url!=='string') return res.status(502).json({error:'checkout'})
      return res.status(200).json({url:checkout.url})
    }
    if(action==='verify' && typeof sessionId==='string' && /^cs_test_[A-Za-z0-9_]+$/.test(sessionId)){
      const result=await fetch('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(sessionId),{headers})
      const checkout=await result.json()
      const paid=result.ok&&checkout.livemode===false&&checkout.mode==='payment'&&checkout.status==='complete'&&checkout.payment_status==='paid'&&checkout.client_reference_id===user.id&&checkout.metadata?.product===product&&checkout.amount_total===amount&&checkout.currency==='eur'
      return res.status(paid?200:403).json({paid})
    }
    return res.status(400).json({error:'invalid'})
  } catch {return res.status(502).json({error:'unavailable'})}
}
