import test from 'node:test'
import assert from 'node:assert/strict'
import { TRIAL_DAYS, MEMBERSHIP_LAUNCH_AT, MEMBERSHIP_PLANS, isMembershipPlan, trialEndDate, canOpenCheckout, isExpectedStripePrice } from '../src/lib/membershipPolicy.ts'

test('validated offer and strict plan selection', () => {
  assert.equal(TRIAL_DAYS, 7)
  assert.deepEqual(MEMBERSHIP_PLANS, { monthly: { amountCents: 499, interval: 'month' }, yearly: { amountCents: 5000, interval: 'year' } })
  for (const invalid of [null, undefined, '', 'annual', 'free', '__proto__', 499]) assert.equal(isMembershipPlan(invalid), false)
  assert.equal(isMembershipPlan('monthly'), true)
  assert.equal(isMembershipPlan('yearly'), true)
})
test('existing members get seven days from launch, new members from account creation', () => {
  assert.equal(trialEndDate('2026-11-01T00:00:00Z').toISOString(), '2026-12-23T07:00:00.000Z')
  assert.equal(trialEndDate('2026-12-17T13:00:00Z').toISOString(), '2026-12-24T13:00:00.000Z')
  assert.equal(trialEndDate(undefined), null)
  assert.equal(trialEndDate('invalid'), null)
})
test('checkout cannot open early or without explicit activation', () => {
  assert.equal(canOpenCheckout(undefined, MEMBERSHIP_LAUNCH_AT + 1), false)
  assert.equal(canOpenCheckout('false', MEMBERSHIP_LAUNCH_AT), false)
  assert.equal(canOpenCheckout('true', MEMBERSHIP_LAUNCH_AT - 1), false)
  assert.equal(canOpenCheckout('true', MEMBERSHIP_LAUNCH_AT), true)
})
test('Stripe prices must match the selected plan precisely', () => {
  const monthly = { active: true, type: 'recurring', currency: 'eur', unit_amount: 499, recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } }
  assert.equal(isExpectedStripePrice('monthly', monthly), true)
  assert.equal(isExpectedStripePrice('yearly', monthly), false)
  assert.equal(isExpectedStripePrice('yearly', { ...monthly, unit_amount: 5000, recurring: { ...monthly.recurring, interval: 'year' } }), true)
  for (const invalid of [null, {}, { ...monthly, active: false }, { ...monthly, currency: 'usd' }, { ...monthly, unit_amount: 500 }, { ...monthly, recurring: null }, { ...monthly, recurring: {...monthly.recurring, interval_count: 2} }, { ...monthly, recurring: {...monthly.recurring, usage_type: 'metered'} }]) assert.equal(isExpectedStripePrice('monthly', invalid), false)
})
