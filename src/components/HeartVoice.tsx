import { useEffect, useRef, useState } from 'react'
import { decodeVoice, encodeVoice, maxVoiceBytes, maxVoiceMs, voiceMime, voiceTypes } from '../lib/heartChatMedia'

type Voice = { encoded: string; mime: string }
export function HeartVoiceRecorder({ disabled, onSend }: { disabled: boolean; onSend: (voice: Voice & {request_id:string}) => Promise<boolean> }) {
  const [recording,setRecording]=useState(false)
  const [starting,setStarting]=useState(false)
  const [preview,setPreview]=useState<{blob:Blob;url:string;id:string}|null>(null)
  const [error,setError]=useState('')
  const recorder=useRef<MediaRecorder|null>(null)
  const stream=useRef<MediaStream|null>(null)
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
  const live=useRef(false)
  const objectUrl=useRef<string|null>(null)
  useEffect(()=>{
    live.current=true
    return ()=>{
      live.current=false
      if(timer.current) clearTimeout(timer.current)
      if(recorder.current?.state==='recording') recorder.current.stop()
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
    if(recorder.current?.state==='recording') recorder.current.stop()
    stream.current?.getTracks().forEach(t=>t.stop())
  }
  async function start(){
    if(disabled||starting||recording) return
    setError('');setStarting(true);clear()
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined') throw new Error('L’enregistrement vocal n’est pas disponible sur cet appareil.')
      const mic=await navigator.mediaDevices.getUserMedia({audio:true})
      if(!live.current){mic.getTracks().forEach(t=>t.stop());return}
      stream.current=mic
      const type=voiceTypes.find(t=>MediaRecorder.isTypeSupported(t))
      if(!type) throw new Error('Format audio non compatible.')
      const rec=new MediaRecorder(mic,{mimeType:type,audioBitsPerSecond:64000})
      recorder.current=rec
      const chunks:Blob[]=[]
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      rec.onerror=()=>{stop(); if(live.current)setError('Enregistrement interrompu.')}
      rec.onstop=()=>{
        mic.getTracks().forEach(t=>t.stop())
        if(timer.current)clearTimeout(timer.current)
        if(!live.current)return
        setRecording(false)
        const mime=voiceMime(rec.mimeType||type)
        const blob=new Blob(chunks,{type:mime??''})
        if(!mime||!blob.size||blob.size>maxVoiceBytes){setError('Message vocal trop volumineux ou illisible.');return}
        const url=URL.createObjectURL(blob);objectUrl.current=url;setPreview({blob,url,id:crypto.randomUUID()})
      }
      rec.start(500);setRecording(true);timer.current=setTimeout(stop,maxVoiceMs)
    }catch(e){stream.current?.getTracks().forEach(t=>t.stop());if(live.current)setError(e instanceof Error?e.message:'Micro indisponible.')}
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
    {recording?<button type="button" onClick={stop}>Arrêter l’enregistrement</button>:<button type="button" disabled={disabled||starting} onClick={()=>void start()}>Enregistrer un vocal (30 s max.)</button>}
    {recording&&<span role="status">Micro ouvert…</span>}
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
