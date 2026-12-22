import { test } from 'node:test'
import assert from 'node:assert/strict'

const calls: FakeUtterance[] = []
class FakeUtterance {
  text: string
  voice?: { lang: string; localService: boolean; default: boolean }
  lang = ''
  rate = 1
  volume = 0
  onstart?: () => void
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
  navigator: { audioSession: { type: 'auto' } },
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
  assert.equal(player.readAloudSnapshot().phase, 'starting')
  calls.at(-1)?.onstart?.()
  assert.equal(player.readAloudSnapshot().phase, 'playing')
  assert.equal(calls.at(-1)?.voice, french)
  assert.equal(calls.at(-1)?.volume, 1)
  assert.equal((window.navigator as unknown as {audioSession:{type:string}}).audioSession.type, 'playback')
  const first = calls.at(-1)!
  player.toggleReadAloud('first', '')
  assert.equal(player.readAloudSnapshot().phase, 'paused')
  assert.equal((window.navigator as unknown as {audioSession:{type:string}}).audioSession.type, 'auto')
  first.onend?.() // a late browser event must not advance a paused player
  player.toggleReadAloud('first', '')
  assert.equal(calls.at(-1)?.text, 'Bonjour.')
  calls.at(-1)?.onend?.()
  assert.equal(calls.at(-1)?.text, 'Deuxième phrase !')
  const former = calls.at(-1)!
  player.startReadAloud('second', 'Autre texte.')
  calls.at(-1)?.onstart?.()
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
  calls.at(-1)?.onstart?.()
  assert.equal(player.readAloudSnapshot().phase, 'playing')
  events.get('pagehide')?.()
  assert.equal(player.readAloudSnapshot().phase, 'idle')
})

test('reports a voice that never starts and restores audio output', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  player.startReadAloud('stalled', 'Une phrase fictive.')
  assert.equal(player.readAloudSnapshot().phase, 'starting')
  t.mock.timers.tick(6001)
  assert.equal(player.readAloudSnapshot().phase, 'error')
  assert.match(player.readAloudSnapshot().message || '', /n’a pas démarré/)
  assert.equal((window.navigator as unknown as {audioSession:{type:string}}).audioSession.type, 'auto')
  player.stopReadAloud('stalled')
})

test('independent mobile audio generates and plays PCM, resumes and terminates on navigation', async () => {
  const workers: FakeWorker[] = []
  const sources: FakeSource[] = []
  let resumeCount = 0
  const nativeCount = calls.length
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => Promise<void>
    onerror?: () => void
    terminated = false
    text: string | undefined
    natural: boolean | undefined
    requestCount = 0
    url: string
    constructor(url: string) { this.url = url; workers.push(this) }
    postMessage(data: { text: string; natural: boolean }) { this.text = data.text; this.natural = data.natural; this.requestCount++ }
    terminate() { this.terminated = true }
  }
  class FakeSource {
    onended: (() => void) | null = null
    started = false
    stopped = false
    connect() {}
    disconnect() {}
    start() { this.started = true }
    stop() { this.stopped = true }
  }
  class FakeContext {
    state = 'running'
    destination = {}
    resume() { resumeCount++; return Promise.resolve() }
    close() { this.state = 'closed'; return Promise.resolve() }
    createBuffer() { return { copyToChannel: (samples: Float32Array) => assert.equal(samples[0], 0.5) } }
    createBufferSource() { const source = new FakeSource(); sources.push(source); return source }
  }
  Object.assign(window, { AudioContext: FakeContext, Worker: FakeWorker })
  Object.assign(window.navigator, { userAgent: 'iPhone', platform: 'iPhone' })
  try {
    player.startReadAloud('mobile', 'Bonjour. Deuxième phrase !')
    assert.equal(resumeCount, 1)
    assert.equal(player.readAloudSnapshot().phase, 'starting')
    assert.equal(workers[0].url, '/lecture-audio/worker.mjs')
    assert.equal(workers[0].text, 'Bonjour.')
    assert.equal(calls.length, nativeCount)
    assert.equal(workers[0].natural, true)
    const result = { data: { samples: new Float32Array([0.5, 0.25]), sampleRate: 22050, chunk: 0 } }
    const nextResult = { data: { ...result.data, chunk: 1 } }
    await workers[0].onmessage?.(result)
    assert.equal(player.readAloudSnapshot().phase, 'playing')
    assert.ok(sources[0].started)
    assert.equal(workers[0].text, 'Deuxième phrase !') // already generating before end
    await workers[0].onmessage?.(nextResult)
    assert.equal(sources.length, 1)
    sources[0].onended?.()
    await Promise.resolve()
    assert.ok(sources[1].started)
    player.toggleReadAloud('mobile', '')
    assert.ok(workers[0].terminated)
    assert.equal(player.readAloudSnapshot().phase, 'paused')
    await workers[0].onmessage?.(result)
    assert.equal(sources.length, 2)
    player.toggleReadAloud('mobile', '')
    assert.equal(workers[1].text, 'Deuxième phrase !')
    await workers[1].onmessage?.(nextResult)
    assert.ok(sources[2].started)
    events.get('cdc-auth-changed')?.()
    assert.ok(sources[2].stopped)
    assert.ok(workers[1].terminated)
    assert.equal(player.readAloudSnapshot().phase, 'idle')
    // Modern desktop browsers must also use the approved voice automatically.
    Object.assign(window.navigator, { userAgent: 'Desktop', platform: 'Linux' })
    player.startReadAloud('desktop', 'Bonjour.')
    assert.equal(workers[2].natural, true)
    assert.equal(calls.length, nativeCount)
    workers[2].onerror?.()
    assert.equal(player.readAloudSnapshot().phase, 'error')
    assert.doesNotMatch(player.readAloudSnapshot().message || '', /voix légère/)
    player.toggleReadAloud('desktop', 'Bonjour.')
    assert.equal(workers[3].natural, true)
  } finally {
    player.stopReadAloud()
    Reflect.deleteProperty(window, 'AudioContext')
    Reflect.deleteProperty(window, 'Worker')
  }
})
