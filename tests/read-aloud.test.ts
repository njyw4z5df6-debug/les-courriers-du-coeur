import { test } from 'node:test'
import assert from 'node:assert/strict'

const calls: FakeUtterance[] = []
class FakeUtterance {
  text: string
  voice?: { lang: string; localService: boolean; default: boolean }
  lang = ''
  rate = 1
  onend?: () => void
  onerror?: () => void
  constructor(text: string) { this.text = text }
}
const french = { lang: 'fr-FR', localService: true, default: true }
const remote = { lang: 'fr-FR', localService: false, default: true }
let voices = [remote, french]
let cancellations = 0
const events = new Map<string, () => void>()
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  speechSynthesis: {
    getVoices: () => voices,
    speak: (utterance: FakeUtterance) => calls.push(utterance),
    cancel: () => { cancellations++ },
  },
  SpeechSynthesisUtterance: FakeUtterance,
  addEventListener: (name: string, callback: () => void) => events.set(name, callback),
}})
const player = await import('../src/lib/readAloud.ts')

test('long text is kept intact across short chunks', () => {
  const text = 'Un mot. ' + 'Une longue phrase '.repeat(60) + 'Fin !'
  const chunks = player.splitForSpeech(text)
  assert.ok(chunks.every(part => part.length <= 200))
  assert.equal(chunks.join(' '), text.trim().replace(/\s+/g, ' '))
})

test('local French voice, pause/resume, next sentence, single player and stop', () => {
  player.startReadAloud('first', 'Bonjour. Deuxième phrase !')
  assert.equal(player.readAloudSnapshot().phase, 'playing')
  assert.equal(calls.at(-1)?.voice, french)
  const first = calls.at(-1)!
  player.toggleReadAloud('first', '')
  assert.equal(player.readAloudSnapshot().phase, 'paused')
  first.onend?.() // a late browser event must not advance a paused player
  player.toggleReadAloud('first', '')
  assert.equal(calls.at(-1)?.text, 'Bonjour.')
  calls.at(-1)?.onend?.()
  assert.equal(calls.at(-1)?.text, 'Deuxième phrase !')
  const former = calls.at(-1)!
  player.startReadAloud('second', 'Autre texte.')
  former.onend?.()
  assert.equal(player.readAloudSnapshot().owner, 'second')
  assert.equal(calls.at(-1)?.text, 'Autre texte.')
  player.stopReadAloud('first')
  assert.equal(player.readAloudSnapshot().phase, 'playing')
  player.stopReadAloud('second')
  assert.equal(player.readAloudSnapshot().phase, 'idle')
  assert.ok(cancellations >= 3)
})

test('refuses remote voices and stops on navigation', () => {
  voices = [remote]
  const count = calls.length
  player.startReadAloud('private', 'Témoignage fictif.')
  assert.equal(player.readAloudSnapshot().phase, 'error')
  assert.equal(calls.length, count)
  voices = [french]
  player.toggleReadAloud('private', 'Témoignage fictif.')
  assert.equal(player.readAloudSnapshot().phase, 'playing')
  events.get('pagehide')?.()
  assert.equal(player.readAloudSnapshot().phase, 'idle')
})
