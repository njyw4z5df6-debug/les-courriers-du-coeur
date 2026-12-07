import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {encryptJournal,decryptJournal} from '../src/lib/journalCrypto.ts'
import {journalProgram} from '../src/data/journalProgram.ts'
import handler from '../api/create-checkout.ts'
const pass='une phrase secrète de test unique'
test('21 jours distincts',()=>{assert.equal(journalProgram.length,21);assert.equal(new Set(journalProgram.map(x=>x[0])).size,21)})
test('chiffrement, mauvais secret, autre compte, altération, IV unique',async()=>{
 const note={0:'Texte fictif personnel'}
 const encrypted=await encryptJournal(note,pass,'user-a')
 assert(!JSON.stringify(encrypted).includes(note[0]))
 assert.deepEqual(await decryptJournal(encrypted,pass,'user-a'),note)
 await assert.rejects(decryptJournal(encrypted,'mauvaise phrase secrète','user-a'))
 await assert.rejects(decryptJournal(encrypted,pass,'user-b'))
 const tampered=structuredClone(encrypted);tampered.ciphertext[0]^=1
 await assert.rejects(decryptJournal(tampered,pass,'user-a'))
 assert.notDeepEqual((await encryptJournal(note,pass,'user-a')).iv,encrypted.iv)
 await assert.rejects(encryptJournal(note,'court','user-a'))
})
test('paiement: aucun mode réel, contrôle du prix et du compte, refus des impayés',async()=>{
 const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'))
 const rewrite=config.rewrites.find(({source})=>source==='/api/journal-checkout')
 const destination=new URL(rewrite.destination,'https://preview.example')
 assert.equal(destination.pathname,'/api/create-checkout')
 const query=Object.fromEntries(destination.searchParams)
 Object.assign(process.env,{JOURNAL_STRIPE_TEST_KEY:'sk_test_fake',JOURNAL_TEST_ORIGIN:'https://preview.example',VITE_SUPABASE_URL:'https://db.example',VITE_SUPABASE_ANON_KEY:'fake',VERCEL_ENV:'preview'})
 const original=globalThis.fetch
 let session={livemode:false,mode:'payment',status:'complete',payment_status:'paid',client_reference_id:'user-a',metadata:{product:'ruminations-v1'},amount_total:489,currency:'eur'}
 let created=false
 globalThis.fetch=async (url,init)=>{
  if(url.includes('/auth/v1/user'))return Response.json({id:'user-a'})
  if(init?.method==='POST'){assert.equal(init.body.get('line_items[0][price_data][unit_amount]'),'489');assert.equal(init.body.get('client_reference_id'),'user-a');created=true;return Response.json({livemode:false,url:'https://checkout.stripe.com/test'})}
  return Response.json(session)
 }
 async function run(body,origin='https://preview.example'){let code;const res={setHeader(){},status(c){code=c;return this},json(){return code}};return handler({method:'POST',headers:{origin,authorization:'Bearer fake'},body,query},res)}
 try{
 assert.equal(await run({action:'start',amount:1}),200);assert(created)
 const verify={action:'verify',sessionId:'cs_test_fake'}
 assert.equal(await run(verify),200)
 for(const [field,bad] of [['client_reference_id','user-b'],['payment_status','unpaid'],['amount_total',1],['currency','usd'],['livemode',true],['status','open']]){const old=session[field];session[field]=bad;assert.equal(await run(verify),403);session[field]=old}
 assert.equal(await run(verify,'https://evil.example'),403)
 process.env.VERCEL_ENV='production';assert.equal(await run(verify),503)
 process.env.VERCEL_ENV='preview';process.env.JOURNAL_STRIPE_TEST_KEY='sk_live_fake';assert.equal(await run(verify),503)
 }finally{globalThis.fetch=original}
})

test('la route des abonnements conserve ses deux tarifs et son retour historique', async (context) => {
 const originalFetch = globalThis.fetch
 const config = {
  STRIPE_SECRET_KEY: 'sk_test_subscription',
  STRIPE_PRICE_MONTHLY: 'price_monthly',
  STRIPE_PRICE_YEARLY: 'price_yearly',
  VITE_SUPABASE_URL: 'https://db.example',
  VITE_SUPABASE_ANON_KEY: 'fake',
 }
 const originalConfig = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]))
 Object.assign(process.env, config)
 context.after(() => {
  globalThis.fetch = originalFetch
  for (const [key, value] of Object.entries(originalConfig)) {
   if (value === undefined) delete process.env[key]
   else process.env[key] = value
  }
 })

 for (const [plan, price] of [['monthly', config.STRIPE_PRICE_MONTHLY], ['yearly', config.STRIPE_PRICE_YEARLY]]) {
  globalThis.fetch = async (url, init) => {
   if (url === config.VITE_SUPABASE_URL + '/auth/v1/user') return Response.json({id: 'user-a'})
   assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions')
   assert.equal(init.body.get('mode'), 'subscription')
   assert.equal(init.body.get('line_items[0][price]'), price)
   assert.equal(init.body.get('success_url'), 'https://www.lescourriersducoeur.fr/?paiement=succes#abonnement')
   return Response.json({url: 'https://checkout.stripe.com/test'})
  }
  let code
  const res = {status(value) { code = value; return this }, json(body) { return body }}
  const response = await handler({method: 'POST', headers: {authorization: 'Bearer fake'}, body: {plan}}, res)
  assert.equal(code, 200)
  assert.equal(response.url, 'https://checkout.stripe.com/test')
 }
})
