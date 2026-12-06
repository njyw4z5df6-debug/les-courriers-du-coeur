import type { KaldiRecognizer, Model } from 'vosk-browser'

type LiveCallbacks = {
  status: (text: string) => void
  listening: (stop: () => void) => void
  text: (words: string) => void
}

// Keep only the language model warm between attempts, never the microphone,
// recognizer or words from a previous field.
type WarmModel = {
  ready: Promise<Model>
  dispose: () => void
  loaded: boolean
  users: number
  timer?: ReturnType<typeof setTimeout>
}

let warmModel: WarmModel | undefined

function keepModel() {
  if (!warmModel) {
    const loader = new AbortController()
    const entry: WarmModel = {
      ready: loadModel(loader.signal),
      dispose: () => {
        if (warmModel === entry) warmModel = undefined
        clearTimeout(entry.timer)
        loader.abort()
      },
      loaded: false,
      users: 0,
    }
    void entry.ready.then(() => { entry.loaded = true }, entry.dispose)
    warmModel = entry
  }
  const entry = warmModel
  clearTimeout(entry.timer)
  entry.users++
  return {
    ready: entry.ready,
    release: () => {
      if (--entry.users !== 0) return
      if (warmModel !== entry || !entry.loaded) { entry.dispose(); return }
      entry.timer = setTimeout(entry.dispose, 60_000)
    },
    invalidate: () => { if (warmModel === entry) warmModel = undefined },
  }
}

async function loadModel(signal: AbortSignal) {
  const { Model } = await import('vosk-browser')
  signal.throwIfAborted()
  const engine = new Model(new URL('/dictee/vosk-model-small-fr-0.22.tar.gz', location.origin).href, -2)
  const terminate = () => engine.terminate()
  signal.addEventListener('abort', terminate, { once: true })
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const abort = () => finish(new Error('cancelled'))
    const timer = setTimeout(() => finish(new Error('model timeout')), 120_000)
    signal.addEventListener('abort', abort, { once: true })
    engine.on('load', event => finish(event.event === 'load' && event.result ? undefined : new Error('model unavailable')))
    engine.on('error', () => finish(new Error('model failed')))
  })
  return engine
}

function waitForModel(ready: Promise<Model>, signal: AbortSignal) {
  signal.throwIfAborted()
  let abort: (() => void) | undefined
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('cancelled'))
    signal.addEventListener('abort', abort, { once: true })
  })
  return Promise.race([ready, cancelled]).finally(() => {
    if (abort) signal.removeEventListener('abort', abort)
  })
}

export async function streamDictation(signal: AbortSignal, callbacks: LiveCallbacks) {
  // Start the audio context from the user's gesture, especially on iOS.
  const context = new AudioContext()
  let stream: MediaStream | undefined
  let lease: ReturnType<typeof keepModel> | undefined
  let recognizer: KaldiRecognizer | undefined
  let processor: ScriptProcessorNode | undefined
  const release = () => {
    processor?.disconnect()
    stream?.getTracks().forEach(track => track.stop())
    if (context.state !== 'closed') void context.close().catch(() => {})
  }
  signal.addEventListener('abort', release, { once: true })
  try {
    const resumed = context.resume()
    // Handle a rejected resume even if the permission prompt remains open.
    void resumed.catch(() => {})
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } })
    signal.throwIfAborted()
    await resumed
    signal.throwIfAborted()
    if (!warmModel?.loaded) {
      callbacks.status('Préparation du français sur cet appareil. La première fois, le téléchargement fait environ 40 Mo. Attendez le signal pour parler.')
    }
    lease = keepModel()
    const engine = await waitForModel(lease.ready, signal)
    signal.throwIfAborted()
    const active = new engine.KaldiRecognizer(context.sampleRate)
    recognizer = active
    const input = context.createMediaStreamSource(stream)
    const node = context.createScriptProcessor(4096, 1, 1)
    processor = node
    await new Promise<void>((resolve, reject) => {
      let committed = ''
      let displayed = ''
      let pendingChunks = 0
      let finishing = false
      let settled = false
      const show = (words: string) => {
        if (words === displayed || settled || signal.aborted) return
        displayed = words
        callbacks.text(words)
      }
      let timer: ReturnType<typeof setTimeout>
      const finish = (error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve()
      }
      const abort = () => finish(new Error('cancelled'))
      signal.addEventListener('abort', abort, { once: true })
      // In pinned vosk-browser 0.0.8 each audio chunk at the recognizer's
      // sample rate returns one ordered result or partialresult. Only the
      // result after all those replies is the explicit FinalResult.
      active.on('partialresult', message => {
        if (settled || message.event !== 'partialresult') return
        pendingChunks--
        if (message.result.partial) show([committed, message.result.partial].filter(Boolean).join(' '))
      })
      active.on('result', message => {
        if (settled || message.event !== 'result') return
        const isFinal = finishing && pendingChunks === 0
        if (!isFinal) pendingChunks--
        if (message.result.text) {
          committed = [committed, message.result.text].filter(Boolean).join(' ')
          show(committed)
        }
        if (isFinal) finish()
      })
      active.on('error', () => finish(new Error('recognition failed')))
      node.onaudioprocess = event => {
        if (finishing || settled || signal.aborted) return
        try {
          // The input buffer's sample rate is the AudioContext's rate.
          active.acceptWaveform(event.inputBuffer)
          pendingChunks++
        } catch {
          finish(new Error('audio chunk failed'))
        }
      }
      input.connect(node)
      node.connect(context.destination) // Silent output keeps processing active.
      const stop = () => {
        if (finishing || settled) return
        finishing = true
        release()
        timer = setTimeout(() => finish(new Error('recognition final result timed out')), 3000)
        try {
          active.retrieveFinalResult()
        } catch {
          finish(new Error('recognition final result failed'))
        }
      }
      stream?.getAudioTracks()[0]?.addEventListener('ended', stop, { once: true })
      callbacks.listening(stop)
    })
  } catch (error) {
    if (!signal.aborted) lease?.invalidate()
    throw error
  } finally {
    signal.removeEventListener('abort', release)
    release()
    try { recognizer?.remove() } finally { lease?.release() }
  }
}
