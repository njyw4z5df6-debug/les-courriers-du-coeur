import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const source = name => readFileSync('src/lib/' + name + '.ts','utf8')
function fixture() {
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key,value) => values.set(key,value),
    removeItem: key => values.delete(key)
  }
  const location = new URL('https://example.test/?gclid=abcdef123')
  const code = source('googleAdsPolicy') + '\n' + source('googleAdsRelay')
    .replace(/^import .*$/gm,'').replace("import.meta.env.VITE_ADS_RELAY_ENABLED", "'true'")
  const api = new Function('localStorage','location','SITE_HOST','getUserSession',
    stripTypeScriptTypes(code.replace(/^export /gm,'')) +
    '\nreturn {saveAdsPreference,rememberAdsSignup,consumeAdsSignup}')(storage,location,location.hostname,()=>null)
  api.saveAdsPreference('accepted',true)
  location.href='https://example.test/compte'
  return api
}
const user = {id:'test',created_at:new Date().toISOString(),identities:[{provider:'email'}]}
const confirmed = {...user,email_confirmed_at:user.created_at}
const start = Date.parse(user.created_at)
test('a different account cannot discard a pending confirmation',async()=>{
  const api=fixture()
  await api.rememberAdsSignup(user,start)
  assert.equal(await api.consumeAdsSignup({...confirmed,id:'other'}),null)
  assert.equal(await api.consumeAdsSignup(confirmed),start)
  assert.equal(await api.consumeAdsSignup(confirmed),null)
})
test('concurrent confirmations consume the proof once',async()=>{
  const api=fixture()
  await api.rememberAdsSignup(user,start)
  const results=await Promise.all([api.consumeAdsSignup(confirmed),api.consumeAdsSignup(confirmed)])
  assert.deepEqual(results.filter(Boolean),[start])
})
test('withdrawal during verification prevents attribution',async()=>{
  const api=fixture()
  await api.rememberAdsSignup(user,start)
  const result=api.consumeAdsSignup(confirmed)
  api.saveAdsPreference('refused')
  assert.equal(await result,null)
})
