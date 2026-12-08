// Header transport, candidate only. An existing remote key must never be
// replaced on first-open races; callers must unlock that key instead.
import { parseWrappedVault, type WrappedVault } from './journalKeys.ts'
import { RemoteConflict, RemoteUnavailable } from './journalRemote.ts'
export function journalRemoteHeader(config:{url:string;anonKey:string;accessToken:string;userId:string;journalId:string;request?:typeof fetch}) {
  const endpoint=config.url.replace(/\/$/,'')+'/rest/v1/journal_vault_headers'
  const query=new URLSearchParams({user_id:'eq.'+config.userId,journal_id:'eq.'+config.journalId,select:'user_id,journal_id,header'})
  const headers={apikey:config.anonKey,Authorization:'Bearer '+config.accessToken,'Content-Type':'application/json',Prefer:'return=representation'}
  const request=config.request??fetch
  async function read(response:Response) {
    if(response.status===409)throw new RemoteConflict('Vault already exists')
    if(!response.ok)throw new RemoteUnavailable('Header unavailable')
    const rows:unknown=await response.json()
    if(!Array.isArray(rows)||rows.length>1)throw new RemoteUnavailable('Unexpected header response')
    if(rows.length===0)return null
    const row=rows[0]
    if(row.user_id!==config.userId||row.journal_id!==config.journalId)throw new RemoteUnavailable('Wrong owner')
    return parseWrappedVault(row.header)
  }
  return {
    async get(){return read(await request(endpoint+'?'+query,{headers,cache:'no-store'}))},
    async create(header:WrappedVault) {
      const result=await read(await request(endpoint,{method:'POST',headers,cache:'no-store',body:JSON.stringify({
        user_id:config.userId,journal_id:config.journalId,header:parseWrappedVault(header)
      })}))
      if(!result)throw new RemoteUnavailable('Header not confirmed')
      return result
    }
  }
}
