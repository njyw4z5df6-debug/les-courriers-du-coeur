import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { letterIdFromHash, letterAccountPath, letterHomePath, rememberLetterReturn, pendingLetterReturn, clearLetterReturn } from '../src/lib/letterReturn.ts'

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {value: {getItem: key => storage.get(key) ?? null, setItem: (key,value) => storage.set(key,value), removeItem: key => storage.delete(key)}, configurable:true})
beforeEach(() => storage.clear())

test('return to the originally selected letter, both signup and login', () => {
  assert.equal(letterAccountPath(42), '/compte?retour=courrier#courrier-42')
  assert.equal(letterAccountPath(42,true), '/compte?retour=courrier&mode=inscription#courrier-42')
  assert.equal(letterHomePath(42), '/#courrier-42')
  assert.equal(letterIdFromHash('#courrier-42'), 42)
})
test('reject invalid identifiers and external destinations', () => {
  for (const hash of ['', '#courrier-0', '#courrier--1', '#courrier-9007199254740992', '#courrier-1/evil', '#https://evil.example', '#courrier-1?redirect=https://evil.example']) assert.equal(letterIdFromHash(hash), null)
})
test('confirmation survives a new tab and the identifier can be cleared', () => {
  rememberLetterReturn(42)
  assert.equal(pendingLetterReturn(),42)
  clearLetterReturn()
  assert.equal(pendingLetterReturn(),null)
})
test('expired or invalid return is discarded', () => {
  storage.set('cdc_pending_letter_return',JSON.stringify({id:42,expiresAt:Date.now()-1}))
  assert.equal(pendingLetterReturn(),null)
  storage.set('cdc_pending_letter_return','{broken')
  assert.equal(pendingLetterReturn(),null)
})
