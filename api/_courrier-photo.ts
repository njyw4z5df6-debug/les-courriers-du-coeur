import sharp from 'sharp'
import { categories, categoryStorage } from '../src/data/categories'

type Request = { method?: string; headers: Record<string, string | undefined>; query?: Record<string, string | string[] | undefined>; body?: Record<string, unknown> }
type Response = { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: unknown) => void } }

const maxInput = 2 * 1024 * 1024
const maxOutput = 350 * 1024
const supportedFormats = new Set(['jpeg', 'png', 'webp'])
const storageCategories = new Set(categories.map(({name}) => categoryStorage(name)))

export async function sanitizeCourrierPhoto(photo: unknown): Promise<Buffer | null> {
  if (typeof photo !== 'string' || !photo || photo.length > 4 * Math.ceil(maxInput / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) return null
  const source = Buffer.from(photo, 'base64')
  if (source.length > maxInput || source.toString('base64') !== photo) return null
  const knownHeader = (source.length > 3 && source[0] === 255 && source[1] === 216 && source[2] === 255)
    || source.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    || (source.toString('ascii', 0, 4) === 'RIFF' && source.toString('ascii', 8, 12) === 'WEBP')
  if (!knownHeader) return null
  try {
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

export default async function handler(req: Request, res: Response) {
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
