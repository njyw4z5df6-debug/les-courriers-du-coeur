import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import qrcode from './qrcodeGenerator'

type Factor = { id: string; factor_type: string; status: string }
type Enrollment = { id: string; totp: { secret: string; qr_code?: string } }
const base = import.meta.env.VITE_SUPABASE_URL + '/auth/v1'
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

async function authRequest(token: string, path: string, body?: object, method?: 'DELETE') {
  const response = await fetch(base + path, { method: method || (body ? 'POST' : 'GET'), cache: 'no-store', headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  if (!response.ok) throw new Error('Vérification indisponible ou code incorrect. Réessayez.')
  if (method === 'DELETE') return null
  return response.json()
}
async function allFactors(token: string): Promise<Factor[]> {
  const user = await authRequest(token, '/user')
  return Array.isArray(user.factors) ? user.factors : []
}
export async function verifiedAdminFactors(token: string): Promise<Factor[]> {
  return (await allFactors(token)).filter(f => f.status === 'verified')
}
function localQr(secret: string | undefined) {
  if (!secret || !/^[A-Z2-7]+=*$/i.test(secret)) return null
  const uri = 'otpauth://totp/LCDC:Administration?secret=' + encodeURIComponent(secret.toUpperCase()) + '&issuer=LCDC&algorithm=SHA1&digits=6&period=30'
  const makeQr = qrcode as unknown as (type: number, ecc: string) => { addData: (data: string, mode: string) => void; make: () => void; getModuleCount: () => number; isDark: (row: number, col: number) => boolean; createDataURL: (cell: number, margin: number) => string }
  const qr = makeQr(0, 'M')
  qr.addData(uri, 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  let path = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'
  return { uri, image: qr.createDataURL(6, 24), path, n: n + 8 }
}
function assurance(token: string): string {
  try { const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(payload)).aal || '' }
  catch { return '' }
}
async function verifyFactor(token: string, id: string, code: string): Promise<string> {
  const challenge = await authRequest(token, '/factors/' + encodeURIComponent(id) + '/challenge', {})
  if (!challenge.id) throw new Error('Défi indisponible.')
  const session = await authRequest(token, '/factors/' + encodeURIComponent(id) + '/verify', { challenge_id: challenge.id, code })
  if (typeof session.access_token !== 'string' || assurance(session.access_token) !== 'aal2') throw new Error('Session renforcée non reçue.')
  return session.access_token
}
export function AdminMfa({ token, onVerified, challengeOnly = false }: { token: string; onVerified: (token: string) => void; challengeOnly?: boolean }) {
  const [factors, setFactors] = useState<Factor[] | null>(null)
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [qrFailed, setQrFailed] = useState(false)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    let alive = true
    setFactors(null)
    setEnrollment(null)
    setCode('')
    setFactorId('')
    setError('')
    allFactors(token).then(items => { if (alive) { const verified = items.filter(f => f.status === 'verified'); setFactors(verified); setPending(items.some(f => f.factor_type === 'totp' && f.status === 'unverified')); setFactorId(verified.find(f => f.factor_type === 'totp')?.id || '') } }).catch(() => { if (alive) setError('Impossible de vérifier les facteurs. Reconnectez-vous.') })
    return () => { alive = false }
  }, [token])
  async function enroll() {
    setBusy(true); setError(''); setCopied(false); setQrFailed(false); setCode('')
    try {
      const items = await allFactors(token)
      if (items.some(f => f.status === 'verified')) throw new Error('Un facteur vérifié existe déjà.')
      const pendingIds = new Set(items.filter(f => f.factor_type === 'totp' && f.status === 'unverified').map(f => f.id))
      if (enrollment?.id) pendingIds.add(enrollment.id)
      setEnrollment(null); setFactorId('')
      for (const id of pendingIds) await authRequest(token, '/factors/' + encodeURIComponent(id), undefined, 'DELETE')
      const result = await authRequest(token, '/factors', { factor_type: 'totp', friendly_name: 'LCDC administration ' + Date.now() })
      if (!result.id || !result.totp?.secret) throw new Error('Réponse incomplète.')
      setEnrollment(result); setFactorId(result.id); setPending(true)
    } catch { setError('Activation impossible. Reconnectez-vous ou réessayez.') } finally { setBusy(false) }
  }
  async function verify(event: FormEvent) {
    event.preventDefault()
    if (!factorId || !/^\d{6}$/.test(code)) return
    setBusy(true); setError('')
    try { const next = await verifyFactor(token, factorId, code); setEnrollment(null); setCode(''); onVerified(next) }
    catch { setError('Le code n’a pas été accepté. Vérifiez l’heure de votre appareil et réessayez.') }
    finally { setBusy(false) }
  }
  const qr = useMemo(() => localQr(enrollment?.totp.secret), [enrollment?.totp.secret])
  async function copyKey() {
    if (!enrollment) return
    try { await navigator.clipboard.writeText(enrollment.totp.secret); setCopied(true) }
    catch { setError('Copie automatique indisponible : sélectionnez la clé manuellement.') }
  }
  const verified = !!factors?.length
  const active = verified && assurance(token) === 'aal2'
  return <section style={{padding:18,margin:'18px 0',border:'1px solid #e8dcd2',borderRadius:14,background:'#fffaf5'}}>
    <h2 style={{fontSize:20}}>Double authentification</h2>
    {active ? <p role="status">Activée — session vérifiée par un second facteur.</p> : verified ? <p>Saisissez le code à six chiffres de votre application d’authentification.</p> : factors ? <p>Non activée. Associez une application d’authentification TOTP. Ne partagez jamais votre clé ni votre code.</p> : <p>Vérification de la sécurité…</p>}
    {!challengeOnly && factors && !verified && !enrollment && <button className="button button-secondary" type="button" disabled={busy} onClick={enroll}>{pending ? 'Recommencer avec une nouvelle clé' : 'Configurer la double authentification'}</button>}
    {enrollment && <div style={{display:'grid',gap:12}}>
      <p>Sur iPhone : utilisez une application de codes de vérification, par exemple Mots de passe ou Google Authenticator.</p>
      {qr && <><p>Maintenez le doigt sur le QR code pour l’ajouter dans Mots de passe, ou scannez-le depuis un autre appareil.</p>{!qrFailed ? <img src={qr.image} alt="QR code privé d’activation" width={294} height={294} onError={() => setQrFailed(true)} referrerPolicy="no-referrer" style={{display:'block',width:'100%',maxWidth:294,height:'auto',margin:'0 auto',background:'white',imageRendering:'pixelated'}} /> : <svg role="img" aria-label="QR code privé d’activation" viewBox={'0 0 '+qr.n+' '+qr.n} style={{width:'100%',maxWidth:294,margin:'0 auto',background:'white'}} shapeRendering="crispEdges"><rect width={qr.n} height={qr.n} fill="#fff"/><path fill="#000" d={qr.path}/></svg>}<a className="button button-secondary" href={qr.uri} rel="noreferrer">Ouvrir mon application d’authentification</a></>}
      <p>Sur le même téléphone, copiez la clé ci-dessous, ouvrez votre application et ajoutez-la comme clé de configuration. Puis revenez ici pour entrer le code à six chiffres.</p>
      <button className="button button-secondary" type="button" onClick={copyKey}>{copied ? 'Clé copiée' : 'Copier la clé privée'}</button>
      <details><summary>Afficher la clé manuelle (gardez-la privée)</summary><code style={{overflowWrap:'anywhere',userSelect:'all'}}>{enrollment.totp.secret}</code></details>
      <button className="button button-secondary" type="button" disabled={busy} onClick={enroll}>Recommencer avec une nouvelle clé</button>
    </div>}
    {!active && factorId && <form onSubmit={verify} style={{display:'grid',gap:10,marginTop:12}}><label style={{display:'grid',gap:8}}>Code de vérification (6 chiffres)<input style={{width:'100%',minHeight:48,fontSize:18,boxSizing:'border-box'}} inputMode="numeric" autoComplete="one-time-code" value={code} pattern="[0-9]{6}" maxLength={6} onChange={event => setCode(event.target.value.replace(/\D/g,'').slice(0,6))} required /></label><button className="button button-primary" disabled={busy || code.length !== 6} type="submit">Vérifier le code</button></form>}
    {verified && !active && !factorId && <p>Ce facteur n’est pas compatible avec la configuration TOTP actuelle. Contactez l’assistance pour récupérer l’accès.</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
