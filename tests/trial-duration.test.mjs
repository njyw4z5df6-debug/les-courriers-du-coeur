import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRIAL_DURATION_DAYS, getTrialEndDate, isTrialActive } from '../src/lib/userAuth.ts';
const createdAt = '2026-12-21T12:00:00Z';
const session = { createdAt, accessToken:'test', pseudo:'test', email:'test@example.invalid' };
test('seven days exactly',()=>{assert.equal(TRIAL_DURATION_DAYS,7);assert.equal(getTrialEndDate(session).toISOString(),'2026-12-28T12:00:00.000Z')});
test('no end for invalid or missing account',()=>{assert.equal(getTrialEndDate(null),null);assert.equal(getTrialEndDate({...session,createdAt:'invalid'}),null);assert.equal(isTrialActive(null),false)});
test('before and at expiry',t=>{const mock=t.mock.method(Date,'now',()=>Date.parse('2026-12-28T11:59:59Z'));assert.equal(isTrialActive(session),true);mock.mock.mockImplementation(()=>Date.parse('2026-12-28T12:00:00Z'));assert.equal(isTrialActive(session),false)});
