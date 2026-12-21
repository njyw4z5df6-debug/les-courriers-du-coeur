import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const origin='https://www.lescourriersducoeur.fr'
let serial=0
async function setup() {
  const source=readFileSync(new URL('../src/lib/googleAdsRelay.ts',import.meta.url),'utf8')
    .replace("import { getUserSession } from './userAuth'",'const getUserSession=()=>null')
    .replace("import { SITE_HOST } from '../config/site'","const SITE_HOST='www.lescourriersducoeur.fr'")
    .replace("from './googleAdsPolicy'","from '"+new URL('../src/lib/googleAdsPolicy.ts',import.meta.url).href+"'")
    .replace("import.meta.env.VITE_ADS_RELAY_ENABLED === 'true'",'true')
  const map=new Map()
  globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}
  globalThis.location=new URL(origin+'/?gclid=fictional-click-123')
  const mod=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)+'\n// '+serial++).toString('base64'))
  const navigate=path=>{globalThis.location=new URL(origin+path);mod.syncAdsArrival()}
  return {mod,navigate,map}
}
test('same confirmed account is recognized when the date serialization changes',async()=>{
  const {mod,navigate}=await setup()
  mod.saveAdsPreference('accepted')
  navigate('/compte')
  const startedAt=Date.now()
  const date=new Date(startedAt).toISOString()
  const user={id:'11111111-2222-4333-8444-555555555555',created_at:date,identities:[{provider:'email'}]}
  await mod.rememberAdsSignup(user,startedAt)
  navigate('/#type=signup')
  navigate('/compte')
  const confirmed={...user,created_at:date.replace('Z','+00:00'),email_confirmed_at:new Date().toISOString()}
  assert.equal(await mod.consumeAdsSignup(confirmed),startedAt)
  assert.equal(await mod.consumeAdsSignup(confirmed),null)
})
test('refusal and navigation to a private route erase pending measurement',async()=>{
  const {mod,navigate,map}=await setup()
  mod.saveAdsPreference('refused')
  assert.equal(map.has('cdc_ads_click_v1'),false)
  mod.saveAdsPreference('accepted')
  assert.equal(map.has('cdc_ads_click_v1'),true)
  navigate('/compte?retour=courrier#courrier-42')
  assert.equal(map.has('cdc_ads_click_v1'),false)
})
test('the client allows the server three sequential three-second calls without premature timeout',async()=>{
  const {mod,navigate}=await setup()
  mod.saveAdsPreference('accepted')
  navigate('/compte')
  const original=AbortSignal.timeout
  const oldFetch=globalThis.fetch
  let duration
  try {
    AbortSignal.timeout=ms=>{duration=ms;return new AbortController().signal}
    globalThis.fetch=async()=>Response.json({}, {status:503})
    assert.equal(await mod.relayConfirmedSignup('test-token',Date.now()),false)
    assert.ok(duration>=9500)
  } finally { AbortSignal.timeout=original;globalThis.fetch=oldFetch }
})


test('direct neutral signup link retains consented arrival without allowing sensitive return destinations',async()=> {
  const {mod,navigate,map}=await setup()
  mod.saveAdsPreference('accepted')
  navigate('/compte?mode=inscription')
  assert.equal(map.has('cdc_ads_click_v1'),true)
  const startedAt=Date.now()
  const user={id:'11111111-2222-4333-8444-555555555555',created_at:new Date(startedAt).toISOString(),identities:[{provider:'email'}]}
  await mod.rememberAdsSignup(user,startedAt)
  navigate('/#type=signup')
  navigate('/compte')
  assert.equal(await mod.consumeAdsSignup({...user,email_confirmed_at:new Date().toISOString()}),startedAt)
  navigate('/compte?mode=inscription&retour=courrier')
  assert.equal(map.has('cdc_ads_click_v1'),false)
})
test('direct signup link still refuses attribution without opt-in',async()=> {
  const {mod,navigate,map}=await setup()
  mod.saveAdsPreference('refused')
  navigate('/compte?mode=inscription')
  assert.equal(map.has('cdc_ads_click_v1'),false)
})

test('temporary 503 is retried once and a valid receipt navigates exactly once without member data', async()=>{
  const {mod,navigate,map}=await setup()
  mod.saveAdsPreference('accepted')
  navigate('/compte?mode=inscription')
  const originalFetch=globalThis.fetch, originalDocument=globalThis.document
  let calls=0, navigations=[]
  globalThis.fetch=async (url,options)=>{
    assert.equal(url,'/api/ads-signup-receipt')
    assert.equal(JSON.parse(options.body).consent,true)
    return ++calls===1?Response.json({}, {status:503}):Response.json({receipt:'a'.repeat(64)})
  }
  globalThis.document={
    createElement:()=>({click(){navigations.push(this.href)},remove(){}}),
    body:{append(){}}
  }
  try{
    assert.equal(await mod.relayConfirmedSignup('test-token',Date.now()),true)
    assert.equal(calls,2)
    assert.equal(navigations.length,1)
    const url=new URL(navigations[0])
    assert.equal(url.origin,'https://lcdc-mesure-inscriptions.vercel.app')
    assert.equal(url.pathname,'/confirmation')
    assert.deepEqual([...new URLSearchParams(url.hash.slice(1)).keys()],['receipt','gclid'])
    assert.equal(map.has('cdc_ads_click_v1'),false)
  }finally{globalThis.fetch=originalFetch;globalThis.document=originalDocument}
})
test('conflict or revoked consent prevents any retry',async()=>{
  for(const revoke of [false,true]){
    const {mod,navigate}=await setup()
    mod.saveAdsPreference('accepted')
    navigate('/compte')
    const originalFetch=globalThis.fetch
    let calls=0
    globalThis.fetch=async()=>{
      calls++
      if(revoke)mod.saveAdsPreference('refused')
      return Response.json({}, {status:revoke?503:409})
    }
    try{
      assert.equal(await mod.relayConfirmedSignup('test-token',Date.now()),false)
      assert.equal(calls,1)
    }finally{globalThis.fetch=originalFetch}
  }
})
