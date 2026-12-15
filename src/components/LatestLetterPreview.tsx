import { letterAccountPath } from '../lib/letterReturn'
import type { PublicLetterPreview } from './PublicLetters'
import './LatestLetterPreview.css'

const excerptLimit = 140

export function LatestLetterPreview({ letter }: { letter: PublicLetterPreview }) {
  const text = letter.message.trim().replace(/\s+/gu, ' ')
  const start = text.slice(0, excerptLimit)
  const endOfWord = start.lastIndexOf(' ')
  const excerpt = text.length <= excerptLimit
    ? text
    : (endOfWord > 0 ? start.slice(0, endOfWord) : start) + '…'

  if (!excerpt) return null

  return (
    <section className="latest-letter-preview" aria-labelledby="latest-letter-preview-title">
      <h2 id="latest-letter-preview-title">Le dernier courrier</h2>
      <p>{excerpt}</p>
      <a href={letterAccountPath(letter.id)}>Se connecter pour lire la suite</a>
    </section>
  )
}
