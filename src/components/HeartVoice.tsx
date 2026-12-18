import { useEffect, useRef, useState } from 'react'
import { decodeVoice, encodeVoice, maxVoiceBytes, maxVoiceMs, voiceMime, startHeartRecorder, voiceCaptureError } from '../lib/heartChatMedia'

type Voice = { encoded: string; mime: string }
export function HeartVoiceRecorder({ disabled, onSend }: { disabled: boolean; onSend: (voice: Voice & {request_id:string}) => Promise<boolean> }) {
  const [recording,setRecording]=useState(false)
  const [starting,setStarting]=useState(false)
  const [finishing,setFinishing]=useState(false)
  const [preview,setPreview]=useState<{blob:Blob;url:string;id:string}|null>(null)
  const [error,setError]=useState('')
  const recorder=useRef<MediaRecorder|null>(null)
  const stream=useRef<MediaStream|null>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
  const stopWatchdog=useRef<ReturnType<typeof setTimeout>|null>(null)
  const live=useRef(false)
  const objectUrl=useRef<string|null>(null)
  useEffect(()=>{
    live.current=true
    return ()=>{
      live.current=false
      if(timer.current) clearTimeout(timer.current)
      if(stopWatchdog.current) clearTimeout(stopWatchdog.current)
      if(recorder.current && recorder.current.state!=='inactive') { recorder.current.onstop=null; recorder.current.ondataavailable=null; recorder.current.onerror=null; try { recorder.current.stop() } catch { /* already stopped */ } }
      stream.current?.getTracks().forEach(t=>t.stop())
      if(objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    }
  },[])
  function clear(){
    if(objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current=null;setPreview(null)
  }
  function stop(){
    if(timer.current) clearTimeout(timer.current)
    const rec=recorder.current
    if(!rec || rec.state==='inactive') return
    setFinishing(true)
    try {
      rec.stop()
      // Safari may finalize async. Do not cut its microphone track before the file arrives.
      stopWatchdog.current=setTimeout(()=>{
        rec.onstop=null; rec.ondataavailable=null; rec.onerror=null
        stream.current?.getTracks().forEach(t=>t.stop())
        recorder.current=null
        if(live.current){setRecording(false);setFinishing(false);setError('Le navigateur n’a pas terminé le vocal. Réessayez sans quitter la page.')}
      },5000)
    } catch {
      stream.current?.getTracks().forEach(t=>t.stop());recorder.current=null
      setRecording(false);setFinishing(false);setError('Impossible de terminer le vocal. Réessayez.')
    }
  }
  async function start(){
    if(disabled||starting||recording||finishing) return
    setError('');setStarting(true);clear()
    try{
      if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined') throw new Error('Enregistrement indisponible ici. Ouvrez cette page directement dans Safari.')
      const mic=await navigator.mediaDevices.getUserMedia({audio:true})
      if(!live.current){mic.getTracks().forEach(t=>t.stop());return}
      stream.current=mic
      const rec=startHeartRecorder(mic,candidate=>{
        const chunks:Blob[]=[]
        let failed=false
        candidate.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
        candidate.onerror=()=>{
          failed=true
          if(candidate.state!=='inactive')stop()
          else {mic.getTracks().forEach(t=>t.stop());if(timer.current)clearTimeout(timer.current);recorder.current=null;if(live.current){setRecording(false);setFinishing(false)}}
          if(live.current)setError('Enregistrement interrompu. Réessayez sans quitter la page.')
        }
        candidate.onstop=async()=>{
          mic.getTracks().forEach(t=>t.stop())
          if(timer.current)clearTimeout(timer.current)
          if(stopWatchdog.current)clearTimeout(stopWatchdog.current)
          recorder.current=null
          if(!live.current)return
          setRecording(false);setFinishing(true)
          if(failed){setFinishing(false);return}
          // Safari may report video/mp4 for an audio-only stream: the container is still MP4.
          const reported=chunks.find(c=>c.type)?.type||candidate.mimeType
          const raw=new Blob(chunks)
          if(!raw.size){setFinishing(false);setError('Aucun son enregistré. Autorisez le micro dans Safari et réessayez.');return}
          if(raw.size>maxVoiceBytes){setFinishing(false);setError('Message vocal trop volumineux. Essayez un vocal plus court.');return}
          try {
            const bytes=new Uint8Array(await raw.arrayBuffer())
            const mime=voiceMime(reported)||(/^video\/mp4(?:;|$)/i.test(reported)?'audio/mp4':null)
            const types=mime?[mime,...(['audio/mp4','audio/webm','audio/ogg'] as const).filter(t=>t!==mime)]:['audio/mp4','audio/webm','audio/ogg'] as const
            let blob:Blob|null=null
            const encoded=encodeVoice(bytes)
            for(const type of types){try{blob=decodeVoice(encoded,type);break}catch{/* try correct container */}}
            if(!live.current)return
            if(!blob){setError('Le navigateur a produit un fichier vocal illisible. Réessayez dans Safari.');return}
            const url=URL.createObjectURL(blob);objectUrl.current=url;setPreview({blob,url,id:crypto.randomUUID()})
          } catch {if(live.current)setError('Impossible de préparer le vocal. Réessayez.')}
          finally {if(live.current)setFinishing(false)}
        }
      })
      recorder.current=rec
      setRecording(true);timer.current=setTimeout(stop,maxVoiceMs)
    }catch(e){stream.current?.getTracks().forEach(t=>t.stop());if(live.current)setError(voiceCaptureError(e))}
    finally{if(live.current)setStarting(false)}
  }
  async function send(){
    if(!preview||disabled)return
    try{
      const encoded=encodeVoice(new Uint8Array(await preview.blob.arrayBuffer()))
      if(live.current&&await onSend({encoded,mime:preview.blob.type,request_id:preview.id}))clear()
    }catch(e){if(live.current)setError(e instanceof Error?e.message:'Envoi impossible.')}
  }
  return <div className="heart-voice">
    {recording?<button type="button" disabled={finishing} onClick={stop}>{finishing?"Préparation du vocal…":"Arrêter l’enregistrement"}</button>:<button type="button" disabled={disabled||starting||finishing} onClick={()=>void start()}>{finishing?"Préparation du vocal…":starting?"Ouverture du micro…":"Enregistrer un vocal (30 s max.)"}</button>}
    {recording&&!finishing&&<span role="status">Micro ouvert — parlez maintenant.</span>}
    {preview&&<><audio controls preload="metadata" src={preview.url}/><button type="button" disabled={disabled} onClick={()=>void send()}>Envoyer le vocal</button><button type="button" disabled={disabled} onClick={clear}>Supprimer le brouillon</button></>}
    {error&&<p role="alert">{error}</p>}
  </div>
}
export function HeartVoicePlayer({ load }: {load:()=>Promise<Voice>}) {
  const [url,setUrl]=useState<string|null>(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const blobUrl=useRef<string|null>(null)
  const live=useRef(false)
  useEffect(()=>{live.current=true;return()=>{live.current=false;if(blobUrl.current)URL.revokeObjectURL(blobUrl.current)}},[])
  async function play(){
    if(loading||url)return
    setLoading(true);setError('')
    try{
      const {encoded,mime}=await load()
      if(!live.current)return
      const next=URL.createObjectURL(decodeVoice(encoded,mime))
      blobUrl.current=next;setUrl(next)
    }catch(e){if(live.current)setError(e instanceof Error?e.message:'Vocal indisponible.')}
    finally{if(live.current)setLoading(false)}
  }
  return <div className="heart-voice">{url?<audio controls preload="metadata" src={url}/>:<button type="button" disabled={loading} onClick={()=>void play()}>{loading?'Chargement…':'Écouter le vocal'}</button>}{error&&<p role="alert">{error}</p>}</div>
}
