import { useEffect, useRef, useState } from 'react'
import type { ComponentPropsWithoutRef } from 'react'
import { Mic, Square } from 'lucide-react'
import { Proofreading } from './Proofreading'
import './dictation.css'

type Recognition = {
  lang: string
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
const keyboardHelp = 'Touchez le micro du clavier de votre appareil, s’il est disponible, puis relisez le texte.'

type Props = Omit<ComponentPropsWithoutRef<'textarea'>, 'onChange' | 'value'> & {
  value: string
  onValueChange: (value: string) => void
}

export function DictationField({ value, onValueChange, maxLength, ...field }: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const recognition = useRef<Recognition | null>(null)
  const mounted = useRef(false)
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'listening' | 'stopping'>('idle')
  const [status, setStatus] = useState('')

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      const active = recognition.current
      recognition.current = null
      active?.abort()
    }
  }, [])

  function showKeyboardHelp() {
    setStatus(keyboardHelp)
    textarea.current?.focus()
  }

  async function start() {
    if (maxLength !== undefined && value.length >= maxLength) {
      setStatus('Le champ est plein. Raccourcissez le texte pour continuer.')
      return
    }

    const browser = window as Window & { SpeechRecognition?: RecognitionConstructor }
    const SpeechRecognition = browser.SpeechRecognition
    if (!SpeechRecognition?.available || !('processLocally' in SpeechRecognition.prototype)) {
      showKeyboardHelp()
      return
    }

    setPhase('preparing')
    setStatus('Préparation de la dictée…')
    try {
      const availability = await SpeechRecognition.available(language)
      if (!mounted.current) return
      if (availability !== 'available') {
        if (availability === 'downloadable' && SpeechRecognition.install && await SpeechRecognition.install(language)) {
          if (mounted.current) setStatus('Le français est prêt. Touchez de nouveau « Dicter ».')
        } else if (mounted.current) {
          showKeyboardHelp()
        }
        if (mounted.current) setPhase('idle')
        return
      }

      const active = new SpeechRecognition()
      active.processLocally = true
      active.lang = 'fr-FR'
      active.continuous = true
      let draft = textarea.current?.value ?? value
      let failed = false
      recognition.current = active

      active.onresult = ({ resultIndex, results }) => {
        if (recognition.current !== active) return
        for (let i = resultIndex; i < results.length; i++) {
          const result = results[i]
          if (!result.isFinal || !result[0].transcript.trim()) continue
          const separator = draft && !/\s$/.test(draft) ? ' ' : ''
          draft += separator + result[0].transcript.trim()
          if (maxLength !== undefined && draft.length >= maxLength) {
            draft = draft.slice(0, maxLength)
            onValueChange(draft)
            recognition.current = null
            active.abort()
            setPhase('idle')
            setStatus('Le champ est plein. Relisez votre texte avant de l’envoyer.')
            return
          }
          onValueChange(draft)
        }
      }
      active.onerror = ({ error }) => {
        if (recognition.current !== active) return
        failed = true
        setStatus(error === 'not-allowed' ? 'Le navigateur n’a pas autorisé le micro. ' + keyboardHelp : 'La dictée a été interrompue. ' + keyboardHelp)
      }
      active.onend = () => {
        if (recognition.current !== active) return
        recognition.current = null
        setPhase('idle')
        if (!failed) setStatus('Dictée terminée. Vous pouvez relire et modifier le texte.')
      }

      active.start()
      setPhase('listening')
      setStatus('Le micro écoute. Touchez « Arrêter » quand vous avez fini.')
    } catch {
      recognition.current = null
      setPhase('idle')
      showKeyboardHelp()
    }
  }

  function stop() {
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
    <textarea {...field} ref={textarea} value={value} maxLength={maxLength}
      readOnly={field.readOnly || phase === 'listening' || phase === 'stopping'}
      onChange={event => onValueChange(event.target.value)} />
    <button type="button" className="dictation-button" onClick={phase === 'listening' ? stop : () => void start()}
      disabled={field.disabled || field.readOnly || phase === 'preparing' || phase === 'stopping'}>
      {phase === 'listening' ? <Square size={15} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
      {phase === 'listening' ? 'Arrêter' : 'Dicter'}
    </button>
    <p className="dictation-status" role="status">{status}</p>
    <Proofreading value={value} onValueChange={onValueChange} maxLength={maxLength}
      disabled={field.disabled || field.readOnly || phase !== 'idle'} />
  </div>
}
