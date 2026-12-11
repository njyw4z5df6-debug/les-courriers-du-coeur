import { Phone } from 'lucide-react'
import help from '../data/helpResources.json'

export function HelpPage() {
  return (
    <main className="help-page">
      <h1>{help.heading}</h1>
      <p>{help.intro}</p>
      <p>Ces numéros sont destinés aux personnes en France.</p>
      <div className="help-services">
        {help.services.map(service => <section className="help-service" key={service.number}>
          <h2>{service.label}</h2>
          <a className="help-phone" href={'tel:' + service.number}><Phone size={18} aria-hidden="true" /> {service.number}</a>
          <p>{service.detail}</p>
          {service.website && <a href={service.website} target="_blank" rel="noopener noreferrer">Site officiel</a>}
        </section>)}
      </div>
      <p>En cas de besoin d’un suivi, un médecin ou un professionnel qualifié peut vous orienter vers un accompagnement adapté.</p>
      <a href="/">Retour à l’accueil</a>
    </main>
  )
}
