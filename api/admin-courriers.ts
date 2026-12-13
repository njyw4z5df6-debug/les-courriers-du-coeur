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
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !publicKey || !key) return res.status(503).json({ error: 'Configuration serveur incomplète.' })
  if (req.headers['x-member-pseudonym'] === '1') {
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.' })
    const authorization = req.headers.authorization || ''
    if (!authorization.startsWith('Bearer ')) return res.status(401).json({ error: 'Connexion requise.' })
    try {
      const auth = await fetch(url + '/auth/v1/user', { headers: { apikey: publicKey, Authorization: authorization } })
      if (!auth.ok) return res.status(401).json({ error: 'Session expirée.' })
      const user = await auth.json() as { id?: string; user_metadata?: Record<string, unknown> }
      if (user.id !== '9a845c2b-589b-4a22-ab88-f82f2ea103d3') return res.status(403).json({ error: 'Fonction réservée.' })
      if (req.method === 'GET') return res.status(200).json({ allowed: true })
      const pseudo = typeof req.body?.pseudo === 'string' ? req.body.pseudo.trim() : ''
      if (pseudo.length < 2 || pseudo.length > 40 || /[\r\n<>]/.test(pseudo)) return res.status(400).json({ error: 'Pseudonyme invalide (2 à 40 caractères).' })
      const response = await fetch(url + '/auth/v1/admin/users/' + encodeURIComponent(user.id), {
        method: 'PUT',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_metadata: { ...user.user_metadata, pseudo } }),
      })
      if (!response.ok) return res.status(502).json({ error: 'Enregistrement impossible.' })
      return res.status(200).json({ pseudo })
    } catch (error) {
      console.error('Personal pseudonym update failed', error)
      return res.status(500).json({ error: 'Service momentanément indisponible.' })
    }
  }
  if (req.method === 'POST' && req.headers['x-cafe-moderation'] !== '1') {
    return res.status(405).json({ error: 'Méthode non autorisée.' })
  }
  if (req.method === 'GET' && req.headers['x-public-previews'] === '1') {
    try {
      const response = await fetch(url + '/rest/v1/courriers?select=id,created_at,pseudo,categorie,message,avatar&valide=eq.true&statut=eq.valide&order=created_at.desc&limit=100', {
        headers: { apikey: key, Authorization: 'Bearer ' + key },
      })
      if (!response.ok) throw new Error('Public previews query failed: ' + response.status)
      const rows = await response.json() as Array<{ id: number; created_at: string; pseudo: string; categorie: string; message: string; avatar?: string }>
      const courriers = rows.map(({ id, created_at, pseudo, categorie, message, avatar }) => ({
        id, created_at, pseudo, categorie, avatar,
        message: String(message || '').slice(0, 260),
      }))
      return res.status(200).json({ courriers })
    } catch (error) {
      console.error('Public letter previews failed', error)
      return res.status(502).json({ error: 'Aperçus momentanément indisponibles.' })
    }
  }
  const authorization = req.headers.authorization || ''
  if (!authorization.startsWith('Bearer ')) return res.status(401).json({ error: 'Connexion administrateur requise.' })
  try {
    const auth = await fetch(url + '/auth/v1/user', {
      headers: { apikey: publicKey, Authorization: authorization },
    })
    if (!auth.ok) return res.status(401).json({ error: 'Session expirée. Reconnectez-vous.' })
    const user = await auth.json()
    const email = String(user.email || '').trim().toLowerCase()
    const allowedEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase()
    const privileged = user.app_metadata?.role === 'admin' || user.app_metadata?.is_admin === true
    if (!(privileged || (allowedEmail && email === allowedEmail))) {
      return res.status(403).json({ error: 'Accès réservé à l’administration.' })
    }
    if (req.method === 'POST') {
      const { action, id, before, reported, duration, author, body } = req.body || {}
      const listing = ['list', 'list_pending', 'counts', 'list_suspended', 'list_history'].includes(action ?? '')
      if ((!listing && !['hide', 'restore', 'suspend', 'resume', 'resolve', 'approve', 'reject', 'reply'].includes(action ?? ''))
          || (!listing && !(action === 'resume' && typeof author === 'string' && /^[0-9a-f-]{36}$/i.test(author)) && (!Number.isSafeInteger(id) || Number(id) < 1))
          || (before !== undefined && (!Number.isSafeInteger(before) || before < 1))) {
        return res.status(400).json({ error: 'Action du Café invalide.' })
      }
      const result = await fetch(url + '/rest/v1/rpc/cafe_admin', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, data: { id, before, reported, duration, author: action === 'resume' ? author : undefined, body } }),
      })
      if (!result.ok) {
        const detail = await result.json().catch(() => null)
        if (detail?.code === '22023' && typeof detail.message === 'string') {
          return res.status(409).json({ error: detail.message })
        }
        return res.status(502).json({ error: 'La gestion du Café est indisponible.' })
      }
      return res.status(200).json(await result.json())
    }
    if (req.method === 'PATCH') {
      const id = Number(req.body?.id)
      const action = req.body?.action
      if (!Number.isSafeInteger(id) || id <= 0 || (action !== 'valide' && action !== 'refuse')) {
        return res.status(400).json({ error: 'Courrier ou action invalide.' })
      }
      const update = await fetch(url + '/rest/v1/courriers?id=eq.' + id + '&statut=eq.en_attente&select=id,statut,valide', {
        method: 'PATCH',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ statut: action, valide: action === 'valide' }),
      })
      if (!update.ok) {
        console.error('Admin moderation update failed', update.status, await update.text())
        return res.status(502).json({ error: 'La modification du courrier a échoué.' })
      }
      const rows = await update.json() as Array<{ id: number; statut: string; valide: boolean }>
      if (rows.length !== 1) return res.status(409).json({ error: 'Courrier introuvable ou déjà traité. Actualisez la liste.' })
      return res.status(200).json({ courrier: rows[0] })
    }
    const response = await fetch(
      url + '/rest/v1/courriers?select=id,created_at,pseudo,categorie,message,valide,statut&order=created_at.desc&limit=1000',
      { headers: { apikey: key, Authorization: 'Bearer ' + key } },
    )
    if (!response.ok) throw new Error('Supabase: ' + response.status)
    const courriers = await response.json() as Array<{ id: number }>
    if (courriers.length && courrierPhotosEnabledForServer()) {
      // The moderation list only receives availability, never image bytes.
      // Failing to load photo indicators must not block moderation of text.
      const photoRows = await fetch(url + '/rest/v1/cdc_courrier_photos?select=courrier_id&order=courrier_id.desc&limit=1000', {
        headers: { apikey: key, Authorization: 'Bearer ' + key },
      }).then(async (result) => result.ok ? await result.json() as Array<{ courrier_id: number }> : []).catch(() => [])
      const withPhoto = new Set(photoRows.map(({ courrier_id }) => courrier_id))
      return res.status(200).json({ courriers: courriers.map((courrier) => ({ ...courrier, photo_jointe: withPhoto.has(courrier.id) })) })
    }
    return res.status(200).json({ courriers })
  } catch (error) {
    console.error('Admin letters retrieval failed', error)
    return res.status(500).json({ error: 'Impossible de récupérer les courriers pour le moment.' })
  }
}

type PhotoRequest = { method?: string; headers: Record<string, string | undefined>; query?: Record<string, string | string[] | undefined>; body?: Record<string, unknown> }
type PhotoResponse = { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: unknown) => void } }

const maxInput = 2 * 1024 * 1024
const maxOutput = 350 * 1024
const supportedFormats = new Set(['jpeg', 'png', 'webp'])
// Existing storage labels from src/data/categories.ts. Keep this handler
// self-contained for Vercel's Node runtime loader.
const storageCategories = new Set([
  'Addictions', 'Famille', 'Idées noires & détresse psychologique', 'Parentalité à distance', 'Deuil', 'Violences',
  'Anxiété / Dépression', 'Travail / Burn-out', 'Projets de vie (expatriation)', 'Conflits familiaux / Séparation conjugale',
  'Solitude & Isolement', 'Amour & Relations de couple', 'Enfance & Blessures du passé', 'Confiance & Estime de soi', 'Reconstruction & Résilience',
])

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
    if (req.method === 'POST') {
      const body = req.body || {}
      const message = typeof body.message === 'string' ? body.message.trim() : ''
      const categorie = typeof body.categorie === 'string' ? body.categorie : ''
      const pseudo = typeof user.user_metadata?.pseudo === 'string' ? user.user_metadata.pseudo.trim() : ''
      const avatar = typeof user.user_metadata?.avatar === 'string' ? user.user_metadata.avatar : 'fleur'
      if (!message || message.length > 5000 || !storageCategories.has(categorie) || !pseudo || pseudo.length > 80) {
        return respond(400, 'Vérifiez votre pseudonyme, la catégorie et le texte du courrier.')
      }
      const photo = await sanitizeCourrierPhoto(body.photo)
      if (!photo) return respond(400, 'Photo non prise en charge : utilisez une image JPG, PNG ou WebP de 2 Mo maximum.')
      const result = await fetch(url + '/rest/v1/rpc/cdc_create_courrier_photo', {
        method: 'POST', headers: json,
        body: JSON.stringify({ p_user: user.id, p_pseudo: pseudo, p_categorie: categorie, p_message: message,
          p_avatar: /^[a-z0-9-]{1,30}$/i.test(avatar) ? avatar : 'fleur', p_image: photo.toString('base64') }),
      })
      if (!result.ok) {
        const err = await result.json().catch(() => null)
        if (err?.code === 'P0001') return respond(429, 'Vous avez déjà trois photos en attente de validation. Vous pouvez envoyer ce courrier sans photo.')
        return respond(502, 'Le courrier avec photo n’a pas pu être envoyé.')
      }
      return res.status(201).json({ ok: true })
    }
    const raw = req.query?.id
    const id = typeof raw === 'string' && /^[1-9][0-9]{0,15}$/.test(raw) ? Number(raw) : 0
    if (!id || !Number.isSafeInteger(id)) return notFound()
    const adminMode = req.query?.admin === '1'
    if (adminMode && !admin) return respond(403, 'Accès réservé à la modération.')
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
