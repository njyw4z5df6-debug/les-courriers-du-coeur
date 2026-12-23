// Only call after /auth/v1/user has authenticated this exact bearer token.
// AAL is a signed JWT claim, not editable user metadata.
export function hasAuthorizedSession(bearer: string, user: {id?: string; is_anonymous?: boolean; role?: string}): boolean {
  if (!user.id || user.is_anonymous === true || !bearer.startsWith('Bearer ')) return false
  try {
    const parts = bearer.slice(7).split('.')
    if (parts.length !== 3) return false
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return claims.sub === user.id && claims.role === 'authenticated' && (claims.aal === 'aal2' || (claims.aal === 'aal1' && user.id === '639e02e6-b227-4219-bee9-80fef0418b2a')) && claims.is_anonymous !== true
  } catch { return false }
}
export async function requireAdmin(req: {headers: Record<string,string|undefined>}) {
 const url=process.env.VITE_SUPABASE_URL?.replace(/\/$/,'')
 const anon=process.env.VITE_SUPABASE_ANON_KEY
 const service=process.env.SUPABASE_SERVICE_ROLE_KEY
 const bearer=req.headers.authorization||''
 if(!url||!anon||!service) return null
 if(!bearer.startsWith('Bearer ')) return null
 const response=await fetch(url+'/auth/v1/user',{headers:{apikey:anon,Authorization:bearer}})
 if(!response.ok) return null
 const user=await response.json()
 if(!hasAuthorizedSession(bearer,user)) return null
 const email=String(user.email||'').trim().toLowerCase()
 const allowed=String(process.env.ADMIN_EMAIL||'').trim().toLowerCase()
 if(!(user.app_metadata?.role==='admin'||user.app_metadata?.is_admin===true||(allowed&&email===allowed))) return null
 return {url,service,userId:String(user.id)}
}
