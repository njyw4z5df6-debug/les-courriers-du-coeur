import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { ADS_PREF_KEY, ADS_CLICK_KEY, ADS_CONFIRMATION_KEY, ADS_CONFIRMATION_PATH, ADS_SIGNUP_DESTINATION } from '../src/lib/googleAdsPolicy.ts'

const origin = 'https://www.lescourriersducoeur.fr'
let serial = 0
function storage() {
  const map = new Map()
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key,String(value)), removeItem: key => map.delete(key) }
}
async function browser(enabled = true) {
  const local = storage(), session = storage()
  const scripts = []
  globalThis.localStorage = local
  globalThis.sessionStorage = session
  globalThis.window = { dataLayer: [] }
  globalThis.document = {
    cookie: '', getElementById: id => scripts.find(script => script.id === id),
    createElement: () => ({}), head: { append: script => scripts.push(script) },
  }
  const navigate = path => { globalThis.location = new URL(origin + path) }
  navigate('/?gclid=valid-123')
  const source = readFileSync(new URL('../src/lib/googleAdsMeasurement.ts', import.meta.url),'utf8')
    .replace("import { SITE_URL, SITE_HOST } from '../config/site'", "const SITE_URL = '"+origin+"'; const SITE_HOST = 'www.lescourriersducoeur.fr'")
    .replace("import { getUserSession } from './userAuth'", "const getUserSession = () => localStorage.getItem('signed-in') ? { pseudo: 'PERSONAL', email: 'private@example.test' } : null")
    .replace("from './googleAdsPolicy'", "from '"+new URL('../src/lib/googleAdsPolicy.ts',import.meta.url).href+"'")
    .replace("import.meta.env.VITE_GOOGLE_ADS_MEASUREMENT_ENABLED", JSON.stringify(String(enabled)))
  const code = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
  const measure = await import('data:text/javascript;base64,'+Buffer.from(code+'\n// '+serial++).toString('base64'))
  return { local, session, scripts, navigate, measure, calls: () => window.dataLayer.map(args=>Array.from(args)), signIn: () => local.setItem('signed-in','1') }
}
test('flag off: no attribution, no script, no event even with stored approval', async () => {
  const b = await browser(false)
  b.measure.saveAdPreference(true)
  b.measure.measureAdLanding()
  b.signIn()
  b.navigate('/compte')
  assert.equal(b.measure.prepareConfirmedSignup(),false)
  assert.equal(b.scripts.length,0)
  assert.equal(b.calls().length,0)
})
test('actual flow: explicit consent, clean arrival, no advertising tag on account, one neutral conversion', async () => {
  const b = await browser()
  b.measure.measureAdLanding()
  assert.equal(b.scripts.length,0)
  b.measure.saveAdPreference(true)
  b.measure.measureAdLanding()
  assert.equal(b.scripts.length,1)
  assert.ok(b.session.getItem(ADS_CLICK_KEY))
  b.navigate('/compte')
  b.signIn()
  const before = b.calls().length
  assert.equal(b.measure.prepareConfirmedSignup(),true)
  assert.equal(b.calls().length,before)
  assert.equal(b.session.getItem(ADS_CLICK_KEY),null)
  assert.ok(b.session.getItem(ADS_CONFIRMATION_KEY))
  // Full page navigation clears scripts / queues in the real browser.
  window.dataLayer = []
  b.scripts.length = 0
  b.navigate(ADS_CONFIRMATION_PATH)
  // Simulate document reload using a fresh module instance and the same storages.
  const fresh = await browser()
  for (const [key, value] of [[ADS_PREF_KEY,b.local.getItem(ADS_PREF_KEY)],['signed-in','1']]) fresh.local.setItem(key,value)
  fresh.session.setItem(ADS_CONFIRMATION_KEY,b.session.getItem(ADS_CONFIRMATION_KEY))
  fresh.navigate(ADS_CONFIRMATION_PATH)
  assert.equal(fresh.measure.recordSignupConfirmation(),true)
  assert.equal(fresh.measure.recordSignupConfirmation(),false)
  assert.equal(fresh.session.getItem(ADS_CONFIRMATION_KEY),null)
  const calls = fresh.calls()
  const events = calls.filter(c=>c[0]==='event')
  assert.equal(events.length,1)
  assert.equal(events[0][2].send_to,ADS_SIGNUP_DESTINATION)
  assert.equal(events[0][2].page_location,origin+ADS_CONFIRMATION_PATH)
  assert.equal(events[0][2].page_referrer,'')
  assert.ok(calls.some(c=>c[0]==='consent' && c[2].ad_user_data==='denied' && c[2].ad_personalization==='denied'))
  assert.doesNotMatch(JSON.stringify(calls), /private@example|PERSONAL|\/compte|gclid|courrier-42/)
})
test('refusal, expired acquisition, sensitive return, absent session or stale confirmation never record', async () => {
  const b = await browser()
  b.measure.saveAdPreference(true)
  b.measure.measureAdLanding()
  b.navigate('/compte?retour=courrier#courrier-42')
  b.signIn()
  assert.equal(b.measure.prepareConfirmedSignup(),false)
  b.navigate('/compte')
  b.session.setItem(ADS_CLICK_KEY,String(Date.now()-31*60*1000))
  assert.equal(b.measure.prepareConfirmedSignup(),false)
  b.session.setItem(ADS_CLICK_KEY,String(Date.now()))
  assert.equal(b.measure.prepareConfirmedSignup(),true)
  b.navigate(ADS_CONFIRMATION_PATH + '?email=private@example.test')
  assert.equal(b.measure.recordSignupConfirmation(),false)
  b.navigate(ADS_CONFIRMATION_PATH)
  b.session.setItem(ADS_CONFIRMATION_KEY,String(Date.now()-3*60*1000))
  assert.equal(b.measure.recordSignupConfirmation(),false)
  b.session.setItem(ADS_CONFIRMATION_KEY,String(Date.now()))
  b.measure.saveAdPreference(false)
  assert.equal(b.session.getItem(ADS_CONFIRMATION_KEY),null)
  assert.equal(b.measure.recordSignupConfirmation(),false)
  assert.equal(b.calls().filter(c=>c[0]==='event').length,0)
})
