import { moderationFetch } from '../lib/moderationFetch'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Feather, CalendarDays, ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react'
import { categories } from '../data/categories'

type PlumeComment = { id: number; plume_id: number; pseudo: string; message: string; created_at: string }
type Plume = { id: number; publication_date: string; categorie: string; texte: string }
function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function AdminPlumes({ token, onCount, refreshKey }: { token: string; onCount: (count: number | null) => void; refreshKey: number }) {
  const [entries, setEntries] = useState<Plume[]>([])
  const [comments, setComments] = useState<PlumeComment[]>([])
  const [commentsError, setCommentsError] = useState(false)
  const [id, setId] = useState<number | null>(null)
  const [date, setDate] = useState(today())
  const [categorie, setCategorie] = useState(categories[0].name)
  const [texte, setTexte] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [expandedPlumes, setExpandedPlumes] = useState<number[]>([])
  const [showAllPlumes, setShowAllPlumes] = useState(false)

  async function load() {
    try {
      const response = await fetch('/api/admin-plumes', { headers: { Authorization: 'Bearer ' + token } })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Chargement impossible.')
      setEntries(data.entries || [])
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Chargement impossible.')
    }
  }

  async function loadComments() {
    try {
      const response = await moderationFetch(token,'plume_comments')
      if (!response.ok) throw new Error()
      const items: PlumeComment[] = (await response.json()).comments || []
      setComments(items)
      onCount(items.length)
      setCommentsError(false)
    } catch { setCommentsError(true); onCount(null) }
  }
  async function moderateComment(id: number, statut: 'valide' | 'refuse') {
    setLoading(true)
    try {
      const response = await moderationFetch(token,'plume_decision',{id,statut})
      if (!response.ok) throw new Error()
      await loadComments()
      setMessage(statut === 'valide' ? 'Commentaire publié.' : 'Commentaire refusé.')
    } catch { setMessage('Impossible de modérer ce commentaire pour le moment.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [token])
  useEffect(() => {
    void loadComments()
    const timer = window.setInterval(() => void loadComments(), 30000)
    const refresh = () => { if (!document.hidden) void loadComments() }
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [token, refreshKey])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setMessage('')
    try {
      const response = await fetch('/api/admin-plumes', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(id ? { id } : {}), publication_date: date, categorie, texte }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Enregistrement impossible.')
      setMessage(date > today() ? '♡ Plume programmée pour le ' + new Date(date + 'T12:00:00').toLocaleDateString('fr-FR') + '.' : '♡ Votre plume a bien été publiée.')
      reset()
      await load()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Enregistrement impossible.')
    } finally { setLoading(false) }
  }

  function reset() { setId(null); setDate(today()); setCategorie(categories[0].name); setTexte('') }
  function edit(item: Plume) {
    setId(item.id); setDate(item.publication_date); setCategorie(item.categorie); setTexte(item.texte)
    document.getElementById('plume-editor')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  async function remove(item: Plume) {
    if (!window.confirm('Supprimer cette plume ?')) return
    setLoading(true)
    try {
      const response = await fetch('/api/admin-plumes?id=' + item.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } })
      if (!response.ok) throw new Error('Suppression impossible.')
      if (id === item.id) reset()
      setMessage('La plume a été supprimée.')
      await load()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Erreur.') }
    finally { setLoading(false) }
  }

  return <section style={{ margin: '36px 0', paddingTop: 24, borderTop: '1px solid #e4d7ce' }}>
    <p className="script-label">Un mot pour chaque jour</p>
    <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Feather size={23}/> La plume du jour</h2>
    <p className="moderation-copy">Rédige une pensée, associe-la à une catégorie et choisis sa date. Elle sera visible gratuitement sur l'accueil à partir du jour choisi. Une seule plume par date.</p>
    <form id="plume-editor" onSubmit={submit} className="moderation-form" style={{ maxWidth: '100%', marginTop: 16 }}>
      <label><span>Date de publication</span><input type="date" value={date} onChange={e => setDate(e.target.value)} required /></label>
      <label><span>Catégorie associée</span><select value={categorie} onChange={e => setCategorie(e.target.value)} required>
        {categories.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
      </select></label>
      <label><span>Ta plume</span><textarea value={texte} onChange={e => setTexte(e.target.value)} maxLength={2000} rows={6} placeholder="Aujourd'hui, j'avais envie de vous dire…" required /></label>
      <p style={{ fontSize: 12, color: '#80716c', marginTop: -8 }}>{texte.length} / 2 000 caractères</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="button button-primary" type="submit" disabled={loading}>{loading ? 'Enregistrement…' : id ? 'Enregistrer les modifications' : date > today() ? 'Programmer cette plume' : 'Publier la plume'}</button>
        {id !== null && <button className="button button-secondary" type="button" onClick={reset}>Annuler la modification</button>}
      </div>
    </form>
    {message && <p role="status" style={{ padding: 12, color: '#79554b' }}>{message}</p>}
    <div id="admin-plume-comments" style={{marginTop: 28,scrollMarginTop:100}}>
      <h3>Commentaires à valider sur les plumes {comments.length > 0 ? '(' + comments.length + ')' : ''}</h3>
      {commentsError ? <p role="alert">Impossible de vérifier les commentaires. <button type="button" onClick={() => void loadComments()}>Réessayer</button></p> : comments.length === 0 && <p style={{fontSize: 13, color: '#826b61'}}>Aucun commentaire en attente.</p>}
      {comments.map(comment => <article key={comment.id} style={{border: '1px solid #e9d8c8', padding: 15, borderRadius: 12, marginTop: 10, background: '#fffaf6'}}>
        <strong>{comment.pseudo}</strong> <small>· Plume du jour n°{comment.plume_id} · {new Date(comment.created_at).toLocaleDateString('fr-FR')}</small>
        <p style={{whiteSpace: 'pre-wrap', margin: '10px 0'}}>{comment.message}</p>
        <div style={{display: 'flex', gap: 9}}>
          <button type="button" className="button button-primary" disabled={loading} onClick={() => void moderateComment(comment.id, 'valide')}>Valider</button>
          <button type="button" className="button button-secondary" disabled={loading} onClick={() => void moderateComment(comment.id, 'refuse')}>Refuser</button>
        </div>
      </article>)}
    </div>
    {entries.length > 0 && <>
      <h3 style={{ margin: '24px 0 12px' }}>Tes plumes ({entries.length})</h3>
      <p style={{ fontSize: 13, color: '#826b61', marginBottom: 12 }}>Les textes sont repliés pour faciliter la navigation.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        {(showAllPlumes ? entries : entries.slice(0, 5)).map(item => <article key={item.id} style={{ border: '1px solid #ebded5', background: '#fffaf6', borderRadius: 14, padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: '#8f6258' }}><CalendarDays size={13} style={{ verticalAlign: 'middle' }}/> {new Date(item.publication_date + 'T12:00:00').toLocaleDateString('fr-FR')} · {item.categorie} · {item.publication_date > today() ? 'Programmée' : 'Publiée'}</span>
            <span style={{ display: 'flex', gap: 7 }}>
              <button type="button" className="button button-secondary" disabled={loading} onClick={() => edit(item)} aria-label="Modifier cette plume"><Pencil size={14}/> Modifier</button>
              <button type="button" className="button button-secondary" disabled={loading} onClick={() => void remove(item)} aria-label="Supprimer cette plume"><Trash2 size={14}/></button>
            </span>
          </div>
          <p style={{ whiteSpace: 'pre-wrap', marginTop: 10, color: '#5f4c45' }}>{expandedPlumes.includes(item.id) ? item.texte : item.texte.length > 110 ? item.texte.slice(0, 110).trimEnd() + '…' : item.texte}</p>
          {item.texte.length > 110 && <button type="button" className="button button-secondary" style={{ marginTop: 6 }} aria-expanded={expandedPlumes.includes(item.id)} onClick={() => setExpandedPlumes(ids => ids.includes(item.id) ? ids.filter(x => x !== item.id) : [...ids, item.id])}>{expandedPlumes.includes(item.id) ? <ChevronUp size={16}/> : <ChevronDown size={16}/>} {expandedPlumes.includes(item.id) ? 'Réduire' : 'Lire la suite'}</button>}
        </article>)}
      </div>
      {entries.length > 5 && <button type="button" className="button button-secondary" style={{ marginTop: 14 }} aria-expanded={showAllPlumes} onClick={() => setShowAllPlumes(v => !v)}>{showAllPlumes ? <ChevronUp size={16}/> : <ChevronDown size={16}/>} {showAllPlumes ? 'Afficher moins de plumes' : `Afficher toutes les plumes (${entries.length})`}</button>}
    </>}
  </section>
}
