import { useCallback, useEffect, useRef, useState } from 'react'
import { encryptJournal, decryptJournal, type EncryptedJournal } from '../lib/journalCrypto'
import { journalAccount, journalPayment } from '../lib/journalAccount'
import { journalProgram } from '../data/journalProgram'
import './JournalPage.css'

type Notes = Record<string,string>
export function JournalPage() {
  const [account,setAccount]=useState<{id:string;pseudo:string}|null>(null)
  const [loading,setLoading]=useState(true)
  const [phrase,setPhrase]=useState('')
  const [secret,setSecret]=useState('')
  const [notes,setNotes]=useState<Notes>({})
  const [day,setDay]=useState(0)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  const [dirty,setDirty]=useState(false)
  const generation=useRef(0)
  const invalidatePendingWork = useCallback(() => ++generation.current, [])
  const key=account?'cdc-vault-v1:'+account.id:''
  const lock=()=>{invalidatePendingWork();setNotes({});setSecret('');setPhrase('');setDirty(false);setBusy(false);setStatus('Carnet verrouillé.')}
  useEffect(()=>{
    let active=true
    const load=()=>{const request=invalidatePendingWork();setNotes({});setSecret('');setPhrase('');setDirty(false);setBusy(false);setAccount(null);setLoading(true);journalAccount().then(a=>{if(active&&request===generation.current)setAccount(a)}).catch(()=>{}).finally(()=>{if(active&&request===generation.current)setLoading(false)})}
    load()
    window.addEventListener('cdc-auth-changed',load)
    window.addEventListener('storage',load)
    return()=>{active=false;invalidatePendingWork();window.removeEventListener('cdc-auth-changed',load);window.removeEventListener('storage',load)}
  },[invalidatePendingWork])
  useEffect(()=>{
    if(!dirty)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  useEffect(()=>{
    const checkout=new URLSearchParams(location.search).get('checkout')
    if(!account||!checkout)return
    history.replaceState(null,'','/carnet')
    journalPayment('verify',checkout).then(()=>setStatus('Paiement fictif confirmé par Stripe.')).catch(()=>setStatus('Paiement fictif non confirmé.'))
  },[account])
  async function unlock(){
    if(!key||phrase.length<16)return setStatus('Choisissez une phrase secrète de 16 caractères minimum.')
    const token=generation.current
    setBusy(true)
    try{
      const raw=localStorage.getItem(key)
      const clear=raw?await decryptJournal(JSON.parse(raw) as EncryptedJournal,phrase,key):{}
      if(!clear||typeof clear!=='object'||Array.isArray(clear)||Object.values(clear).some(v=>typeof v!=='string'))throw new Error()
      if(token!==generation.current)return
      if(!raw){const sealed=await encryptJournal({},phrase,key);if(token!==generation.current)return;localStorage.setItem(key,JSON.stringify(sealed))}
      setNotes(clear as Notes);setSecret(phrase);setPhrase('');setStatus('Carnet ouvert.')
    }catch{if(token===generation.current)setStatus('Impossible d’ouvrir le carnet. Vérifiez votre phrase secrète.')}
    finally{if(token===generation.current)setBusy(false)}
  }
  async function save(){
    const token=generation.current
    setBusy(true)
    try{const sealed=await encryptJournal(notes,secret,key);if(token!==generation.current)return;localStorage.setItem(key,JSON.stringify(sealed));setDirty(false);setStatus('Enregistré sur cet appareil.')}
    catch{if(token===generation.current)setStatus('Enregistrement impossible. Gardez cette page ouverte.')}
    finally{if(token===generation.current)setBusy(false)}
  }
  function exportNotes(){
    const raw=localStorage.getItem(key);if(!raw)return
    const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='mon-carnet-chiffre.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <main className="journal-page">
    <a href="/ressources">← Les Ressources du Cœur</a>
    <p className="journal-kicker">LES COURRIERS DU CŒUR · APERÇU</p>
    <h1>Apaiser mes ruminations</h1>
    <p>21 jours, à votre rythme. Un espace pour déposer vos pensées et retrouver un peu de sérénité.</p>
    <aside>Version de test : données chiffrées uniquement sur cet appareil, sans synchronisation. Utilisez des données fictives. Aucun paiement réel.</aside>
    {loading?<p>Vérification de votre compte…</p>:!account?<p><a href="/compte">Connectez-vous</a> pour ouvrir votre carnet.</p>:<>
      <h2>Le carnet de {account.pseudo}</h2>
      <p role="status" aria-live="polite">{status}</p>
      {!secret?<section><label htmlFor="journal-pass">Phrase secrète personnelle (16 caractères minimum)</label><input id="journal-pass" type="password" autoComplete="off" value={phrase} onChange={e=>setPhrase(e.target.value)}/><p>Choisissez une phrase longue et unique. Elle ne peut pas être récupérée si vous l’oubliez.</p><button disabled={busy} onClick={()=>void unlock()}>Ouvrir mon carnet</button></section>:<>
        <div className="journal-actions"><button disabled={busy} onClick={()=>{if(!dirty||confirm('Verrouiller sans enregistrer ?'))lock()}}>Verrouiller</button><button disabled={busy||dirty} onClick={exportNotes}>Exporter la copie chiffrée</button></div>
        <label htmlFor="journal-day">Votre programme · {Object.values(notes).filter(v=>v.trim()).length}/21 jours renseignés</label>
        <select id="journal-day" value={day} disabled={busy} onChange={e=>setDay(Number(e.target.value))}>{journalProgram.map(([title],i)=><option value={i} key={title}>Jour {i+1} — {title}</option>)}</select>
        <section><h3>{journalProgram[day][0]}</h3><label htmlFor="journal-note">{journalProgram[day][1]}</label><textarea id="journal-note" rows={7} maxLength={10000} disabled={busy} value={notes[day]||''} onChange={e=>{setNotes(n=>({...n,[day]:e.target.value}));setDirty(true)}}/><div className="journal-actions"><button disabled={busy||!dirty} onClick={()=>void save()}>{busy?'En cours…':'Enregistrer'}</button><button disabled={busy||day===20} onClick={()=>setDay(d=>d+1)}>Jour suivant</button></div></section>
        <button className="journal-delete" disabled={busy} onClick={()=>{if(confirm('Supprimer définitivement la copie de ce carnet sur cet appareil ?')){localStorage.removeItem(key);lock();setStatus('Carnet supprimé de cet appareil.')}}}>Supprimer mon carnet local</button>
      </>}
      <section><h3>Tester le paiement</h3><p>Offre de lancement Black Friday : 4,89 € pendant 48 h après ouverture officielle. Achat unique, hors abonnement. Simulation uniquement.</p><button onClick={()=>{journalPayment('start').then(r=>{if(typeof r.url==='string'&&r.url.startsWith('https://checkout.stripe.com/'))location.assign(r.url);else setStatus('Adresse de paiement invalide.')}).catch(()=>setStatus('Stripe test n’est pas encore configuré.'))}}>Essayer le paiement fictif</button></section>
    </>}
    <p className="journal-note">Ce carnet est un outil de réflexion personnelle, pas un soin ni un service de suivi médical. Vous pouvez faire une pause ou demander de l’aide si un exercice vous met mal à l’aise.</p>
  </main>
}
