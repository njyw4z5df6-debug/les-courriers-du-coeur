import { useEffect, useId, useRef, useState } from 'react'
import type { ComponentPropsWithoutRef } from 'react'
import { Mic, Square } from 'lucide-react'
import { Proofreading } from './Proofreading'
import { streamDictation } from '../lib/microphoneDictation'
import './dictation.css'

type Recognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  processLocally: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type LanguageOptions = { langs: string[]; processLocally: true }
type RecognitionConstructor = {
  new (): Recognition
  available?(options: LanguageOptions): Promise<string>
  install?(options: LanguageOptions): Promise<boolean>
}

const language: LanguageOptions = { langs: ['fr-FR'], processLocally: true }
const keyboardHelp = 'Touchez le champ de texte si le clavier est fermé, puis touchez le micro du clavier pour parler.'

function getLocalRecognition() {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return [browser.SpeechRecognition, browser.webkitSpeechRecognition].find(
    candidate => candidate?.available && 'processLocally' in candidate.prototype,
  )
}

type Props = Omit<ComponentPropsWithoutRef<'textarea'>, 'onChange' | 'value'> & {
  value: string
  onValueChange: (value: string) => void
}

export function DictationField({ value, onValueChange, maxLength, ...field }: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const recognition = useRef<Recognition | null>(null)
  const recording = useRef<AbortController | null>(null)
  const stopRecording = useRef<(() => void) | null>(null)
  const mounted = useRef(false)
  const helpId = useId()
  const [localRecognition] = useState(getLocalRecognition)
  const canRecord = typeof AudioContext !== 'undefined'
    && Boolean(navigator.mediaDevices?.getUserMedia)
  const [skipRecognition, setSkipRecognition] = useState(false)
  const useKeyboard = !canRecord && (!localRecognition || skipRecognition)
  const [offerKeyboard, setOfferKeyboard] = useState(false)
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'listening' | 'stopping'>('idle')
  const [status, setStatus] = useState('')

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      const active = recognition.current
      recognition.current = null
      active?.abort()
      recording.current?.abort()
    }
  }, [])

  function focusForKeyboard() {
    setShowKeyboardHelp(true)
    // Keep focus within the click that opened the keyboard on iOS.
    textarea.current?.focus()
  }

  async function startRecording() {
    const operation = new AbortController()
    recording.current = operation
    const { signal } = operation
    setShowKeyboardHelp(false)
    setPhase('preparing')
    setStatus('Autorisez l’accès au micro si votre navigateur vous le demande.')
    try {
      const base = textarea.current?.value ?? value
      let heard = false
      await streamDictation(signal, {
        status: text => { if (!signal.aborted) setStatus(text) },
        listening: stop => {
          stopRecording.current = stop
          setPhase('listening')
          setStatus('À vous ! Les mots apparaissent pendant que vous parlez.')
        },
        text: words => {
          if (signal.aborted) return
          heard = true
          const next = base + (base && !/\s$/.test(base) ? ' ' : '') + words
          onValueChange(maxLength === undefined ? next : next.slice(0, maxLength))
          if (maxLength !== undefined && next.length >= maxLength) stopRecording.current?.()
        },
      })
      if (!signal.aborted) setStatus(heard ? 'Dictée terminée. Vous pouvez relire ou corriger votre texte.' : 'Aucune parole détectée. Vous pouvez réessayer.')
    } catch (error) {
      if (signal.aborted) return
      setOfferKeyboard(true)
      setStatus(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'L’accès au micro est bloqué. Autorisez-le dans les réglages du site ou utilisez le micro du clavier.'
        : 'La dictée a échoué. Réessayez ou utilisez le micro du clavier.')
    } finally {
      if (recording.current === operation) {
        recording.current = null
        stopRecording.current = null
        if (mounted.current) setPhase('idle')
      }
    }
  }

  async function start() {
    if (maxLength !== undefined && value.length >= maxLength) {
      setStatus('Le champ est plein. Raccourcissez le texte pour continuer.')
      return
    }

    if (useKeyboard) {
      setStatus('')
      focusForKeyboard()
      return
    }
    if (skipRecognition || !localRecognition?.available) {
      await startRecording()
      return
    }

    setPhase('preparing')
    setStatus('Préparation de la dictée…')
    try {
      const availability = await localRecognition.available(language)
      if (!mounted.current) return
      if (availability !== 'available') {
        setSkipRecognition(true)
        if (canRecord) await startRecording()
        else { setPhase('idle'); focusForKeyboard() }
        return
      }

      const active = new localRecognition()
      active.processLocally = true
      active.lang = 'fr-FR'
      active.continuous = true
      active.interimResults = true
      const base = textarea.current?.value ?? value
      recognition.current = active

      active.onresult = ({ results }) => {
        if (recognition.current !== active) return
        const words = Array.from(results, result => result[0].transcript.trim()).filter(Boolean).join(' ')
        const next = base + (base && words && !/\s$/.test(base) ? ' ' : '') + words
        onValueChange(maxLength === undefined ? next : next.slice(0, maxLength))
        if (maxLength !== undefined && next.length >= maxLength) active.stop()
      }
      active.onerror = ({ error }) => {
        if (recognition.current !== active) return
        recognition.current = null
        setPhase('idle')
        setSkipRecognition(true)
        setOfferKeyboard(canRecord)
        setShowKeyboardHelp(!canRecord)
        setStatus(error === 'not-allowed' ? 'Le navigateur n’a pas autorisé le micro.' : 'La dictée a été interrompue.')
      }
      active.onend = () => {
        if (recognition.current !== active) return
        recognition.current = null
        setPhase('idle')
        setStatus('Dictée terminée. Vous pouvez relire et modifier le texte.')
      }

      active.start()
      setPhase('listening')
      setStatus('Le micro écoute. Touchez « Arrêter » quand vous avez fini.')
    } catch {
      recognition.current = null
      setPhase('idle')
      setSkipRecognition(true)
      setShowKeyboardHelp(!canRecord)
      setStatus(canRecord ? 'Touchez de nouveau « Dicter » pour utiliser le micro.' : '')
    }
  }

  function stop() {
    if (stopRecording.current) {
      setPhase('stopping')
      stopRecording.current()
      return
    }
    if (!recognition.current) return
    setPhase('stopping')
    setStatus('Fin de la dictée…')
    recognition.current.stop()
  }

  // A review step also applies when the surrounding form is submitted with Enter.
  useEffect(() => {
    const form = textarea.current?.form
    if (!form || phase === 'idle') return
    const preventSubmit = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    form.addEventListener('submit', preventSubmit, true)
    return () => form.removeEventListener('submit', preventSubmit, true)
  }, [phase])

  return <div className="dictation-field">
    {showKeyboardHelp && <p className="dictation-keyboard-help" id={helpId} role="status">{keyboardHelp}</p>}
    <textarea {...field} ref={textarea} value={value} maxLength={maxLength}
      aria-describedby={showKeyboardHelp ? [field['aria-describedby'], helpId].filter(Boolean).join(' ') : field['aria-describedby']}
      readOnly={field.readOnly || phase !== 'idle'}
      onChange={event => onValueChange(event.target.value)} />
    <button type="button" className="dictation-button" onClick={phase === 'listening' ? stop : () => void start()}
      disabled={field.disabled || field.readOnly || phase === 'preparing' || phase === 'stopping'}>
      {phase === 'listening' ? <Square size={15} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
      {phase === 'listening' ? 'Arrêter' : useKeyboard ? 'Dicter avec le clavier' : 'Dicter'}
    </button>
    {phase === 'idle' && offerKeyboard && !useKeyboard &&
      <button type="button" className="dictation-button" onClick={focusForKeyboard}>Dicter avec le clavier</button>}
    {canRecord && (skipRecognition || !localRecognition) && (phase === 'preparing' || phase === 'stopping') &&
      <button type="button" className="dictation-button" onClick={() => {
        recording.current?.abort()
        recording.current = null
        stopRecording.current = null
        setPhase('idle')
        setStatus('Dictée annulée.')
      }}>Annuler la dictée</button>}
    <p className="dictation-status" role="status">{status}</p>
    <Proofreading value={value} onValueChange={onValueChange} maxLength={maxLength}
      disabled={field.disabled || field.readOnly || phase !== 'idle'} />
  </div>
}
