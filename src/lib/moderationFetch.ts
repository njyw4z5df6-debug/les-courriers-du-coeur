export function moderationFetch(token:string,action:string,data:Record<string,unknown>={}) {
  const url=import.meta.env.VITE_SUPABASE_URL
  const key=import.meta.env.VITE_SUPABASE_ANON_KEY
  return fetch(url+'/rest/v1/rpc/cdc_moderation',{
    method:'POST',cache:'no-store',signal:AbortSignal.timeout(10000),
    headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:action,p_data:data})
  })
}
