// Three-way merge for encrypted transport. Values are only handled in the
// unlocked editor. Conflicts are explicit and neither side is discarded.
// A null value is a tombstone (not a request to delete the remote row).
import { readDraft, type JournalDraft } from './journalVault.ts'

type Value = string | number | number[] | null
type Conflict = {field:string;base:Value;local:Value;remote:Value}
const equal=(a:Value,b:Value)=>JSON.stringify(a)===JSON.stringify(b)
const state=(draft:JournalDraft):Record<string,Value>=>({
  ...readDraft(draft).answers,'$day':draft.day,'$completed':[...draft.completed].sort((a,b)=>a-b)
})
export function mergeJournalDraft(base:JournalDraft,local:JournalDraft,remote:JournalDraft) {
  const b=state(base),l=state(local),r=state(remote)
  const fields=new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])
  const result:Record<string,Value>={}
  const conflicts:Conflict[]=[]
  for(const field of fields){
    const bv=b[field]??null,lv=l[field]??null,rv=r[field]??null
    if(equal(lv,rv)||equal(bv,rv)){result[field]=lv;continue}
    if(equal(bv,lv)){result[field]=rv;continue}
    // Navigation is not an answer, both devices can safely keep their own
    // selected day. A separate progress merge remains explicit.
    if(field==='$day'){result[field]=lv;continue}
    if(field==='$completed'){
      const baseDays=new Set(bv as number[]),localDays=new Set(lv as number[]),remoteDays=new Set(rv as number[])
      result[field]=Array.from({length:21},(_,i)=>i).filter(day=>{
        const before=baseDays.has(day),onLocal=localDays.has(day),onRemote=remoteDays.has(day)
        return onLocal===before?onRemote:onLocal
      })
      continue
    }
    conflicts.push({field,base:bv,local:lv,remote:rv})
    result[field]=lv
  }
  const draft=readDraft({schema:2,day:result.$day,completed:result.$completed,
    answers:Object.fromEntries(Object.entries(result).filter(([field,value])=>!field.startsWith('$')&&value!==null))})
  // Callers must encrypt both alternatives before persisting and not upload
  // the merged draft until the user has explicitly resolved every conflict.
  return {draft,conflicts}
}
