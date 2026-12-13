import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'
import ts from 'typescript'

const key = 'cdc_paid_signup_pending_v1'
const origin = 'https://www.lescourriersducoeur.fr'
const src = readFileSync(new URL('../src/lib/pendingPaidSignup.ts', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
const policy = readFileSync(new URL('../src/lib/googleAdsPolicy.ts', import.meta.url), 'utf8').replace(/^export /gm, '')
const program = ts.transpileModule("const SITE_HOST = 'www.lescourriersducoeur.fr'; const readAudiencePreference = () => localStorage.getItem('consent');\n"+policy+'\n'+src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText +
  '\n({ rememberPendingPaidSignup, consumeConfirmedPaidSignup, syncPendingPaidSignupContext })'

function harness() {
  const values = new Map([['consent', 'accepted']])
  let locked = false
  const localStorage = { getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,String(v)), removeItem:k=>values.delete(k) }
  const lock = { request: async (_key, options, fn) => {
    assert.equal(options.ifAvailable,true)
    if (locked) return await fn(null)
    locked=true
    try { return await fn({}) } finally { locked=false }
  } }
  const tab = (path, locks=lock) => runInNewContext(program, {
    localStorage, navigator:{locks}, location:new URL(origin+path), crypto:webcrypto,
    TextEncoder, URL, URLSearchParams, Date,
  })
  const startedAt = Date.now()-40
  const newUser = { id:'3d4266cb-3a4b-4557-9c2c-fd790f0a237b', created_at:new Date(startedAt+1).toISOString(),
    email:'an-example@example.invalid', identities:[{provider:'email'}] }
  const confirmed = {...newUser, email_confirmed_at:new Date(startedAt+2).toISOString()}
  return { tab, localStorage, startedAt, newUser, confirmed }
}

test('one claim across two tabs after mail confirmation; no raw identifiers in shared receipt', async () => {
  const h=harness()
  await h.tab('/compte').rememberPendingPaidSignup(h.newUser,h.startedAt)
  const raw=h.localStorage.getItem(key)
  assert.ok(raw)
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(),['digest','salt','startedAt'])
  assert.doesNotMatch(raw,/3d4266cb|example\.invalid|gclid|courrier/)
  h.tab('/#access_token=TEST&refresh_token=TEST&type=signup').syncPendingPaidSignupContext()
  assert.equal(h.localStorage.getItem(key),raw)
  const result=await Promise.all([h.tab('/compte').consumeConfirmedPaidSignup(h.confirmed),h.tab('/compte').consumeConfirmedPaidSignup(h.confirmed)])
  assert.equal(result.filter(Boolean).length,1)
  assert.equal(h.localStorage.getItem(key),null)
  assert.equal(await h.tab('/compte').consumeConfirmedPaidSignup(h.confirmed),false)
})
test('no receipt for old, already confirmed or obfuscated signup responses', async () => {
  const h=harness()
  const t=h.tab('/compte')
  for (const user of [{...h.newUser, created_at:new Date(h.startedAt-1000).toISOString()}, h.confirmed, {...h.newUser,identities:[]}]) {
    await t.rememberPendingPaidSignup(user,h.startedAt)
    assert.equal(h.localStorage.getItem(key),null)
    assert.equal(await t.consumeConfirmedPaidSignup(h.confirmed),false)
  }
})
test('plain login, an unconfirmed response, or a different account is never credited', async () => {
  const h=harness()
  const t=h.tab('/compte')
  assert.equal(await t.consumeConfirmedPaidSignup(h.confirmed),false)
  await t.rememberPendingPaidSignup(h.newUser,h.startedAt)
  assert.equal(await t.consumeConfirmedPaidSignup(h.newUser),false)
  await t.rememberPendingPaidSignup(h.newUser,h.startedAt)
  assert.equal(await t.consumeConfirmedPaidSignup({...h.confirmed,id:'55bed45e-7da8-4414-9f2d-29167edbfc40'}),false)
  assert.equal(h.localStorage.getItem(key),null)
})
test('withdrawal, expiry, private paths and unsupported locks fail closed', async () => {
  for (const end of ['refuse','expire','letter','cafe','unsupported']) {
    const h=harness()
    await h.tab('/compte').rememberPendingPaidSignup(h.newUser,h.startedAt)
    assert.ok(h.localStorage.getItem(key))
    if (end==='refuse') h.localStorage.setItem('consent','refused')
    if (end==='expire') {
      const item=JSON.parse(h.localStorage.getItem(key))
      h.localStorage.setItem(key,JSON.stringify({...item,startedAt:Date.now()-60*60000}))
    }
    if (end==='letter') h.tab('/compte?retour=courrier#courrier-654').syncPendingPaidSignupContext()
    if (end==='cafe') h.tab('/cafe-du-coeur').syncPendingPaidSignupContext()
    const result=await h.tab('/compte',end==='unsupported'?{}:undefined).consumeConfirmedPaidSignup(h.confirmed)
    assert.equal(result,false,end)
    if(end==='refuse') h.tab('/compte').syncPendingPaidSignupContext()
    if(end!=='unsupported') assert.equal(h.localStorage.getItem(key),null,end)
  }
})
test('signup cannot store a receipt after refusal or from a testimony return path', async () => {
  const h=harness()
  h.localStorage.setItem('consent','refused')
  await h.tab('/compte').rememberPendingPaidSignup(h.newUser,h.startedAt)
  assert.equal(h.localStorage.getItem(key),null)
  h.localStorage.setItem('consent','accepted')
  await h.tab('/compte?retour=courrier#courrier-123').rememberPendingPaidSignup(h.newUser,h.startedAt)
  assert.equal(h.localStorage.getItem(key),null)
})
