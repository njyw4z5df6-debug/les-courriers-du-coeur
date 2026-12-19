import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const origin = 'https://www.lescourriersducoeur.fr'
const marker = 'cdc_paid_arrival_v1'
function storage() {
  const map = new Map()
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key,String(value)), removeItem:key=>map.delete(key), entries:()=>[...map.entries()] }
}
let serial = 0
async function setup() {
  const source = readFileSync(new URL('../src/lib/paidSignupAnalytics.ts', import.meta.url), 'utf8')
    .replace("import { SITE_HOST } from '../config/site'", "const SITE_HOST = 'www.lescourriersducoeur.fr'")
    .replace("import { readAudiencePreference } from './audienceMeasurement'", "const readAudiencePreference = () => localStorage.getItem('consent')")
    .replace("import { getUserSession } from './userAuth'", "const getUserSession = () => localStorage.getItem('signed-in') ? { pseudo:'FAKE_PRIVATE', email:'test@example.invalid' } : null")
    .replace("from './googleAdsPolicy'", "from '"+new URL('../src/lib/googleAdsPolicy.ts',import.meta.url).href+"'")
  const code = stripTypeScriptTypes(source)
  globalThis.localStorage = storage()
  globalThis.sessionStorage = storage()
  const navigate = path => { globalThis.location = new URL(origin + path) }
  navigate('/?gclid=click-FICTIF-123')
  const mod = await import('data:text/javascript;base64,'+Buffer.from(code+'\n// '+serial++).toString('base64'))
  return {mod, navigate, consent:()=>localStorage.setItem('consent','accepted'), login:()=>localStorage.setItem('signed-in','yes')}
}
test('arrival stores only a timestamp after explicit consent; confirmed signup consumed once', async()=>{
  const b=await setup()
  b.mod.updatePaidArrival()
  assert.equal(sessionStorage.getItem(marker),null)
  b.consent()
  b.mod.updatePaidArrival()
  assert.match(sessionStorage.getItem(marker),/^\d+$/)
  assert.doesNotMatch(JSON.stringify(sessionStorage.entries()), /click-FICTIF|gclid|PRIVATE|example\.invalid/)
  b.navigate('/compte'); b.mod.updatePaidArrival()
  assert.ok(sessionStorage.getItem(marker))
  b.login()
  assert.equal(b.mod.consumePaidSignup(true),true)
  assert.equal(b.mod.consumePaidSignup(true),false)
})
test('no acquisition after consent refusal, prior member, sensitive return, wrong host or expired marker', async()=>{
  const b=await setup(); b.consent()
  b.mod.updatePaidArrival()
  b.navigate('/compte?retour=courrier#courrier-42'); b.mod.updatePaidArrival()
  assert.equal(sessionStorage.getItem(marker),null)
  b.navigate('/?gclid=click-FICTIF-123&email=private');b.mod.updatePaidArrival()
  assert.equal(sessionStorage.getItem(marker),null)
  b.navigate('/?gclid=click-FICTIF-123');b.mod.updatePaidArrival()
  b.navigate('/compte');b.login()
  assert.equal(b.mod.consumePaidSignup(false),false)
  sessionStorage.setItem(marker,String(Date.now()-31*60000))
  assert.equal(b.mod.consumePaidSignup(true),false)
  sessionStorage.setItem(marker,String(Date.now()))
  localStorage.setItem('consent','refused')
  assert.equal(b.mod.consumePaidSignup(true),false)
  b.consent(); b.navigate('/?gclid=click-FICTIF-123');b.mod.updatePaidArrival()
  assert.equal(sessionStorage.getItem(marker),null)
})
test('mocked Vercel SDK receives only fixed event and source; URL stripped; no event without audience consent',async()=>{
  const b=await setup()
  const source=readFileSync(new URL('../src/lib/consentedAnalytics.ts',import.meta.url),'utf8')
    .replace("import { track as vercelTrack, type BeforeSendEvent } from '@vercel/analytics'", "const vercelTrack = (name, data) => window.va('event', { name, data }); type BeforeSendEvent = { type: string; url: string }")
    .replace("import { audiencePage, readAudiencePreference } from './audienceMeasurement'", "const audiencePage = () => null; const readAudiencePreference = () => localStorage.getItem('consent')")
    .replace("import { SITE_HOST, SITE_URL } from '../config/site'", "const SITE_HOST = 'www.lescourriersducoeur.fr'; const SITE_URL = 'https://www.lescourriersducoeur.fr'")
  const code=stripTypeScriptTypes(source)
  const analytics=await import('data:text/javascript;base64,'+Buffer.from(code+'\n// '+serial++).toString('base64'))
  const events=[]
  globalThis.window={va:(type,payload)=>events.push({type,payload}),vam:'production'}
  b.consent();b.mod.updatePaidArrival();b.navigate('/compte');b.login()
  const paid=b.mod.consumePaidSignup(true)
  analytics.track('compte_inscription_reussie',{origine:paid?'google_ads':'direct',email:'fake@example.invalid',pseudo:'FAKE_PRIVATE',gclid:'click-FICTIF-123'})
  assert.equal(events.length,1)
  assert.deepEqual(events[0].payload.data,{origine:'google_ads'})
  assert.equal(events[0].payload.name,'compte_inscription_reussie')
  assert.equal(analytics.filterAnalytics({type:'event',url:origin+'/compte?email=fake@example.invalid#courrier-123'}).url,origin+'/compte')
  assert.equal(analytics.filterAnalytics({type:'pageview',url:origin+'/compte'}),null)
  localStorage.setItem('consent','refused')
  analytics.track('compte_inscription_reussie',{origine:'google_ads'})
  assert.equal(events.length,1)
  assert.equal(analytics.filterAnalytics({type:'event',url:origin+'/compte'}),null)
})
