/** A single local-only speech player shared by every reading button. */
type Phase = 'idle' | 'playing' | 'paused' | 'error'
type Snapshot = { owner: string | null; phase: Phase; message?: string }
const idle: Snapshot = { owner: null, phase: 'idle' }
let snapshot = idle
const listeners = new Set<() => void>()
let parts: string[] = []
let index = 0
let voice: SpeechSynthesisVoice | undefined
let generation = 0
let utterance: SpeechSynthesisUtterance | null = null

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

function cancelCurrent() {
  generation += 1
  utterance = null
  if (supportsSpeech()) window.speechSynthesis.cancel()
}
export function stopReadAloud(owner?: string) {
  if (owner && owner !== snapshot.owner) return
  if (snapshot.phase === 'idle') return
  cancelCurrent()
  parts = []
  index = 0
  voice = undefined
  publish(idle)
}
function fail(owner: string, message: string) {
  cancelCurrent()
  parts = []
  index = 0
  voice = undefined
  publish({ owner, phase: 'error', message })
}

function speakPart(owner: string) {
  if (index >= parts.length) { stopReadAloud(owner); return }
  const token = ++generation
  const next = new window.SpeechSynthesisUtterance(parts[index])
  next.voice = voice!
  next.lang = voice!.lang
  next.rate = 0.9
  next.onend = () => {
    if (token !== generation || snapshot.owner !== owner || snapshot.phase !== 'playing') return
    index += 1
    speakPart(owner)
  }
  next.onerror = () => {
    if (token === generation) fail(owner, 'La lecture a été interrompue. Réessayez.')
  }
  // Keep the current utterance alive on browsers that otherwise collect it.
  utterance = next
  try { window.speechSynthesis.speak(utterance) }
  catch { fail(owner, 'La lecture vocale est indisponible sur cet appareil.') }
}

export function startReadAloud(owner: string, text: string) {
  stopReadAloud()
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
  publish({ owner, phase: 'playing' })
  speakPart(owner)
}

export function toggleReadAloud(owner: string, text: string) {
  if (snapshot.owner !== owner || snapshot.phase === 'error') { startReadAloud(owner, text); return }
  if (snapshot.phase === 'playing') {
    // Cancel, then resume at the start of the current sentence/chunk: reliable on mobile.
    cancelCurrent()
    publish({ owner, phase: 'paused' })
  } else if (snapshot.phase === 'paused') {
    publish({ owner, phase: 'playing' })
    speakPart(owner)
  } else startReadAloud(owner, text)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => stopReadAloud())
  window.addEventListener('cdc-auth-changed', () => stopReadAloud())
  // Warm up the browser's voice list (some engines populate it asynchronously).
  try { if (supportsSpeech()) window.speechSynthesis.getVoices() } catch { /* Optional warm-up. */ }
}
