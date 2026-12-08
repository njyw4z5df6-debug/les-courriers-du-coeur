// Ciphertext-only transport, not yet connected to the editor.
// Use with a verified session and isolated staging database until full recipe passes.
export type RemoteRow = {user_id:string;journal_id:string;record_id:string;revision:number;envelope:string}
export class RemoteConflict extends Error {}
export class RemoteUnavailable extends Error {}
export function journalRemote(config:{url:string;anonKey:string;accessToken:string;userId:string;journalId:string;request?:typeof fetch}) {
  // Never send an authenticated bearer token to an insecure or ambiguous endpoint.
  const base = new URL(config.url)
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || (base.pathname !== '/' && base.pathname !== '')) {
    throw new RemoteUnavailable('Invalid secure backend URL')
  }
  if (!config.accessToken || !config.anonKey || !config.userId || !config.journalId) {
    throw new RemoteUnavailable('Missing authenticated transport configuration')
  }
  const request=config.request ?? fetch
  const endpoint=base.origin+'/rest/v1/journal_envelopes'
  const headers={apikey:config.anonKey,Authorization:'Bearer '+config.accessToken,'Content-Type':'application/json',Prefer:'return=representation'}
  const query=(recordId?:string,revision?:number)=>{
    const params=new URLSearchParams({user_id:'eq.'+config.userId,journal_id:'eq.'+config.journalId,select:'user_id,journal_id,record_id,revision,envelope'})
    if(recordId) params.set('record_id','eq.'+recordId)
    if(revision!==undefined)params.set('revision','eq.'+revision)
    return endpoint+'?'+params
  }
  const check=(row:RemoteRow,recordId?:string,revision?:number)=>{
    if(row.user_id!==config.userId||row.journal_id!==config.journalId||typeof row.envelope!=='string'||!Number.isSafeInteger(row.revision)||row.revision<1||(recordId&&row.record_id!==recordId)||(revision!==undefined&&row.revision!==revision))throw new RemoteUnavailable('Unexpected response')
    return row
  }
  async function rows(response:Response) {
    if(response.status===409)throw new RemoteConflict('Concurrent version')
    if(!response.ok)throw new RemoteUnavailable('Remote request failed')
    const result:unknown=await response.json()
    if(!Array.isArray(result))throw new RemoteUnavailable('Unexpected response')
    return result as RemoteRow[]
  }
  return {
    async list(){return (await rows(await request(query(),{headers,cache:'no-store'}))).map(row=>check(row))},
    async put(recordId:string,expectedRevision:number,envelope:{iv:string;ciphertext:string}){
      if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(recordId))throw new Error('Invalid revision or record id')
      // Only accept the two defined ciphertext fields, never arbitrary draft objects.
      if(typeof envelope.iv!=='string'||typeof envelope.ciphertext!=='string'||!(/^[A-Za-z0-9+/]{16}$/.test(envelope.iv))||!(/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.ciphertext)))throw new Error('Invalid ciphertext')
      const serialized=JSON.stringify({iv:envelope.iv,ciphertext:envelope.ciphertext})
      if(serialized.length>300000)throw new Error('Envelope too large')
      const insert=expectedRevision===0
      const body=insert?{user_id:config.userId,journal_id:config.journalId,record_id:recordId,envelope:serialized}:{revision:expectedRevision+1,envelope:serialized}
      const result=await rows(await request(insert?endpoint:query(recordId,expectedRevision),{method:insert?'POST':'PATCH',headers,body:JSON.stringify(body),cache:'no-store'}))
      if(result.length!==1)throw new RemoteConflict('Concurrent version or denied access')
      return check(result[0],recordId,expectedRevision+1)
    }
  }
}
