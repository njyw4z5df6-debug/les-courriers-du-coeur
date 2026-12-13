import { useEffect, useRef, useState } from 'react'

type Photo = { image: string; approved: boolean }

export function CourrierPhoto({ id, token, admin = false }: { id: number; token: string; admin?: boolean }) {
  const marker = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [state, setState] = useState('')
  const [busy, setBusy] = useState(false)
  const endpoint = '/api/admin-courriers?feature=courrier-photo&id=' + id + (admin ? '&admin=1' : '')
  useEffect(() => {
    const node = marker.current
    if (!node || visible || admin) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect()
        setVisible(true)
      }
    }, { rootMargin: '100px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [admin, visible])
  useEffect(() => {
    if (!visible || !token) return
    const ctl = new AbortController()
    async function read() {
      try {
        const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token }, signal: ctl.signal })
        if (response.status === 404) { if (admin) setState('Aucune photo jointe.'); return }
        if (!response.ok) throw new Error()
        const image = await response.json() as Photo
        if (!ctl.signal.aborted) setPhoto(image)
      } catch { if (!ctl.signal.aborted && admin) setState('Impossible de charger la photo.') }
    }
    void read()
    return () => ctl.abort()
  }, [admin, endpoint, token, visible])

  async function moderate(action: 'approve' | 'remove') {
    if (busy) return
    if (action === 'remove' && !window.confirm('Retirer définitivement cette photo, sans retirer le texte du courrier ?')) return
    setBusy(true)
    try {
      const response = await fetch(endpoint, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!response.ok) throw new Error()
      setPhoto((current) => action === 'remove' || !current ? null : { ...current, approved: true })
      setState(action === 'remove' ? 'Photo retirée. Le texte du courrier est inchangé.' : 'Photo validée. Elle est visible uniquement avec le courrier publié.')
    } catch { setState('La modification de la photo n’a pas été enregistrée.') }
    finally { setBusy(false) }
  }

  return <div ref={marker} className={photo || admin ? 'courrier-photo' : undefined}>
    {admin && !visible && <button className="button button-secondary" type="button" onClick={() => setVisible(true)}>Vérifier la photo jointe</button>}
    {photo && <img src={'data:image/jpeg;base64,' + photo.image} alt="Photo jointe au courrier" />}
    {admin && photo && <div className="courrier-photo-actions">
      {!photo.approved && <button className="button button-secondary" type="button" onClick={() => void moderate('approve')} disabled={busy}>Valider la photo</button>}
      <button className="button button-secondary" type="button" onClick={() => void moderate('remove')} disabled={busy}>Retirer la photo</button>
    </div>}
    {state && <p role="status">{state}</p>}
  </div>
}
