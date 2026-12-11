import { useCallback, useEffect, useRef, useState } from 'react'
import { draftText, emptyDraft, VaultConflict, type JournalDraft } from '../lib/journalVault'
import { openOrCreateLocalVault, updateLocalVault, commitLocalVault, parseLocalVault, readLocalVault, type LocalVault } from '../lib/journalLocalV2'
import { journalAccount, journalPayment } from '../lib/journalAccount'
import { journalDays, journalExtra } from '../data/journalEditorial'
import { journalProgram } from '../data/journalProgram'
import './JournalPage.css'

function download(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function JournalPage() {
  const [account, setAccount] = useState<{id:string;pseudo:string}|null>(null)
  const [loading, setLoading] = useState(true)
  const [phrase, setPhrase] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPhrase, setShowPhrase] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [draft, setDraft] = useState<JournalDraft>(emptyDraft)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [status, setStatus] = useState('')
  const [hasVault, setHasVault] = useState(false)
  const generation = useRef(0)
  const activeKey = useRef<CryptoKey|null>(null)
  const vault = useRef<LocalVault|null>(null)
  const savedDraft = useRef<JournalDraft>(emptyDraft())
  const [recoveryCode,setRecoveryCode] = useState<string|null>(null)
  const [recoveryMode,setRecoveryMode] = useState(false)
  const [importFile,setImportFile] = useState<File|null>(null)
  const base = useRef<string|null>(null)
  const latest = useRef(draft)
  const writing = useRef<Promise<boolean>|null>(null)
  const key = account ? 'cdc-vault-v1:' + account.id : ''
  const reset = useCallback(() => {
    generation.current++
    activeKey.current = null; vault.current = null; savedDraft.current = emptyDraft(); base.current = null; latest.current = emptyDraft()
    setRecoveryCode(null); setRecoveryMode(false); setImportFile(null)
    setDraft(latest.current); setUnlocked(false); setPhrase(''); setConfirmation('')
    setShowPhrase(false); setDirty(false); setBusy(false); setConflict(false); setSaveFailed(false)
  }, [])
  useEffect(() => {
    let active = true
    const load = () => {
      reset(); const request = generation.current
      setAccount(null); setLoading(true)
      journalAccount().then(a => {
        if (!active || request !== generation.current) return
        setAccount(a)
        setHasVault(!!a && localStorage.getItem('cdc-vault-v1:' + a.id) !== null)
      }).catch(() => { if(active) setStatus('Compte inaccessible. Réessayez après reconnexion.') }).finally(() => {
        if (active && request === generation.current) setLoading(false)
      })
    }
    const onStorage = (event: StorageEvent) => { if (event.key === 'cdc_user_session' || event.key === null) load() }
    load()
    window.addEventListener('cdc-auth-changed', load)
    window.addEventListener('storage', onStorage)
    return () => { active = false; generation.current++; activeKey.current = null; vault.current = null; window.removeEventListener('cdc-auth-changed', load); window.removeEventListener('storage', onStorage) }
  }, [reset])
  useEffect(() => {
    const checkout = new URLSearchParams(location.search).get('checkout')
    if (!account || !checkout) return
    const token = generation.current
    history.replaceState(null, '', '/carnet')
    journalPayment('verify', checkout).then(() => { if(token === generation.current) setStatus('Paiement fictif confirmé. Aucun droit commercial créé.') }).catch(() => { if(token === generation.current) setStatus('Paiement fictif non confirmé.') })
  }, [account])
  const save = useCallback(async (): Promise<boolean> => {
    if (writing.current) return writing.current
    if (!key || !activeKey.current || !vault.current) return false
    const dataKey = activeKey.current
    const currentVault = vault.current
    const token = generation.current
    const snapshot = latest.current
    setBusy(true); setSaveFailed(false); setStatus('Enregistrement en cours…')
    const work = (async () => {
      try {
        const nextVault = await updateLocalVault(currentVault,dataKey,key,savedDraft.current,snapshot)
        const raw = await commitLocalVault(key,base.current,nextVault,() => token === generation.current)
        if (token !== generation.current) return false
        base.current = raw; vault.current = nextVault; savedDraft.current = snapshot
        const unchanged = latest.current === snapshot
        setDirty(!unchanged)
        setStatus(unchanged ? 'Vos écrits ont été enregistrés sur cet appareil.' : 'Modifications à enregistrer…')
        return unchanged
      } catch (error) {
        if (token === generation.current) {
          setSaveFailed(true)
          if (error instanceof VaultConflict) setConflict(true)
          setStatus(error instanceof VaultConflict ? 'Un autre onglet a modifié le carnet. Exportez vos modifications avant de rouvrir le carnet.' : 'Enregistrement impossible. Gardez cette page ouverte et réessayez.')
        }
        return false
      } finally { if(token === generation.current) setBusy(false) }
    })()
    writing.current = work
    try { return await work } finally { if(writing.current === work) writing.current = null }
  }, [key])
  useEffect(() => {
    if (!dirty || !unlocked || conflict || busy || saveFailed) return
    const timer = window.setTimeout(() => { void save() }, 850)
    return () => window.clearTimeout(timer)
  }, [dirty, draft, unlocked, conflict, busy, saveFailed, save])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const lock = useCallback(async () => {
    if (dirty || writing.current) {
      if (!(await save())) { setStatus('Verrouillage suspendu : sauvegardez ou exportez vos modifications.'); return }
    }
    reset(); setStatus('Votre carnet est verrouillé.')
  }, [dirty, reset, save])
  useEffect(() => {
    if (!unlocked) return
    let timer: number
    const restart = () => { clearTimeout(timer); timer = window.setTimeout(() => void lock(), 5 * 60_000) }
    const background = () => { if(document.visibilityState === 'hidden') void lock() }
    restart()
    window.addEventListener('pointerdown', restart); window.addEventListener('keydown', restart)
    document.addEventListener('visibilitychange', background)
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', restart); window.removeEventListener('keydown', restart); document.removeEventListener('visibilitychange', background) }
  }, [unlocked, lock])
  async function unlock() {
    if (!key || phrase.length < 16) return setStatus('Choisissez une phrase secrète de 16 caractères minimum.')
    if (!hasVault && !importFile && phrase !== confirmation) return setStatus('Les deux phrases ne correspondent pas.')
    const token = generation.current
    setBusy(true)
    try {
      const raw = localStorage.getItem(key)
      if (!!raw !== hasVault) { setHasVault(!!raw); throw new Error('Changed') }
      const source = importFile && !raw ? await importFile.text() : raw
      const opened = await openOrCreateLocalVault(source,phrase,key,recoveryMode?'recovery':'password')
      if (token !== generation.current) return
      base.current = (opened.recoveryCode || importFile) ? await commitLocalVault(key,raw,opened.vault,() => token === generation.current) : raw
      if (token !== generation.current) return
      latest.current = opened.draft; savedDraft.current = opened.draft; setDraft(opened.draft); activeKey.current = opened.key; vault.current = opened.vault; setRecoveryCode(opened.recoveryCode)
      setImportFile(null); setUnlocked(true); setHasVault(true); setPhrase(''); setConfirmation(''); setShowPhrase(false); setStatus('Carnet ouvert.')
    } catch { if(token === generation.current) setStatus('Impossible d’ouvrir le carnet. Vérifiez la phrase et votre navigateur.') }
    finally { if(token === generation.current) setBusy(false) }
  }
  function change(next: JournalDraft) { latest.current = next; setDraft(next); setDirty(true); setSaveFailed(false) }
  function updateAnswer(id: string, value: string) { change({ ...latest.current, answers: { ...latest.current.answers, [id]: value } }) }
  function exportEncrypted() {
    if (!key || !activeKey.current || !vault.current) return
    const token = generation.current
    // Export the current snapshot, including unsaved or conflicting edits.
    updateLocalVault(vault.current,activeKey.current,key,savedDraft.current,latest.current).then(raw => {
      if(token === generation.current) download(JSON.stringify(raw), 'mon-carnet-chiffre.json', 'application/json')
    }).catch(() => setStatus('Export chiffré impossible.'))
  }
  async function restoreEncrypted(file: File) {
    if (!key || !activeKey.current || file.size > 20_000_000 || dirty || busy) return setStatus('Enregistrez vos modifications avant de restaurer une copie de moins de 20 Mo.')
    if (!confirm('Remplacer les écrits actuels par cette sauvegarde chiffrée ?')) return
    const token = generation.current
    setBusy(true)
    try {
      const before = latest.current
      const restored = await readLocalVault(parseLocalVault(await file.text()), activeKey.current, key)
      if (token !== generation.current) return
      if (before !== latest.current) { setStatus('Restauration annulée : vous avez modifié le carnet entre-temps.'); return }
      change(restored)
      setStatus('Copie restaurée dans l’éditeur. Enregistrement à confirmer.')
    } catch { if(token === generation.current) setStatus('Sauvegarde illisible, endommagée ou associée à un autre coffre. Pour une ancienne sauvegarde, utilisez un navigateur de test vierge.') }
    finally { if(token === generation.current) setBusy(false) }
  }
  const day = draft.day
  return <main className="journal-page">
    <nav aria-label="Navigation des carnets"><a href="/compte">Mon compte</a> · <a href="/ressources">Les Ressources du Cœur</a></nav>
    <p className="journal-kicker">LES COURRIERS DU CŒUR · MES CARNETS</p>
    <h1>Mes carnets</h1>
    <aside>Prévisualisation : données fictives uniquement, chiffrées sur cet appareil. Pas encore de synchronisation ni vente réelle.</aside>
    {loading ? <p>Vérification de votre compte…</p> : !account ? <p><a href="/compte">Connectez-vous</a> pour ouvrir votre bibliothèque.</p> : <>
      <h2>Bienvenue, {account.pseudo}.</h2>
      <p>Retrouvez ici vos réflexions et les petits pas que vous choisissez de faire pour vous.</p>
      <section className="journal-cover"><p className="journal-kicker">21 JOURNÉES · À VOTRE RYTHME</p><h2>Apaiser mes ruminations</h2><p>Le carnet de {account.pseudo}</p><p>Un carnet d’introspection à votre rythme. Observer, comprendre, choisir.</p><p>{unlocked ? `${draft.completed.length} journées explorées sur 21` : hasVault ? 'Carnet verrouillé' : 'Non commencé'}</p>{unlocked && <progress max={21} value={draft.completed.length} aria-label="Progression du carnet" />}</section>
      <p role="status" aria-live="polite">{status}</p>
      {!unlocked ? <section>
        <h3>{hasVault ? 'Déverrouiller mon carnet' : 'Protéger mon carnet'}</h3>
        <p>Votre phrase secrète est indépendante du mot de passe du compte. Conservez votre code de récupération hors de cet appareil. Si vous perdez à la fois le code et la phrase, vos écrits peuvent devenir irrécupérables.</p>
        <label htmlFor="journal-pass">{recoveryMode ? 'Code de récupération' : 'Phrase secrète (16 caractères minimum)'}</label>
        <input id="journal-pass" disabled={busy} type={showPhrase ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={phrase} onChange={e => setPhrase(e.target.value)} />
        {!hasVault && <><label htmlFor="journal-first-import">Retrouver un carnet depuis une sauvegarde chiffrée (facultatif)</label><input id="journal-first-import" type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0]; if(file && file.size<=20_000_000) setImportFile(file); else {setImportFile(null);setRecoveryMode(false);e.target.value='';if(file)setStatus('Fichier trop volumineux.')}}}/></>}
        {!hasVault && !importFile && <><label htmlFor="journal-confirm">Confirmer la phrase secrète</label><input id="journal-confirm" disabled={busy} type={showPhrase ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></>}
        {(hasVault || importFile) && <button type="button" disabled={busy} onClick={() => {setRecoveryMode(v=>!v);setPhrase('')}}>{recoveryMode?'Utiliser ma phrase secrète':'Utiliser mon code de récupération'}</button>}
        <div className="journal-actions"><button type="button" onClick={() => setShowPhrase(v => !v)}>{showPhrase ? 'Masquer' : 'Afficher'}</button><button disabled={busy} onClick={() => void unlock()}>{hasVault || importFile ? 'Ouvrir mon carnet' : 'Créer mon carnet'}</button></div>
      </section> : <>
        {recoveryCode && <section><h3>Votre code de récupération</h3><p>Conservez ce code en lieu sûr, séparément de votre phrase secrète. Il ne pourra pas être affiché à nouveau après fermeture. Ne le partagez pas.</p><p style={{overflowWrap:'anywhere'}}><code>{recoveryCode}</code></p><button onClick={() => setRecoveryCode(null)}>J’ai conservé mon code</button></section>}
        <div className="journal-actions"><button onClick={() => void lock()}>Verrouiller</button><button onClick={exportEncrypted}>Exporter chiffré</button><button onClick={() => { if(confirm('Le fichier texte sera lisible sans phrase secrète. Continuer ?')) download(draftText(latest.current, journalProgram.map(x => x[0])), 'mon-carnet.txt', 'text/plain;charset=utf-8') }}>Exporter en texte</button></div>
        <label htmlFor="journal-import">Restaurer une copie chiffrée de ce même coffre</label><input id="journal-import" type="file" accept=".json,application/json" disabled={dirty || busy || conflict} onChange={e => { const file=e.target.files?.[0]; e.target.value=''; if(file) void restoreEncrypted(file) }} />
        <label htmlFor="journal-day">Votre programme</label>
        <select id="journal-day" value={day} onChange={e => change({...latest.current, day: Number(e.target.value)})}>{journalProgram.map(([title], i) => <option value={i} key={title}>Jour {i+1} — {title}{draft.completed.includes(i) ? ' ✓' : ''}</option>)}</select>
        <section><p className="journal-kicker">JOUR {day+1} SUR 21 · {journalDays[day].phase}</p><h3>{journalDays[day].title}</h3><p>{journalDays[day].intro}</p><p className="journal-example">{journalDays[day].example}</p>
          {[[String(day), journalDays[day].q1], [day+'.q2', journalDays[day].q2], [day+'.free', 'Mon espace libre'], [day+'.action', 'Mon expérience facultative : '+journalDays[day].action], [day+'.reflection', 'Ce que je retiens'], [day+'.date', 'Date (facultative)'], [day+'.discomfort', 'Gêne ressentie aujourd’hui : repère personnel de 0 à 10 (facultatif, non clinique)']].map(([id, label]) => <div key={id}><label htmlFor={'note-'+id}>{label}</label><textarea id={'note-'+id} rows={5} maxLength={10000} spellCheck={false} autoComplete="off" value={draft.answers[id] || ''} onChange={e => updateAnswer(id, e.target.value)} /></div>)}
          <div className="journal-actions"><button disabled={busy || !dirty || conflict} onClick={() => void save()}>Enregistrer</button><button onClick={() => change({...latest.current, completed: draft.completed.includes(day) ? draft.completed.filter(n => n !== day) : [...draft.completed, day]})}>{draft.completed.includes(day) ? 'Rouvrir cette journée' : 'Valider cette journée'}</button></div>
          <div className="journal-actions"><button disabled={day === 0} onClick={() => change({...latest.current, day: day-1})}>Jour précédent</button><button disabled={day === 20} onClick={() => change({...latest.current, day: day+1})}>Jour suivant</button></div>
          <button className="journal-delete" onClick={() => { if(confirm('Effacer les écrits de cette journée ?')) change({...latest.current, answers:Object.fromEntries(Object.entries(latest.current.answers).filter(([id]) => id !== String(day) && !id.startsWith(day+'.'))), completed: draft.completed.filter(n => n !== day)}) }}>Effacer cette journée</button>
        </section>
        <section><h3>Mes bilans et fiches personnelles</h3><p>Prendre cinq à quinze minutes, sauter ou refaire un exercice : tout est possible. Il ne s’agit pas d’obtenir un résultat à chaque journée.</p>{journalExtra.map(extra => <details key={extra.id}><summary>{extra.title}</summary>{extra.questions.map((question,i) => {const id='extra.'+extra.id+'.'+i;return <div key={id}><label htmlFor={id}>{question}</label><textarea id={id} rows={4} maxLength={10000} value={draft.answers[id] || ''} onChange={e=>updateAnswer(id,e.target.value)}/></div>})}</details>)}</section>
        <button className="journal-delete" onClick={() => { if(confirm('Effacer tous vos écrits et recommencer le carnet ?')) change(emptyDraft()) }}>Recommencer le carnet</button>
      </>}
      <section><h3>Tester le paiement</h3><p>Nouvelle sortie — offre Black Friday : 4,89 € pendant 48 h après ouverture officielle. Achat unique. Simulation uniquement.</p><button disabled={dirty || busy} onClick={() => { journalPayment('start').then(r => { if(typeof r.url === 'string' && r.url.startsWith('https://checkout.stripe.com/')) location.assign(r.url); else setStatus('Adresse de paiement invalide.') }).catch(() => setStatus('Stripe test n’est pas encore configuré.')) }}>Essayer le paiement fictif</button></section>
    </>}
    <p className="journal-note">Ce carnet est un outil de réflexion personnelle, pas un soin ni un suivi médical. Vous pouvez faire une pause ou demander de l’aide si un exercice vous met mal à l’aise.</p>
  </main>
}
