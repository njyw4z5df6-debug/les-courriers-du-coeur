import { useEffect, useId, useSyncExternalStore } from 'react'
import { Pause, Play, Square, Volume2 } from 'lucide-react'
import { readAloudSnapshot, stopReadAloud, subscribeReadAloud, toggleReadAloud, startReadAloud, supportsLocalAudio } from '../lib/readAloud'
import './readAloud.css'

export function ReadAloud({ text, label = 'Écouter', subject = 'ce texte' }: { text: string; label?: string; subject?: string }) {
  const owner = useId()
  const current = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const phase = current.owner === owner ? current.phase : 'idle'
  useEffect(() => () => stopReadAloud(owner), [owner, text])
  if (!text.trim()) return null
  const starting = phase === 'starting'
  const playing = phase === 'playing' || starting
  const paused = phase === 'paused'
  return <div className="read-aloud">
    <button type="button" className="read-aloud-button" onClick={() => toggleReadAloud(owner, text)}
      aria-label={playing ? 'Mettre en pause la lecture de ' + subject : paused ? 'Reprendre la lecture de ' + subject : label + ' — ' + subject}>
      {playing ? <Pause size={18} aria-hidden="true" /> : paused ? <Play size={18} aria-hidden="true" /> : <Volume2 size={19} aria-hidden="true" />}
      {starting ? 'Démarrage…' : playing ? 'Pause' : paused ? 'Reprendre' : label}
    </button>
    {(playing || paused) && <button type="button" className="read-aloud-button" onClick={() => stopReadAloud(owner)} aria-label={'Arrêter la lecture de ' + subject}>
      <Square size={15} aria-hidden="true" /> Arrêter
    </button>}
    {(playing || paused || phase === 'error') && supportsLocalAudio() &&
      <button type="button" className="read-aloud-button" onClick={() => startReadAloud(owner, text, current.naturalAudio ? 'local' : 'natural')}>
        {current.naturalAudio ? 'Voix légère' : 'Voix naturelle'}
      </button>}
    {current.owner === owner && current.localAudio && <a className="read-aloud-status" href="/lecture-audio/NOTICE.txt" target="_blank" rel="noopener noreferrer">À propos de la voix locale</a>}
    {starting && <p className="read-aloud-status" role="status">{current.naturalAudio ? 'Préparation de la voix naturelle… Le premier chargement peut prendre un moment.' : 'Démarrage de la voix…'}</p>}
    {phase === 'error' && <p className="read-aloud-status" role="status">{current.message}</p>}
  </div>
}
