import type { KaldiRecognizer, Model } from 'vosk-browser'

type LiveCallbacks = {
  status: (text: string) => void
  listening: (stop: () => void) => void
  text: (words: string) => void
}

export async function streamDictation(signal: AbortSignal, callbacks: LiveCallbacks) {
  // Start the audio context from the user's gesture, especially on iOS.
  const context = new AudioContext()
  let stream: MediaStream | undefined
  let model: Model | undefined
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
    callbacks.status('Préparation du français sur cet appareil. La première fois, le téléchargement fait environ 40 Mo. Attendez le signal pour parler.')
    const { Model } = await import('vosk-browser')
    signal.throwIfAborted()
    const engine = new Model(new URL('/dictee/vosk-model-small-fr-0.22.tar.gz', location.origin).href, -2)
    model = engine
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve()
      }
      const abort = () => finish(new Error('cancelled'))
      const timer = setTimeout(() => finish(new Error('model timeout')), 120000)
      signal.addEventListener('abort', abort, { once: true })
      engine.on('load', event => finish(event.event === 'load' && event.result ? undefined : new Error('model unavailable')))
      engine.on('error', () => finish(new Error('model failed')))
    })
    signal.throwIfAborted()
    const active = new engine.KaldiRecognizer(context.sampleRate)
    recognizer = active
    const input = context.createMediaStreamSource(stream)
    const node = context.createScriptProcessor(2048, 1, 1)
    processor = node
    await new Promise<void>((resolve, reject) => {
      let committed = ''
      let lastDisplayed = ''
      const publish = (words: string) => {
        if (words === lastDisplayed || signal.aborted) return
        lastDisplayed = words
        callbacks.text(words)
      }
      let finishing = false
      let timer: ReturnType<typeof setTimeout>
      const finish = (error?: Error) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve()
      }
      const abort = () => finish(new Error('cancelled'))
      signal.addEventListener('abort', abort, { once: true })
      active.on('partialresult', message => {
        if (message.event === 'partialresult' && message.result.partial) {
          publish([committed, message.result.partial].filter(Boolean).join(' '))
        }
      })
      active.on('result', message => {
        if (message.event !== 'result') return
        if (message.result.text) {
          committed = [committed, message.result.text].filter(Boolean).join(' ')
          publish(committed)
        }
        if (finishing) finish()
      })
      active.on('error', () => finish(new Error('recognition failed')))
      node.onaudioprocess = event => {
        if (!finishing && !signal.aborted) active.acceptWaveform(event.inputBuffer)
      }
      input.connect(node)
      node.connect(context.destination) // Silent output keeps processing active.
      const stop = () => {
        if (finishing) return
        finishing = true
        release()
        timer = setTimeout(() => finish(), 3000)
        active.retrieveFinalResult()
      }
      stream?.getAudioTracks()[0]?.addEventListener('ended', stop, { once: true })
      callbacks.listening(stop)
    })
  } finally {
    signal.removeEventListener('abort', release)
    release()
    recognizer?.remove()
    model?.terminate()
  }
}
