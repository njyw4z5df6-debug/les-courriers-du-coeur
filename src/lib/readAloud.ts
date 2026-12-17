/** A single local-only speech player shared by every reading button. */
type Phase = 'idle' | 'starting' | 'playing' | 'paused' | 'error'
type Snapshot = { owner: string | null; phase: Phase; message?: string; localAudio?: boolean; naturalAudio?: boolean }
const idle: Snapshot = { owner: null, phase: 'idle' }
let snapshot = idle
const listeners = new Set<() => void>()
let parts: string[] = []
let index = 0
let voice: SpeechSynthesisVoice | undefined
let generation = 0
let utterance: SpeechSynthesisUtterance | null = null
let startTimer: ReturnType<typeof setTimeout> | undefined
let localAudio = false
let naturalAudio = false
let audioContext: AudioContext | undefined
let audioSource: AudioBufferSourceNode | undefined
let audioWorker: Worker | undefined
let audioReady: Promise<void> | undefined
let outputSession: { session: { type: string }; previous: string } | undefined

function clearStartTimer() {
  if (startTimer !== undefined) clearTimeout(startTimer)
  startTimer = undefined
}

// Treat explicit listening as media playback on supporting mobile browsers.
// Never override an active recording session, and restore the previous category.
function prepareAudioOutput() {
  try {
    const session = (window.navigator as Navigator & { audioSession?: { type: string } } | undefined)?.audioSession
    if (!session || session.type === 'play-and-record' || outputSession) return
    const previous = session.type
    session.type = 'playback'
    outputSession = { session, previous }
  } catch { /* Optional, not supported by every browser. */ }
}
function restoreAudioOutput() {
  const output = outputSession
  outputSession = undefined
  try { if (output && output.session.type === 'playback') output.session.type = output.previous } catch { /* Optional. */ }
}

export function subscribeReadAloud(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function readAloudSnapshot() { return snapshot }
function publish(next: Snapshot) {
  snapshot = next
  listeners.forEach(listener => listener())
}

export function splitForSpeech(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+[.!?…]*|[.!?…]+/g) || [clean]
  return sentences.flatMap(sentence => {
    const chunks: string[] = []
    let remaining = sentence.trim()
    while (remaining.length > 200) {
      const breakAt = remaining.lastIndexOf(' ', 200)
      const end = breakAt > 0 ? breakAt : Array.from(remaining).slice(0, 180).join('').length
      chunks.push(remaining.slice(0, end).trim())
      remaining = remaining.slice(end).trim()
    }
    if (remaining) chunks.push(remaining)
    return chunks
  })
}

function supportsSpeech() {
  return typeof window !== 'undefined' && !!window.speechSynthesis &&
    typeof window.SpeechSynthesisUtterance === 'function'
}

export function supportsLocalAudio() {
  return typeof window !== 'undefined' && typeof window.AudioContext === 'function' && typeof window.Worker === 'function'
}
function preferLocalAudio() {
  const nav = window.navigator
  return /iPhone|iPad|iPod/i.test(nav.userAgent || '') ||
    (/Mac/i.test(nav.platform || '') && nav.maxTouchPoints > 1)
}

function openLocalOutput() {
  prepareAudioOutput()
  // Called directly from the click handler, before any worker/network await.
  const context = new window.AudioContext()
  audioContext = context
  audioReady = context.resume()
  void audioReady.catch(() => {})
  audioWorker = new window.Worker('/lecture-audio/worker.mjs', { type: 'module' })
}
function closeLocalOutput() {
  const source = audioSource
  audioSource = undefined
  if (source) {
    source.onended = null
    try { source.stop(); source.disconnect() } catch { /* Already ended. */ }
  }
  audioWorker?.terminate()
  audioWorker = undefined
  const context = audioContext
  audioContext = undefined
  audioReady = undefined
  if (context) void context.close().catch(() => {})
}

function cancelCurrent() {
  generation += 1
  clearStartTimer()
  utterance = null
  closeLocalOutput()
  try { if (supportsSpeech()) window.speechSynthesis.cancel() } catch { /* Browser may be unloading. */ }
  restoreAudioOutput()
}
export function stopReadAloud(owner?: string) {
  if (owner && owner !== snapshot.owner) return
  if (snapshot.phase === 'idle') return
  cancelCurrent()
  parts = []
  index = 0
  voice = undefined
  localAudio = false
  naturalAudio = false
  publish(idle)
}
function fail(owner: string, message: string) {
  cancelCurrent()
  parts = []
  index = 0
  voice = undefined
  publish({ owner, phase: 'error', message, localAudio, naturalAudio })
}

function readAudioPart(owner: string) {
  if (index >= parts.length) { stopReadAloud(owner); return }
  const token = ++generation
  const worker = audioWorker
  const context = audioContext
  const ready = audioReady
  type AudioChunk = { samples: Float32Array<ArrayBuffer>; sampleRate: number; chunk: number }
  let buffered: AudioChunk | undefined
  let nextFailed = false
  let requested = index - 1
  const error = () => {
    if (token === generation) fail(owner, 'Impossible de jouer cette voix. Vous pouvez essayer la voix légère.')
  }
  if (!worker || !context || !ready) { error(); return }
  const waitForAudio = () => {
    clearStartTimer()
    publish({ owner, phase: 'starting', localAudio: true, naturalAudio })
    startTimer = setTimeout(error, naturalAudio ? 120000 : 20000)
  }
  function request(chunk: number) {
    if (chunk >= parts.length || chunk <= requested || token !== generation) return
    requested = chunk
    try { worker!.postMessage({ text: parts[chunk], chunk, natural: naturalAudio }) } catch { error() }
  }
  async function play(data: AudioChunk) {
    if (token !== generation) return
    try {
      await ready
      if (token !== generation) return
      if (context!.state !== 'running') { error(); return }
      const buffer = context!.createBuffer(1, data.samples.length, data.sampleRate)
      buffer.copyToChannel(data.samples, 0)
      const source = context!.createBufferSource()
      audioSource = source
      source.buffer = buffer
      source.connect(context!.destination)
      source.onended = () => {
        if (token !== generation) return
        audioSource = undefined
        source.disconnect()
        index += 1
        if (index >= parts.length) { stopReadAloud(owner); return }
        if (nextFailed) { error(); return }
        const next = buffered
        buffered = undefined
        if (next?.chunk === index) void play(next)
        else waitForAudio()
      }
      source.start()
      clearStartTimer()
      publish({ owner, phase: 'playing', localAudio: true, naturalAudio })
      // Generate only one chunk ahead: bounded memory and time.
      request(index + 1)
    } catch { error() }
  }
  worker.onerror = error
  worker.onmessageerror = error
  worker.onmessage = async ({ data }) => {
    if (token !== generation) return
    if (data.error || !(data.samples instanceof Float32Array) || !data.samples.length ||
        data.sampleRate < 8000 || data.sampleRate > 48000) {
      if (audioSource && data.chunk === index + 1) nextFailed = true
      else error()
      return
    }
    if (data.chunk === index && !audioSource) await play(data)
    else if (data.chunk === index + 1 && audioSource) buffered = data
  }
  void ready.catch(error)
  waitForAudio()
  request(index)
}
function beginLocalAudio(owner: string) {
  publish({ owner, phase: 'starting', localAudio: true, naturalAudio })
  try { openLocalOutput(); readAudioPart(owner) }
  catch { fail(owner, 'La voix audio locale est indisponible sur cet appareil.') }
}

function speakPart(owner: string) {
  if (index >= parts.length) { stopReadAloud(owner); return }
  const token = ++generation
  const next = new window.SpeechSynthesisUtterance(parts[index])
  next.voice = voice!
  next.lang = voice!.lang
  next.rate = 0.9
  next.volume = 1
  next.onstart = () => {
    if (token !== generation || snapshot.owner !== owner) return
    clearStartTimer()
    if (snapshot.phase === 'starting') publish({ owner, phase: 'playing' })
  }
  next.onend = () => {
    if (token !== generation || snapshot.owner !== owner || !['starting', 'playing'].includes(snapshot.phase)) return
    clearStartTimer()
    index += 1
    speakPart(owner)
  }
  next.onerror = () => {
    if (token === generation) fail(owner, 'La lecture a été interrompue. Réessayez.')
  }
  // Keep the current utterance alive on browsers that otherwise collect it.
  utterance = next
  startTimer = setTimeout(() => {
    if (token === generation) fail(owner, 'La voix n’a pas démarré. Vérifiez le volume et réessayez dans Safari ou votre navigateur habituel.')
  }, 6000)
  try {
    prepareAudioOutput()
    // Some mobile engines retain a paused queue from an earlier reading.
    if (window.speechSynthesis.paused) window.speechSynthesis.resume()
    window.speechSynthesis.speak(utterance)
  }
  catch { fail(owner, 'La lecture vocale est indisponible sur cet appareil.') }
}

export function startReadAloud(owner: string, text: string, choice?: 'local' | 'native' | 'natural') {
  stopReadAloud()
  localAudio = supportsLocalAudio() && (choice === 'local' || choice === 'natural' || (choice !== 'native' && (preferLocalAudio() || !supportsSpeech())))
  naturalAudio = localAudio && choice !== 'local'
  if (localAudio) {
    parts = splitForSpeech(text)
    index = 0
    if (parts.length) beginLocalAudio(owner)
    return
  }
  if (!supportsSpeech()) {
    fail(owner, 'La lecture vocale n’est pas disponible dans ce navigateur.')
    return
  }
  // Never send a testimony to a remote voice service, including as a fallback.
  let available: SpeechSynthesisVoice[]
  try { available = window.speechSynthesis.getVoices().filter(v => v.localService && /^fr(?:[-_]|$)/i.test(v.lang)) }
  catch { fail(owner, 'Impossible de charger les voix de cet appareil. Réessayez.'); return }
  voice = available.find(v => /^fr[-_]FR$/i.test(v.lang) && v.default) ||
    available.find(v => /^fr[-_]FR$/i.test(v.lang)) || available[0]
  if (!voice) {
    fail(owner, 'Aucune voix française locale disponible. Activez une voix française dans les réglages de votre appareil, puis réessayez.')
    return
  }
  parts = splitForSpeech(text)
  index = 0
  if (!parts.length) { stopReadAloud(); return }
  publish({ owner, phase: 'starting' })
  speakPart(owner)
}

export function toggleReadAloud(owner: string, text: string) {
  if (snapshot.owner !== owner || snapshot.phase === 'error') { startReadAloud(owner, text); return }
  if (snapshot.phase === 'playing' || snapshot.phase === 'starting') {
    // Cancel, then resume at the start of the current sentence/chunk: reliable on mobile.
    cancelCurrent()
    publish({ owner, phase: 'paused', localAudio, naturalAudio })
  } else if (snapshot.phase === 'paused') {
    if (localAudio) beginLocalAudio(owner)
    else { publish({ owner, phase: 'starting' }); speakPart(owner) }
  } else startReadAloud(owner, text)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => stopReadAloud())
  window.addEventListener('cdc-auth-changed', () => stopReadAloud())
  // Warm up the browser's voice list (some engines populate it asynchronously).
  try { if (supportsSpeech()) window.speechSynthesis.getVoices() } catch { /* Optional warm-up. */ }
}
