// Journal passphrase is independent of account credentials and never sent to the server.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const ITERATIONS = 600000
export type EncryptedJournal = { version: 1; salt: number[]; iv: number[]; ciphertext: number[] }
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2', salt, iterations:ITERATIONS, hash:'SHA-256'}, material, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt'])
}
export async function encryptJournal(value: unknown, passphrase: string, context: string): Promise<EncryptedJournal> {
  if (passphrase.length < 16) throw new Error('Choisissez une phrase secrète de 16 caractères minimum.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(passphrase,salt)
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(context)},key,encoder.encode(JSON.stringify(value)))
  return {version:1,salt:Array.from(salt),iv:Array.from(iv),ciphertext:Array.from(new Uint8Array(encrypted))}
}
export async function decryptJournal(value: EncryptedJournal, passphrase: string, context: string): Promise<unknown> {
  const bytes = (input: unknown, min: number, max: number): input is number[] => Array.isArray(input) && input.length >= min && input.length <= max && input.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
  if(!value || value.version!==1 || !bytes(value.salt,16,16) || !bytes(value.iv,12,12) || !bytes(value.ciphertext,16,4_000_000)) throw new Error('Format non reconnu')
  const key = await derive(passphrase,new Uint8Array(value.salt))
  const clear = await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(value.iv),additionalData:encoder.encode(context)},key,new Uint8Array(value.ciphertext))
  return JSON.parse(decoder.decode(clear))
}
