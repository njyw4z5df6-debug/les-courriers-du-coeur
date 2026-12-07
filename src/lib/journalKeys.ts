// Cryptographic building block for future server synchronization.
// Version 2 uses one random vault key; passwords/recovery codes only wrap it.
const enc = new TextEncoder()
const dec = new TextDecoder()
const rounds = 600_000
const contextBytes = (context: string, purpose: string) => enc.encode(JSON.stringify(['lcdc-v2', context, purpose]))
const encode = (bytes: Uint8Array) => {
  let binary = ''
  for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(binary)
}
const decode = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0))
type Sealed = {iv:string; ciphertext:string}
export type WrappedVault = {version:2; salt:string; password:Sealed; recovery:Sealed}
async function passwordKey(phrase:string, salt:Uint8Array<ArrayBuffer>) {
  if(phrase.length<16) throw new Error('Secret too short')
  const base=await crypto.subtle.importKey('raw',enc.encode(phrase),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:rounds,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function rawKey(bytes:Uint8Array<ArrayBuffer>) {
  if(bytes.length!==32) throw new Error('Invalid key length')
  return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt'])
}
async function seal(key:CryptoKey,value:Uint8Array<ArrayBuffer>,context:string,purpose:string):Promise<Sealed> {
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:contextBytes(context,purpose)},key,value)
  return {iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))}
}
async function open(key:CryptoKey,envelope:Sealed,context:string,purpose:string) {
  const iv=decode(envelope.iv), ciphertext=decode(envelope.ciphertext)
  if(iv.length!==12||ciphertext.length<16||ciphertext.length>300_000)throw new Error('Invalid envelope')
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:contextBytes(context,purpose)},key,ciphertext))
}
export async function createVaultKeys(phrase:string,context:string) {
  const salt=crypto.getRandomValues(new Uint8Array(16))
  const raw=crypto.getRandomValues(new Uint8Array(32))
  const recovery=crypto.getRandomValues(new Uint8Array(32))
  try {
    const password=await seal(await passwordKey(phrase,salt),raw,context,'password-wrap')
    const recover=await seal(await rawKey(recovery),raw,context,'recovery-wrap')
    const header:WrappedVault={version:2,salt:encode(salt),password,recovery:recover}
    return {header,key:await rawKey(raw),recoveryCode:encode(recovery)}
  } finally {raw.fill(0);recovery.fill(0)}
}
export async function unlockVaultKeys(header:WrappedVault,phraseOrRecovery:string,context:string,mode:'password'|'recovery'='password') {
  if(header.version!==2)throw new Error('Unsupported format')
  const salt=decode(header.salt)
  if(salt.length!==16)throw new Error('Invalid salt')
  const key=mode==='password'?await passwordKey(phraseOrRecovery,salt):await rawKey(decode(phraseOrRecovery))
  const raw=await open(key,header[mode],context,mode+'-wrap')
  try{return await rawKey(raw)}finally{raw.fill(0)}
}
export async function sealRecord(key:CryptoKey,value:unknown,context:string,recordId:string,revision:number) {
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error('Invalid revision')
  return seal(key,enc.encode(JSON.stringify(value)),context,JSON.stringify([recordId,revision]))
}
export async function openRecord(key:CryptoKey,value:Sealed,context:string,recordId:string,revision:number):Promise<unknown> {
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error('Invalid revision')
  return JSON.parse(dec.decode(await open(key,value,context,JSON.stringify([recordId,revision]))))
}
