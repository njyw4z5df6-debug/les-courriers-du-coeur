import { useEffect, useRef, useState } from 'react'
import { SpellCheck } from 'lucide-react'

type Correction = { start: number; end: number; original: string; suggestions: string[] }
type Review = { source: string; corrections: Correction[] }

export function Proofreading({ value, onValueChange, maxLength, disabled }: {
  value: string
  onValueChange: (value: string) => void
  maxLength?: number
  disabled?: boolean
}) {
  const operation = useRef<{ worker: Worker; timeout: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const [choices, setChoices] = useState<number[]>([])

  useEffect(() => () => {
    const active = operation.current
    if (active) {
      window.clearTimeout(active.timeout)
      active.worker.terminate()
      operation.current = null
    }
  }, [])

  function correct() {
    if (!value.trim() || operation.current) return
    const source = value
    setReview(null)
    setBusy(true)
    setMessage('Recherche des corrections…')

    let worker: Worker
    try {
      worker = new Worker('/proofreader-worker.js')
    } catch {
      setMessage('La correction n’est pas disponible sur ce navigateur.')
      setBusy(false)
      return
    }

    function finish(corrections?: Correction[]) {
      const active = operation.current
      if (!active || active.worker !== worker) return
      window.clearTimeout(active.timeout)
      worker.terminate()
      operation.current = null
      setBusy(false)
      if (!corrections) {
        setMessage('La correction est momentanément indisponible. Votre texte est conservé.')
      } else if (corrections.length === 0) {
        setMessage('Aucune correction proposée.')
      } else {
        setMessage('Relisez les suggestions. Vous pouvez garder vos mots pour chaque correction.')
        setChoices(corrections.map(item => item.suggestions.length === 1 ? 0 : -1))
        setReview({ source, corrections })
      }
    }

    operation.current = { worker, timeout: window.setTimeout(() => finish(), 20000) }
    worker.onmessage = event => finish(event.data.corrections)
    worker.onerror = () => finish()
    worker.postMessage(source)
  }

  const currentReview = review?.source === value && !disabled ? review : null
  let preview = value
  if (currentReview) {
    for (let i = currentReview.corrections.length - 1; i >= 0; i--) {
      const item = currentReview.corrections[i]
      const replacement = item.suggestions[choices[i]] ?? item.original
      preview = preview.slice(0, item.start) + replacement + preview.slice(item.end)
    }
  }
  const tooLong = maxLength !== undefined && preview.length > maxLength

  return <>
    <button className="dictation-button" type="button" onClick={correct} disabled={disabled || busy || !value.trim()}>
      <SpellCheck size={16} aria-hidden="true" /> Corriger mon texte
    </button>
    <p className="dictation-status" role="status">{message}</p>
    {currentReview && <section className="proofreading-review" aria-label="Corrections proposées">
      <div className="proofreading-suggestions">
        {currentReview.corrections.map((item, index) => <label key={item.start}>
          <span>{item.original}</span>
          <select value={choices[index]} onChange={event => {
            const selected = Number(event.target.value)
            setChoices(current => current.map((choice, i) => i === index ? selected : choice))
          }}>
            <option value={-1}>Garder : {item.original}</option>
            {item.suggestions.map((suggestion, option) =>
              <option key={suggestion} value={option}>{suggestion || 'Supprimer cet espace ou signe'}</option>
            )}
          </select>
        </label>)}
      </div>
      <p className="proofreading-preview">{preview}</p>
      {tooLong && <p>Cette version dépasse la longueur du champ.</p>}
      <div className="proofreading-actions">
        <button type="button" className="dictation-button" disabled={tooLong || preview === value} onClick={() => {
          onValueChange(preview)
          setReview(null)
          setMessage('Corrections appliquées. Vous pouvez encore modifier le texte avant de l’envoyer.')
        }}>Appliquer les corrections</button>
        <button type="button" className="dictation-button" onClick={() => {
          setReview(null)
          setMessage('Texte original conservé.')
        }}>Garder mon texte</button>
      </div>
    </section>}
  </>
}
