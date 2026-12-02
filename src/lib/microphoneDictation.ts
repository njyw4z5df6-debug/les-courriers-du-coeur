const recordingLimitMs = 25_000
const transcriptionLimitMs = 90_000

type SpeechResponse = { ready: true } | { text: string } | { error: true }

export async function recordDictation(signal: AbortSignal, onStart: (stop: () => void) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const release = () => stream.getTracks().forEach(track => track.stop())

  try {
    signal.throwIfAborted()
    const recorder = new MediaRecorder(stream)
    const audio: Blob[] = []
    return await new Promise<Blob>((resolve, reject) => {
      const stop = () => {
        if (recorder.state === 'recording') recorder.stop()
        release()
      }
      const timer = window.setTimeout(stop, recordingLimitMs)
      const cleanup = () => {
        window.clearTimeout(timer)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        cleanup()
        stop()
        reject(signal.reason)
      }
      recorder.ondataavailable = ({ data }) => { if (data.size) audio.push(data) }
      recorder.onstop = () => {
        cleanup()
        resolve(new Blob(audio, { type: recorder.mimeType }))
      }
      recorder.onerror = () => {
        cleanup()
        reject(new Error('Microphone recording failed'))
      }
      signal.addEventListener('abort', abort, { once: true })
      try {
        recorder.start()
        onStart(stop)
      } catch (error) {
        cleanup()
        reject(error)
      }
    })
  } finally {
    release()
  }
}

export async function transcribeDictation(recording: Blob, signal: AbortSignal, onReady: () => void) {
  if (!recording.size) return ''
  const context = new OfflineAudioContext(1, 1, 16_000)
  const decoded = await context.decodeAudioData(await recording.arrayBuffer())
  signal.throwIfAborted()
  const samples = new Float32Array(decoded.length)
  decoded.copyFromChannel(samples, 0)
  // Very short or silent recordings can make the model invent words.
  if (samples.length < 4_000 || !samples.some(sample => Math.abs(sample) > 0.008)) return ''

  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL('./transcribeSpeech.worker.ts', import.meta.url), { type: 'module' })
    const timer = window.setTimeout(() => fail(new Error('Speech transcription timed out')), transcriptionLimitMs)
    const cleanup = () => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const fail = (error: unknown) => {
      cleanup()
      reject(error)
    }
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }: MessageEvent<SpeechResponse>) => {
      if ('ready' in data) {
        onReady()
      } else if ('text' in data) {
        cleanup()
        resolve(data.text)
      } else {
        fail(new Error('Speech transcription failed'))
      }
    }
    worker.onerror = () => fail(new Error('Speech transcription worker failed'))
    worker.postMessage(samples, [samples.buffer])
  })
}
