import test from 'node:test'
import assert from 'node:assert/strict'
import { TRIAL_DAYS, MEMBERSHIP_PLANS, membershipAccess, isMembershipPlan, trialEndDate, canOpenCheckout, isExpectedStripePrice } from '../src/lib/membershipPolicy.ts'
const cutoverAt = '2027-01-01T08:00:00Z'
const createdAt = cutoverAt
const now = Date.parse('2027-01-08T08:00:00Z')
const base = {createdAt, cutoverAt}
const trial = {...base, stripeState:'trialing', trialPaymentMethodConfirmed:true, trialEndsAt:new Date(now).toISOString()}
const paid = {...base, stripeState:'active', paidInvoiceConfirmed:true, paidUntil:'2027-02-08T08:00:00Z'}
for (const [label, record, time, expected] of [
  ['legacy never expires', {...base, createdAt:'2026-12-31T23:59:59Z'}, now + 10e10, 'legacy'],
  ['legacy with failed payment', {...base, createdAt:'2026-12-31T23:59:59Z', stripeState:'past_due'}, now, 'legacy'],
  ['cutover boundary', base, now, 'excerpt'],
  ['trial confirmed', trial, now-1, 'trial'],
  ['trial expired', trial, now, 'excerpt'],
  ['trial no confirmed method', {...trial, trialPaymentMethodConfirmed:false}, now-1, 'excerpt'],
  ['monthly paid', paid, now, 'paid'],
  ['yearly paid', {...paid, paidUntil:'2028-01-08T08:00:00Z'}, now, 'paid'],
  ['active without paid invoice', {...paid, paidInvoiceConfirmed:false}, now, 'excerpt'],
  ['bank refusal', {...paid, stripeState:'past_due'}, now, 'excerpt'],
  ['authentication pending', {...paid, stripeState:'incomplete'}, now, 'excerpt'],
  ['canceled unpaid', {...trial, stripeState:'canceled'}, now-1, 'excerpt'],
  ['paid period expired', {...paid, paidUntil:new Date(now).toISOString()}, now, 'excerpt'],
  ['unknown cutover', {...paid,cutoverAt:undefined}, now,'excerpt'],
]) test(label, () => assert.equal(membershipAccess(record,time),expected))
test('offer and exact seven-day trial', () => {
  assert.equal(TRIAL_DAYS,7)
  assert.deepEqual(MEMBERSHIP_PLANS,{monthly:{amountCents:499,interval:'month'},yearly:{amountCents:5000,interval:'year'}})
  assert.equal(trialEndDate(createdAt).toISOString(),new Date(now).toISOString())
  assert.equal(trialEndDate(undefined),null)
  assert.equal(isMembershipPlan('invalid'),false)
})
test('test credentials and preview only', () => {
  assert.equal(canOpenCheckout('true','production','sk_test_fixture'),false)
  assert.equal(canOpenCheckout('true','preview','sk_live_fixture'),false)
  assert.equal(canOpenCheckout('false','preview','sk_test_fixture'),false)
  assert.equal(canOpenCheckout('true','preview','rk_test_fixture'),true)
})
test('exact sandbox prices', () => {
  const price={livemode:false,active:true,type:'recurring',currency:'eur',unit_amount:499,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}
  assert.equal(isExpectedStripePrice('monthly',price),true)
  assert.equal(isExpectedStripePrice('monthly',{...price,livemode:true}),false)
  assert.equal(isExpectedStripePrice('yearly',{...price,unit_amount:4500,recurring:{...price.recurring,interval:'year'}}),false)
  assert.equal(isExpectedStripePrice('yearly',{...price,unit_amount:5000,recurring:{...price.recurring,interval:'year'}}),true)
})
test('excerpt payload never returns entire message, limited to 3 text lines and 110 characters', async () => {
  const {limitedExcerpt}=await import('../src/lib/membershipPolicy.ts')
  assert.equal(limitedExcerpt('a\nb\nc\nd'),'a\nb\nc…')
  assert.notEqual(limitedExcerpt('Court'),'Court')
  assert.ok(Array.from(limitedExcerpt('é'.repeat(999))).length <= 111)
})
