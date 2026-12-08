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

import { decodeDraft, emptyDraft, readDraft, writeDraft, VaultConflict, draftText } from '../src/lib/journalVault.ts'
test('compatibilité V1 et progression V2 protégées', async () => {
 const original = {0:'Ancienne réponse fictive'}
 const raw = JSON.stringify(await encryptJournal(original, pass, 'vault-a'))
 const draft = await decodeDraft(raw, pass, 'vault-a')
 assert.equal(draft.answers[0], original[0])
 draft.completed = [0, 1]; draft.day = 2; draft.answers['2.free'] = 'Brouillon fictif'
 const encrypted = await encryptJournal(draft, pass, 'vault-a')
 assert.deepEqual(await decodeDraft(JSON.stringify(encrypted), pass, 'vault-a'), draft)
 assert.match(draftText(draft, journalProgram.map(x => x[0])), /Brouillon fictif/)
 assert.throws(() => readDraft({...draft, completed:[21]}))
 assert.throws(() => readDraft({...draft, answers:{'__proto__.free':'invalid'}}))
})

test('écritures locales concurrentes, session invalidée et absence de texte clair', async () => {
 const storage = new Map()
 const facade = {getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}
 let chain = Promise.resolve()
 const locks = {request:(_key, work)=> {const next=chain.then(work); chain=next.catch(()=>{}); return next}}
 const first = {...emptyDraft(), answers:{0:'Texte fictif A'}}
 const second = {...emptyDraft(), answers:{0:'Texte fictif B'}}
 const results = await Promise.allSettled([
  writeDraft('vault-a',null,first,pass,()=>true,facade,locks),
  writeDraft('vault-a',null,second,pass,()=>true,facade,locks)
 ])
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 assert(results.find(r=>r.status==='rejected').reason instanceof VaultConflict)
 const raw=facade.getItem('vault-a')
 assert(!raw.includes('Texte fictif'))
 await assert.rejects(writeDraft('vault-a',raw,second,pass,()=>false,facade,locks))
 assert.equal(facade.getItem('vault-a'),raw)
 await assert.rejects(decodeDraft(raw,pass,'vault-b'))
})

import { journalDays, journalExtra } from '../src/data/journalEditorial.ts'
test('programme source : 21 introductions, exemples, deux questions et expérience', () => {
 assert.equal(journalDays.length,21)
 for(const [i,day] of journalDays.entries()){
  assert.equal(day.day,i+1)
  assert.equal(day.title,journalProgram[i][0])
  for(const field of ['intro','example','q1','q2','action']) assert(day[field].length>5)
 }
 assert.equal(journalExtra.length,8)
 assert.equal(readDraft({...emptyDraft(),answers:{'0.q2':'fictif','extra.week1.0':'fictif'}}).answers['extra.week1.0'],'fictif')
})

import { createVaultKeys, unlockVaultKeys, sealRecord, openRecord } from '../src/lib/journalKeys.ts'
test('coffre V2 : récupération locale, clés non exportables et authentification de chaque version',async()=>{
 const context='compte-fictif-a/ruminations-v1'
 const {header,key,recoveryCode}=await createVaultKeys(pass,context)
 assert.equal(key.extractable,false)
 assert(!JSON.stringify(header).includes(recoveryCode))
 const record=await sealRecord(key,{answer:'fictif'},context,'record-a',1)
 assert(!JSON.stringify(record).includes('fictif'))
 for (const [mode,secret] of [['password',pass],['recovery',recoveryCode]]){
  const recovered=await unlockVaultKeys(header,secret,context,mode)
  assert.deepEqual(await openRecord(recovered,record,context,'record-a',1),{answer:'fictif'})
 }
 await assert.rejects(unlockVaultKeys(header,pass,'compte-fictif-b'))
 await assert.rejects(unlockVaultKeys(header,'secret erroné de test',context))
 await assert.rejects(openRecord(key,record,context,'record-b',1))
 await assert.rejects(openRecord(key,record,context,'record-a',2))
 assert.notEqual((await sealRecord(key,{answer:'fictif'},context,'record-a',1)).iv,record.iv)
})

import { journalRemote, RemoteConflict } from '../src/lib/journalRemote.ts'
test('transport chiffré : filtre CAS, refus de réponse incohérente et conflits',async()=>{
 const id='4f9b1000-3333-4333-8333-333333333333'
 const context='a/ruminations-v1'
 const {key}=await createVaultKeys(pass,context)
 const envelope=await sealRecord(key,{answer:'texte fictif invisible'},context,id,2)
 let conflict=false
 const remote=journalRemote({url:'https://test.example',anonKey:'fake',accessToken:'fake',userId:'a',journalId:'ruminations-v1',request:async(url,init)=>{
  const params=new URL(url).searchParams
  assert.equal(params.get('revision'),'eq.1')
  assert.equal(params.get('user_id'),'eq.a')
  assert.equal(params.get('journal_id'),'eq.ruminations-v1')
  assert.equal(init.method,'PATCH')
  assert(!init.body.includes('texte fictif invisible'))
  const body=JSON.parse(init.body)
  assert.equal(body.revision,2)
  return Response.json(conflict?[]:[{user_id:'a',journal_id:'ruminations-v1',record_id:id,revision:2,envelope:body.envelope}])
 }})
 assert.equal((await remote.put(id,1,envelope)).revision,2)
 conflict=true
 await assert.rejects(remote.put(id,1,envelope),RemoteConflict)
})

import { openOrCreateLocalVault, updateLocalVault, commitLocalVault, parseLocalVault, readLocalVault } from '../src/lib/journalLocalV2.ts'
test('migration V1 vers coffre V2 sans perte, restauration par code et sauvegarde par réponse',async()=>{
 const context='cdc-vault-v1:compte-fictif-a'
 const initial={...emptyDraft(),answers:{0:'ancien brouillon fictif', '0.q2':'seconde réponse fictive'},completed:[0],day:1}
 const legacy=JSON.stringify(await encryptJournal(initial,pass,context))
 const opened=await openOrCreateLocalVault(legacy,pass,context)
 assert.deepEqual(opened.draft,initial)
 const next={...initial,answers:{...initial.answers,0:'modification fictive'}}
 const updated=await updateLocalVault(opened.vault,opened.key,context,initial,next)
 assert.equal(updated.records['0.q2'],opened.vault.records['0.q2'])
 assert.equal(updated.records['$completed'],opened.vault.records['$completed'])
 assert.equal(updated.records['0'].revision,opened.vault.records['0'].revision+1)
 const raw=JSON.stringify(updated)
 assert(!raw.includes('fictive'));assert(!raw.includes('modification'));assert(!raw.includes(opened.recoveryCode))
 const recovered=await openOrCreateLocalVault(raw,opened.recoveryCode,context,'recovery')
 assert.deepEqual(recovered.draft,next)
 assert.deepEqual((await openOrCreateLocalVault(raw,pass,context)).draft,next)
 await assert.rejects(openOrCreateLocalVault(raw,pass,'cdc-vault-v1:compte-fictif-b'))
 await assert.rejects(openOrCreateLocalVault(raw,'secret erroné fictif',context))
 const erased=await updateLocalVault(updated,opened.key,context,next,emptyDraft())
 assert(!Object.hasOwn(erased.records,'0'))
 assert.deepEqual(await readLocalVault(erased,opened.key,context),emptyDraft())
 const tampered=parseLocalVault(raw);tampered.records['0'].revision++
 await assert.rejects(readLocalVault(tampered,opened.key,context))
})
test('coffre V2 : comparaison atomique, sauvegarde intacte sur conflit et invalidation de session',async()=>{
 const context='cdc-vault-v1:compte-fictif-b'
 const opened=await openOrCreateLocalVault(null,pass,context)
 const storage=new Map()
 const facade={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}
 const locks={request:(_key,work)=>Promise.resolve().then(work)}
 const raw=await commitLocalVault(context,null,opened.vault,()=>true,facade,locks)
 await assert.rejects(commitLocalVault(context,null,opened.vault,()=>true,facade,locks),VaultConflict)
 await assert.rejects(commitLocalVault(context,raw,opened.vault,()=>false,facade,locks))
 assert.equal(facade.getItem(context),raw)
})

import { journalRemoteHeader } from '../src/lib/journalRemoteHeader.ts'
test('transport du coffre : uniquement clé enveloppée, conflit de création, isolation',async()=>{
 const {header,recoveryCode}=await createVaultKeys(pass,'a/ruminations-v1')
 let stored=null,wrongOwner=false
 const remote=journalRemoteHeader({url:'https://test.example',anonKey:'fake',accessToken:'fake',userId:'a',journalId:'ruminations-v1',request:async(url,init)=>{
   assert(url.includes('/journal_vault_headers'))
   if(init.method==='POST'){
     if(stored)return new Response(null,{status:409})
     assert(!init.body.includes(pass));assert(!init.body.includes(recoveryCode))
     stored=JSON.parse(init.body)
   }
   return Response.json(stored?[{...stored,user_id:wrongOwner?'b':'a'}]:[])
 }})
 assert.equal(await remote.get(),null)
 await assert.rejects(remote.create({...header,secret:pass}))
 assert.deepEqual(await remote.create(header),header)
 assert.deepEqual(await remote.get(),header)
 await assert.rejects(remote.create(header),RemoteConflict)
 wrongOwner=true
 await assert.rejects(remote.get())
})

import { mergeJournalDraft } from '../src/lib/journalMerge.ts'
test('fusion à trois versions : modifications indépendantes et suppressions propagées',()=>{
 const base={...emptyDraft(),answers:{0:'ancienne réponse fictive',1:'à supprimer'},completed:[0,1]}
 const local={...base,answers:{0:'ancienne réponse fictive',2:'nouvelle réponse locale'},completed:[0,2]}
 const remote={...base,answers:{0:'réponse distante',1:'à supprimer',3:'nouvelle réponse distante'},completed:[0,1,3]}
 const {draft,conflicts}=mergeJournalDraft(base,local,remote)
 assert.deepEqual(conflicts,[])
 assert.deepEqual(draft.answers,{0:'réponse distante',2:'nouvelle réponse locale',3:'nouvelle réponse distante'})
 assert.deepEqual(draft.completed,[0,2,3])
})
test('fusion : conflit de texte et suppression concurrente ne sont pas écrasés',()=>{
 const base={...emptyDraft(),answers:{0:'base fictive',1:'base fictive'}}
 const local={...base,answers:{0:'modification locale'}}
 const remote={...base,answers:{0:'modification distante',1:'modification distante'}}
 const {draft,conflicts}=mergeJournalDraft(base,local,remote)
 assert.equal(draft.answers[0],'modification locale')
 assert.equal(conflicts.length,2)
 assert.deepEqual(conflicts[0],{field:'0',base:'base fictive',local:'modification locale',remote:'modification distante'})
 assert.deepEqual(conflicts[1],{field:'1',base:'base fictive',local:null,remote:'modification distante'})
})
