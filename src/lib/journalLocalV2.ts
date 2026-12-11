// Local recovery vault. A single phrase derivation on unlock; only changed
// fields are encrypted on save. No plaintext or secret is persisted.
import { createVaultKeys, unlockVaultKeys, openRecord, sealRecord, parseWrappedVault, type WrappedVault } from './journalKeys.ts'
import { decodeDraft, emptyDraft, readDraft, VaultConflict, type JournalDraft } from './journalVault.ts'

type RecordValue = Awaited<ReturnType<typeof sealRecord>> & {revision:number}
export type LocalVault = {version:2;header:WrappedVault;records:Record<string,RecordValue>}
const contextFor = (storageKey:string) => storageKey+'/ruminations-v1'
const fields = (draft:JournalDraft):Record<string,string|number|number[]> => ({
  ...draft.answers, '$completed':draft.completed, '$day':draft.day
})
export function parseLocalVault(raw:string):LocalVault {
  const value=JSON.parse(raw)
  if(value?.version!==2 || value.header?.version!==2 || !value.records || typeof value.records!=='object' || Array.isArray(value.records) || Object.keys(value.records).length>200) throw new Error('Invalid vault')
  return {...value,header:parseWrappedVault(value.header)}
}
export async function readLocalVault(vault:LocalVault,key:CryptoKey,storageKey:string):Promise<JournalDraft> {
  const draft=emptyDraft()
  for(const [id,record] of Object.entries(vault.records)) {
    const value=await openRecord(key,record,contextFor(storageKey),id,record.revision)
    if(id==='$day') draft.day=value as number
    else if(id==='$completed') draft.completed=value as number[]
    else Object.defineProperty(draft.answers,id,{value,enumerable:true,writable:true,configurable:true})
  }
  return readDraft(draft)
}
export async function updateLocalVault(vault:LocalVault,key:CryptoKey,storageKey:string,before:JournalDraft,after:JournalDraft):Promise<LocalVault> {
  const previous=fields(readDraft(before)), next=fields(readDraft(after))
  const records={...vault.records}
  for(const id of Object.keys(records)) if(!Object.hasOwn(next,id)) delete records[id]
  await Promise.all(Object.entries(next).map(async ([id,value])=>{
    if(records[id] && JSON.stringify(previous[id])===JSON.stringify(value)) return
    const revision=(records[id]?.revision??0)+1
    records[id]={revision,...await sealRecord(key,value,contextFor(storageKey),id,revision)}
  }))
  return {...vault,records}
}
export async function openOrCreateLocalVault(raw:string|null,secret:string,storageKey:string,mode:'password'|'recovery'='password') {
  if(raw && JSON.parse(raw).version===2) {
    const vault=parseLocalVault(raw)
    const key=await unlockVaultKeys(vault.header,secret,contextFor(storageKey),mode)
    return {vault,key,draft:await readLocalVault(vault,key,storageKey),recoveryCode:null}
  }
  if(mode==='recovery') throw new Error('Recovery unavailable for legacy vault')
  const draft=raw?await decodeDraft(raw,secret,storageKey):emptyDraft()
  const {header,key,recoveryCode}=await createVaultKeys(secret,contextFor(storageKey))
  const vault=await updateLocalVault({version:2,header,records:{}},key,storageKey,emptyDraft(),draft)
  return {vault,key,draft,recoveryCode}
}
export async function commitLocalVault(storageKey:string,expected:string|null,vault:LocalVault,isCurrent:()=>boolean,
  storage:Pick<Storage,'getItem'|'setItem'>=localStorage,locks:Pick<LockManager,'request'>=navigator.locks) {
  if(!locks) throw new Error('Browser lock unavailable')
  const raw=JSON.stringify(vault)
  return locks.request(storageKey,()=>{
    if(!isCurrent()) throw new Error('Session changed')
    if(storage.getItem(storageKey)!==expected) throw new VaultConflict('Concurrent change')
    storage.setItem(storageKey,raw)
    return raw
  })
}
