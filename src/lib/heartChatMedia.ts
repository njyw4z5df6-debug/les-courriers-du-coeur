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
