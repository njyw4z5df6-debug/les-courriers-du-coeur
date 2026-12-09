import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { letterAccountHref, letterIdFromHash, letterReturnHref, rememberLetterReturn, pendingLetterReturn, clearLetterReturn } from '../src/lib/letterReturn.ts'

const values = new Map()
globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
beforeEach(() => values.clear())

test('login and signup preserve the same internal reference', () => {
  for (const signup of [true, false]) {
    const url = new URL(letterAccountHref(42, signup), 'https://example.invalid')
    assert.equal(url.pathname, '/compte')
    assert.equal(url.searchParams.get('mode'), signup ? 'inscription' : null)
    assert.equal(letterIdFromHash(url.hash), 42)
    assert.equal(letterReturnHref(42), '/#courrier-42')
  }
})
test('invalid or unsafe destinations are rejected', () => {
  for (const hash of ['', '#https://evil.invalid', '#courrier-0', '#courrier--1', '#courrier-1/../', '#courrier-9007199254740992', '#courrier-1?x=2']) assert.equal(letterIdFromHash(hash), null)
})
test('confirmation survives a new tab; pending data is removable', () => {
  rememberLetterReturn(42)
  assert.equal(pendingLetterReturn(), 42)
  clearLetterReturn()
  assert.equal(pendingLetterReturn(), null)
})
test('expired or invalid storage is ignored', () => {
  values.set('cdc_pending_letter_return', JSON.stringify({id:42,expiresAt:Date.now()-1}))
  assert.equal(pendingLetterReturn(), null)
  values.set('cdc_pending_letter_return', '{broken')
  assert.equal(pendingLetterReturn(), null)
})
