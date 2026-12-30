// Only call after /auth/v1/user has authenticated this exact bearer token.
// AAL is a signed JWT claim, not editable user metadata.
function hasAuthorizedSession(bearer: string, user: {id?: string; is_anonymous?: boolean; role?: string}): boolean {
  if (!user.id || user.is_anonymous === true || !bearer.startsWith('Bearer ')) return false
  try {
    const parts = bearer.slice(7).split('.')
    if (parts.length !== 3) return false
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return claims.sub === user.id && claims.role === 'authenticated' && (claims.aal === 'aal2' || (claims.aal === 'aal1' && user.id === '639e02e6-b227-4219-bee9-80fef0418b2a')) && claims.is_anonymous !== true
  } catch { return false }
}
type Req = { method?: string; headers: Record<string, string | undefined>; query?: Record<string, string | string[] | undefined>; body?: { id?: number; action?: string; pseudo?: string; before?: number; reported?: boolean; duration?: number; author?: string; body?: string } }
type Res = { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: unknown) => void } }

export default async function handler(req: Req, res: Res) {
  // Reuse a deployed function without changing existing moderation calls.
  // The photo handler independently verifies both member and admin identities.
  if (req.query?.feature === 'courrier-photo') {
    return handleCourrierPhoto(req, res)
  }
  if (req.method !== 'GET' && req.method !== 'PATCH' && req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.' })
  const url = process.env.VITE_SUPABASE_URL?.replace(/\/$/, '')
  const publicKey = process.env.VITE_SUPABASE_ANON_KEY
  if (req.headers['x-member-pseudonym'] === '1') {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('Vary', 'Authorization, x-member-pseudonym')
    if (!url || !publicKey) return res.status(503).json({ error: 'Configuration serveur incomplète.' })
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.' })
    const authorization = req.headers.authorization || ''
    if (!authorization.startsWith('Bearer ')) return res.status(401).json({ error: 'Connexion requise.' })
    try {
      const auth = await fetch(url + '/auth/v1/user', { headers: { apikey: publicKey, Authorization: authorization } })
      if (!auth.ok) return res.status(401).json({ error: 'Session expirée.' })
      const user = await auth.json() as { id?: string; role?: string; is_anonymous?: boolean; user_metadata?: Record<string, unknown> }
      if (user.id !== '9a845c2b-589b-4a22-ab88-f82f2ea103d3' || user.role !== 'authenticated' || user.is_anonymous === true) return res.status(403).json({ error: 'Fonction réservée.' })
      if (req.method === 'GET') return res.status(200).json({ allowed: true, pseudo: user.user_metadata?.pseudo })
      const pseudo = typeof req.body?.pseudo === 'string' ? req.body.pseudo.trim() : ''
      if (pseudo.length < 2 || pseudo.length > 40 || /[\r\n<>]/.test(pseudo)) return res.status(400).json({ error: 'Pseudonyme invalide (2 à 40 caractères).' })
      // Update only the authenticated member's own metadata, not a stale copy of all metadata.
      const response = await fetch(url + '/auth/v1/user', {
        method: 'PUT', cache: 'no-store',
        headers: { apikey: publicKey, Authorization: authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { pseudo } }),
      })
      if (!response.ok) return res.status(502).json({ error: 'Enregistrement impossible. Réessayez.' })
      const saved = await response.json() as { id?: string; user_metadata?: Record<string, unknown> }
      if (saved.id !== user.id || saved.user_metadata?.pseudo !== pseudo) return res.status(502).json({ error: 'Le nouveau pseudonyme n’a pas été confirmé. Réessayez.' })
      return res.status(200).json({ pseudo: saved.user_metadata.pseudo })
    } catch (error) {
      console.error('Personal pseudonym update failed', error)
      return res.status(500).json({ error: 'Service momentanément indisponible.' })
    }
  }
  return res.status(410).json({ error:'Actualisez cette page.' })
}

type PhotoRequest = { method?: string; headers: Record<string, string | undefined>; query?: Record<string, string | string[] | undefined>; body?: Record<string, unknown> }
type PhotoResponse = { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: unknown) => void } }

const maxInput = 2 * 1024 * 1024
const maxOutput = 350 * 1024
const supportedFormats = new Set(['jpeg', 'png', 'webp'])
// Existing storage labels from src/data/categories.ts. Keep this handler
// self-contained for Vercel's Node runtime loader.


export async function sanitizeCourrierPhoto(photo: unknown): Promise<Buffer | null> {
  if (typeof photo !== 'string' || !photo || photo.length > 4 * Math.ceil(maxInput / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) return null
  const source = Buffer.from(photo, 'base64')
  if (source.length > maxInput || source.toString('base64') !== photo) return null
  const knownHeader = (source.length > 3 && source[0] === 255 && source[1] === 216 && source[2] === 255)
    || source.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    || (source.toString('ascii', 0, 4) === 'RIFF' && source.toString('ascii', 8, 12) === 'WEBP')
  if (!knownHeader) return null
  try {
    const { default: sharp } = await import('sharp')
    const pipeline = sharp(source, { limitInputPixels: 24_000_000, failOn: 'warning' })
    const meta = await pipeline.metadata()
    if (!supportedFormats.has(meta.format ?? '') || (meta.pages ?? 1) !== 1) return null
    const output = await pipeline.rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 76 }).toBuffer()
    return output.length <= maxOutput ? output : null
  } catch { return null }
}

export function courrierPhotosEnabledForServer() {
  const flag = process.env.COURRIER_PHOTOS_ENABLED
  return flag === 'true' || (flag === undefined && process.env.VERCEL_ENV === 'production')
}

export async function handleCourrierPhoto(req: PhotoRequest, res: PhotoResponse) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('Vary', 'Authorization')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  const respond = (status: number, error: string) => res.status(status).json({ error })
  const notFound = () => respond(404, 'Photo indisponible.')
  if (req.method === 'POST') return respond(503, 'L’ajout de nouvelles photos est temporairement suspendu.')
  if (!courrierPhotosEnabledForServer()) return notFound()
  const url = process.env.VITE_SUPABASE_URL?.replace(/\/$/, '')
  const publicKey = process.env.VITE_SUPABASE_ANON_KEY
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !publicKey || !secret) return respond(503, 'Service photo indisponible.')
  const authorization = req.headers.authorization || ''
  if (!authorization.startsWith('Bearer ')) return respond(401, 'Connexion requise.')
  if (!['POST', 'GET', 'PATCH'].includes(req.method || '')) return respond(405, 'Méthode non autorisée.')
  const json = { apikey: secret, Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }
  const member = { apikey: publicKey, Authorization: authorization }
  try {
    const auth = await fetch(url + '/auth/v1/user', { headers: member })
    if (!auth.ok) return respond(401, 'Session expirée.')
    const user = await auth.json()
    if (!user.id || user.role !== 'authenticated' || user.is_anonymous === true) return respond(401, 'Connexion requise.')
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase()
    const admin = user.app_metadata?.role === 'admin' || user.app_metadata?.is_admin === true ||
      (!!adminEmail && String(user.email || '').trim().toLowerCase() === adminEmail)
    const raw = req.query?.id
    const id = typeof raw === 'string' && /^[1-9][0-9]{0,15}$/.test(raw) ? Number(raw) : 0
    if (!id || !Number.isSafeInteger(id)) return notFound()
    const adminMode = req.query?.admin === '1'
    if (adminMode && (!admin || !hasAuthorizedSession(authorization,user))) return respond(403, 'Accès réservé à la modération.')
    if (req.method === 'PATCH') {
      if (!adminMode || !admin) return respond(403, 'Accès réservé à la modération.')
      const action = req.body?.action
      if (action !== 'approve' && action !== 'remove') return respond(400, 'Action photo non reconnue.')
      const result = await fetch(url + '/rest/v1/rpc/cdc_moderate_courrier_photo', {
        method: 'POST', headers: json, body: JSON.stringify({ p_id: id, p_action: action }),
      })
      if (!result.ok) return respond(502, 'La modification de la photo a échoué.')
      return await result.json() === true ? res.status(200).json({ ok: true }) : notFound()
    }
    // Require the same member read access as the public full-letter view, not
    // mere knowledge of an id. Recheck publication atomically in the RPC too.
    if (!adminMode) {
      const visible = await fetch(url + '/rest/v1/courriers?select=id&id=eq.' + id + '&valide=eq.true&statut=eq.valide', { headers: member })
      if (!visible.ok || (await visible.json()).length !== 1) return notFound()
    }
    const result = await fetch(url + '/rest/v1/rpc/cdc_read_courrier_photo', {
      method: 'POST', headers: json, body: JSON.stringify({ p_id: id, p_admin: adminMode }),
    })
    if (!result.ok) return respond(502, 'Lecture de la photo indisponible.')
    const photo = await result.json()
    return photo?.image ? res.status(200).json(photo) : notFound()
  } catch { return respond(502, 'Service photo momentanément indisponible.') }
}
