import { christmasCardsPath, isChristmasCardsSeason } from '../lib/christmasCards'
import { Menu, PenLine, UserRound, X, LifeBuoy } from 'lucide-react'
import { useState } from 'react'
import './bureauMenu.css'

const links = [
  ['Accueil', 'accueil'],
  ['Lire les courriers', 'tous-les-courriers'],
  ['Les catégories', 'categories'],
  ['Notre histoire', 'histoire'],
]

export function Header() {
  const [open, setOpen] = useState(false)

  function goToSection(id: string) {
    setOpen(false)
    if (window.location.pathname !== '/') {
      window.location.href = '/#' + id
      return
    }
    window.history.replaceState(null, '', '/#' + id)
    const scrollToTarget = () => {
      const target = document.getElementById(id)
      if (!target) return
      const header = document.querySelector('.site-header')
      const offset = (header?.getBoundingClientRect().height || 0) + 16
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset)
      window.scrollTo({ top, behavior: 'smooth' })
    }
    window.requestAnimationFrame(scrollToTarget)
  }

  return (
    <>
    <header className={isChristmasCardsSeason() ? "site-header christmas-header" : "site-header"}>
      <a className="brand brand-luxe" href="/#accueil" aria-label="Les Courriers du Cœur, accueil" onClick={(e) => { e.preventDefault(); goToSection('accueil') }}>
        <span className="brand-seal" aria-hidden="true">
          <span className="brand-envelope">⌁</span>
          <span className="brand-wax">♡</span>
        </span>
        <span className="brand-words"><strong>LES COURRIERS</strong><i>du Cœur</i></span>
      </a>
      <button className="menu-button" type="button" aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav className={open ? 'main-nav is-open' : 'main-nav'} aria-label="Navigation principale">
        {links.map(([label, id]) => <a href={'/#' + id} key={id} onClick={(e) => { e.preventDefault(); goToSection(id) }}>{label}</a>)}
        <a href="/plumes" onClick={() => setOpen(false)}>La Plume du Jour</a>
        <a className="bureau-mobile-link" href="/bureau-des-objets-perdus" onClick={() => setOpen(false)}>Le Bureau des objets perdus</a>
        <a href="/eclairages" onClick={() => setOpen(false)}>Les Éclairages du Cœur</a>
        {isChristmasCardsSeason() && <a href={christmasCardsPath} onClick={() => setOpen(false)}>La Petite Douceur de Noël</a>}
        <a href="/compte" onClick={() => setOpen(false)}><UserRound size={15} /> Mon compte</a>
        <a className="nav-write" href="/ecrire" onClick={() => setOpen(false)}><PenLine size={16} /> Écrire mon courrier</a>
      </nav>
      <details className="bureau-desktop-menu">
        <summary aria-label="Ouvrir les autres rubriques" title="Autres rubriques"><Menu size={21} aria-hidden="true" /></summary>
        <a href="/bureau-des-objets-perdus">Le Bureau des objets perdus</a>
      </details>
    </header>
    <a className="help-shortcut" href="/aide"><LifeBuoy size={16} aria-hidden="true" /> Besoin d’aide ? Numéros utiles</a>
    </>
  )
}
