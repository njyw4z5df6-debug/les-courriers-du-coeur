export const maxVoiceBytes = 524288
export const maxVoiceMs = 30000
export const voiceTypes = ['audio/mp4', 'audio/webm', 'audio/ogg'] as const
export type VoiceMime = typeof voiceTypes[number]
export function voiceMime(value: string): VoiceMime | null {
  const base = value.split(';')[0].trim().toLowerCase()
  return voiceTypes.find(type => type === base) ?? null
}
export function encodeVoice(bytes: Uint8Array): string {
  if (!bytes.length || bytes.length > maxVoiceBytes) throw new Error('Le message vocal est trop volumineux.')
  let text = ''
  for (let offset=0;offset<bytes.length;offset+=8192) text += String.fromCharCode(...bytes.subarray(offset,offset+8192))
  return btoa(text)
}
export function decodeVoice(encoded: string, mime: string): Blob {
  const type = voiceMime(mime)
  if (!type || mime !== type || encoded.length>699052 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Message vocal invalide.')
  const raw = atob(encoded)
  if (!raw.length || raw.length>maxVoiceBytes) throw new Error('Message vocal invalide.')
  const bytes = Uint8Array.from(raw,c=>c.charCodeAt(0))
  const prefix=Array.from(bytes.subarray(0,8))
  const magic = type === 'audio/mp4' ? [102,116,121,112].every((v,i)=>prefix[i+4]===v)
    : (type==='audio/webm'?[26,69,223,163]:[79,103,103,83]).every((v,i)=>prefix[i]===v)
  if (bytes.length<8 || !magic) throw new Error('Message vocal invalide.')
  return new Blob([bytes],{type})
}

/** Try explicitly supported audio formats, then the browser's own default. Safari
 * can reject a bitrate or MIME option even when isTypeSupported reports true. */
export function startHeartRecorder(stream: MediaStream, configure: (recorder: MediaRecorder) => void, Recorder: typeof MediaRecorder = MediaRecorder): MediaRecorder {
  const options: MediaRecorderOptions[] = []
  const types = [...voiceTypes, 'audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus']
  for (const mimeType of types) {
    if (typeof Recorder.isTypeSupported === 'function' && !Recorder.isTypeSupported(mimeType)) continue
    options.push({mimeType, audioBitsPerSecond:64000}, {mimeType})
  }
  options.push({audioBitsPerSecond:64000}, {})
  for (const option of options) {
    let candidate: MediaRecorder | undefined
    try {
      candidate = new Recorder(stream, option)
      configure(candidate)
      // Let the browser finalize a single complete audio file on stop.
      candidate.start()
      return candidate
    } catch {
      if (candidate) {
        candidate.ondataavailable=null; candidate.onstop=null; candidate.onerror=null
        if (candidate.state !== 'inactive') try { candidate.stop() } catch { /* already stopped */ }
      }
    }
  }
  throw new Error('Impossible de démarrer l’enregistreur audio. Essayez dans Safari, après avoir autorisé le micro.')
}

export function voiceCaptureError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'Le micro est bloqué. Ouvrez le site dans Safari, puis autorisez le micro dans les réglages de ce site.'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Aucun microphone disponible sur cet appareil.'
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') return 'Le micro est occupé ou inaccessible. Fermez les autres applications utilisant le micro, puis réessayez.'
  return error instanceof Error ? error.message : 'Micro indisponible. Réessayez dans Safari.'
}
