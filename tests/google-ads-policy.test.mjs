import test from 'node:test'
import assert from 'node:assert/strict'
import { isNeutralAdLanding, isNeutralSignupUrl, parseAdPreference, mayMeasureSignup, ADS_SIGNUP_DESTINATION, isNeutralConfirmationUrl, isFreshTimestamp } from '../src/lib/googleAdsPolicy.ts'
const url = path => new URL('https://www.lescourriersducoeur.fr'+path)
test('only clean paid ad arrivals, never sensitive paths or fragments', () => {
  assert.equal(isNeutralAdLanding(url('/?gclid=abc-def_123&gad_source=1&gad_campaignid=123&utm_source=google&utm_medium=cpc')), true)
  for (const path of ['/', '/?gclid=abc-def_123#courrier-42', '/?gclid=abc-def_123&courrier=42', '/?gclid=abc-def_123&email=a', '/?gclid=abc-def_123&utm_campaign=texte%20du%20courrier', '/?gclid=abc-def_123&utm_source=private', '/ecrire?gclid=abc-def_123', '/guides/anxiete?gclid=abc-def_123', '/?gclid=x']) assert.equal(isNeutralAdLanding(url(path)), false)
})
test('only a clean direct account path, not return to sensitive content', () => {
  assert.equal(isNeutralSignupUrl(url('/compte')), true)
  for (const path of ['/compte?retour=courrier', '/compte#courrier-42', '/compte?mode=inscription', '/ecrire', '/cafe-du-coeur', '/ressources', '/moderation', '/']) assert.equal(isNeutralSignupUrl(url(path)), false)
})
test('only a fresh explicit advertising-measurement choice', () => {
  for (const pref of [null, '{}', '{', JSON.stringify({allowed:true, version:1,expiresAt:9}), JSON.stringify({allowed:false,version:1,expiresAt:20})]) assert.equal(parseAdPreference(pref,10), false)
  assert.equal(parseAdPreference(JSON.stringify({allowed:true,version:1,expiresAt:20}),10),true)
})
test('inscription is eligible only after flag, consent and prior neutral click', () => {
  const options = { enabled:true, consent:true, hasAdLanding:true, url:url('/compte') }
  assert.equal(mayMeasureSignup(options),true)
  for (const key of ['enabled','consent','hasAdLanding']) assert.equal(mayMeasureSignup({...options,[key]:false}),false)
  assert.equal(mayMeasureSignup({...options,url:url('/compte?retour=courrier#courrier-42')}),false)
  assert.match(ADS_SIGNUP_DESTINATION,/^AW-18531105451\//)
})

test('reject duplicate click identifiers and ambiguous or sensitive confirmation URLs', () => {
  for (const path of ['/?gclid=abc-def_123&gclid=private-bad', '/?gclid=abc-def_123&gbraid=abc-def_123', '/?gclid=abc-def_123&utm_source=google&utm_source=google']) assert.equal(isNeutralAdLanding(url(path)),false)
  assert.equal(isNeutralConfirmationUrl(url('/confirmation-inscription')),true)
  for (const path of ['/compte', '/confirmation-inscription?email=a', '/confirmation-inscription#courrier-42','/confirmation-inscription/']) assert.equal(isNeutralConfirmationUrl(url(path)),false)
  assert.equal(isFreshTimestamp('100',100,150),true)
  for (const raw of [null,'0','NaN','151','50','100.2','1e2']) assert.equal(isFreshTimestamp(raw,100,150),false)
})
