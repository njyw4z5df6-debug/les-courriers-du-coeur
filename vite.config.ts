import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const base = 'https://www.lescourriersducoeur.fr'
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const escapeXml = escapeHtml
type Entry = { path: string; title: string; description: string; heading: string; body: string; date?: string; relatedGuides?: string[] }
function seoPages() {
  return {
    name: 'seo-static-pages',
    apply: 'build' as const,
    buildStart() {
      console.log('[SEO] Générateur de pages statiques chargé par Vite.')
    },
    async closeBundle() {
      console.log('[SEO] Début de génération des pages et du sitemap.')
      const dist = join(process.cwd(), 'dist')
      const html = await readFile(join(dist, 'index.html'), 'utf8')
      const source = await readFile(join(process.cwd(), 'src/pages/ThemePage.tsx'), 'utf8')
      const descriptions: Record<string, string> = {}
      const descriptionsBlock = source.match(/const searchDescriptions: Record<string, string> = \{([\s\S]*?)\n\}/)?.[1] || ''
      for (const match of descriptionsBlock.matchAll(/^\s*(?:'([^']+)'|([a-z][a-z0-9-]*)):\s*'([^']*)',?$/gm)) {
        descriptions[match[1] || match[2]] = match[3]
      }
      const cafePage = JSON.parse(await readFile(join(process.cwd(), 'src/data/cafePage.json'), 'utf8')) as Entry & { cta: string }
      const help = JSON.parse(await readFile(join(process.cwd(), 'src/data/helpResources.json'), 'utf8')) as {
        path: string; title: string; heading: string; description: string; intro: string;
        services: Array<{number: string; label: string; detail: string; website?: string}>
      }
      const helpLinks = '<p><a href="/aide">Besoin d’aide ? Numéros utiles</a></p>'
      const helpDirectory = '<div>' + help.services.map(service => '<section><h2>' + escapeHtml(service.label) + '</h2><p><a href="tel:' + escapeHtml(service.number) + '">' + escapeHtml(service.number) + '</a> · ' + escapeHtml(service.detail) + '</p>' + (service.website ? '<p><a href="' + escapeHtml(service.website) + '">Site officiel</a></p>' : '') + '</section>').join('') + '</div>'
      const legal = JSON.parse(await readFile(join(process.cwd(), 'src/data/legalNotice.json'), 'utf8')) as Omit<Entry, 'body'> & {sections: {heading:string;body:string}[]}
      const entries: Entry[] = [{ ...legal, body: legal.sections.map(section => section.heading + '\n\n' + section.body).join('\n\n') }, {
        path: '/regles-utilisation',
        title: 'Règles d’utilisation | Les Courriers du Cœur',
        description: 'Accès gratuit, publication, respect de la vie privée et signalement.',
        heading: 'Règles d’utilisation',
        body: 'LCDC est actuellement accessible gratuitement. Respectez les autres membres, évitez les informations identifiantes et signalez un contenu préoccupant à contact@lescourriersducoeur.fr. Les courriers et réponses sont relus avant publication.',
      }, {
        path: '/confidentialite',
        title: 'Confidentialité et données personnelles | Les Courriers du Cœur',
        description: 'Comprendre les données utilisées, les choix de mesure et vos droits.',
        heading: 'Confidentialité et données personnelles',
        body: 'Responsable du traitement : Anne-Laure Michoy. Contact : contact@lescourriersducoeur.fr. Le site gratuit fonctionne sous pseudonyme ; le pseudonyme ne garantit pas l’anonymat. Les données de compte sont nécessaires au service demandé (article 6(1)(b) RGPD). Le traitement des données sensibles choisies par le membre repose sur un consentement explicite et distinct (articles 6(1)(a) et 9(2)(a)), demandé avant chaque contenu. Les mesures d’audience et publicitaires sont facultatives, indépendantes, réservées aux majeurs et peuvent être refusées. Les destinataires comprennent l’administration habilitée, les lecteurs selon le type de publication et les prestataires Vercel, Supabase et Resend, ainsi que les services de notifications et de mesure suivant les choix. Base principale en Suède ; certains traitements techniques peuvent avoir lieu hors UE.\n\nSeuils de revue manuelle : comptes inactifs 24 mois, courriers non publiés 6 mois, Café 90 jours, Chat 12 mois. Les contenus publiés sont réexaminés selon leur nécessité et les demandes de retrait. Les reçus techniques publicitaires sont nettoyés après 24 heures ; les préférences de mesure sont conservées 180 jours.\n\nDroits : accès, rectification, effacement, limitation, opposition et portabilité selon les conditions applicables, retrait du consentement et réclamation auprès de la CNIL (www.cnil.fr). Demandes à contact@lescourriersducoeur.fr, réponse en principe sous un mois. La politique détaillée et les préférences de mesure sont accessibles dans la version interactive de cette page.',
      }, {
        path: '/a-propos',
        title: 'À propos | Les Courriers du Cœur',
        description: 'Un espace indépendant d’écriture et d’entraide sous pseudonyme.',
        heading: 'À propos',
        body: 'Un projet indépendant d’écriture et d’entraide porté par Anne-Laure. Les échanges ne remplacent ni les soins ni les services d’urgence.',
      }, cafePage, {...help, body: help.intro + ' Ces numéros concernent la France.'}, {
        path: '/plumes',
        title: 'La Plume du Jour | Les Courriers du Cœur',
        description: 'Chaque jour, quelques mots pour réfléchir, ressentir et partager. Retrouvez les Plumes du Jour des Courriers du Cœur.',
        heading: 'La Plume du Jour',
        body: 'Quelques mots pour réfléchir, ressentir et partager, à découvrir selon vos envies.',
      }, {
        path: '/ressources',
        title: 'Exercices gratuits pour mieux vivre ses émotions | Les Courriers du Cœur',
        description: 'Trois exercices gratuits et sans inscription pour prendre du recul sur les ruminations, reconnaître ses émotions et distinguer ce qui dépend de soi.',
        heading: 'Les Ressources du Cœur',
        body: 'Comprendre ce que l’on ressent, retrouver des repères et avancer à son rythme.\n\nMon cerveau tourne en boucle : cinq minutes pour prendre du recul sur une pensée qui revient.\n\nMa météo intérieure : reconnaître ce que vous ressentez, sans vous juger.\n\nJe fais le tri : faire la différence entre agir, influencer et accepter une limite.\n\nGratuit, sans inscription. Ces outils d’introspection ne remplacent pas un accompagnement médical ou psychologique.',
      }]
      const guides = JSON.parse(await readFile(join(process.cwd(), 'src/data/themeGuides.json'), 'utf8')) as Record<string, { title: string; paragraphs: string[]; seoTitle: string; faq?: [string, string][]; relatedGuides?: string[] }>
      // Les descriptions et introductions proviennent des pages réelles, sans duplication manuelle.
      const re = /^\s*\{ slug: '([^']+)', name: '([^']+)', intro: '(.*)' \},?\s*$/gm
      for (const match of source.matchAll(re)) {
        entries.push({
          path: '/themes/' + match[1],
          title: guides[match[1]]?.seoTitle || match[2] + ' | Courriers du Cœur',
          description: (descriptions[match[1]] || match[3]).slice(0, 160),
          heading: match[2],
          relatedGuides: guides[match[1]]?.relatedGuides,
          body: match[3] + '\n\n' + (guides[match[1]] ? guides[match[1]].title + '\n\n' + guides[match[1]].paragraphs.join('\n\n') + '\n\n' + (guides[match[1]].faq || []).map(([question, answer]) => question + '\n' + answer).join('\n\n') : ''),
        })
      }
      const config = JSON.parse(await readFile(join(process.cwd(), 'vercel.json'), 'utf8')) as {
        redirects?: { source: string; destination: string; permanent?: boolean }[]
      }
      const guideRedirects = new Map(
        (config.redirects || [])
          .filter(({ source, destination, permanent }) => permanent && /^\/comprendre\/[a-z0-9-]+$/.test(source)
            && destination === '/guides/' + source.slice('/comprendre/'.length))
          .map(({ source, destination }) => [source, destination]),
      )
      if (!guideRedirects.has('/comprendre/solitude-affective-pourquoi-je-me-sens-seul')) {
        throw new Error('[SEO] Redirection permanente manquante pour le guide pilote de la solitude affective.')
      }
      const focusedArticles = JSON.parse(await readFile(join(process.cwd(), 'src/data/searchArticles.json'), 'utf8')) as {slug:string;title:string;description:string;sections:[string,string][]}[]
      for (const article of focusedArticles.filter(article => !guideRedirects.has('/comprendre/' + article.slug))) entries.push({
        path: '/comprendre/' + article.slug,
        title: article.title + ' | Les Courriers du Cœur',
        description: article.description.slice(0,160),
        heading: article.title,
        body: article.description + '\n\n' + article.sections.map(([heading,body])=>heading+'\n'+body).join('\n\n'),
      })
      for (const guide of focusedArticles) {
        entries.push({path:'/guides/'+guide.slug,title:guide.title+' | Les Courriers du Cœur',description:guide.description,heading:guide.title,body:guide.description+'\n\n'+guide.sections.map(([h,p])=>h+'\n'+p).join('\n\n')})
      }
      entries.push({
        path: '/ecrire',
        title: 'Écrire sous pseudonyme | Les Courriers du Cœur',
        description: 'Déposer votre témoignage sous pseudonyme, raconter votre vécu et échanger avec bienveillance après modération.',
        heading: 'Écrire votre courrier',
        body: 'Vous cherchez un endroit pour vous confier sans afficher votre identité ? Les Courriers du Cœur vous permettent de déposer un récit personnel sous pseudonyme, à votre rythme et sans jugement. Vous pouvez parler de solitude, de deuil, d’anxiété, de burn-out, de séparation, d’addiction ou de relations familiales difficiles. Votre témoignage est soumis à une modération avant sa publication. Il reste possible de lire les rubriques et les guides publics sans écrire de courrier. Les échanges entre membres ne remplacent pas les services médicaux, juridiques ou d’urgence. Vous restez libre de choisir ce que vous racontez et de ne pas partager de détails permettant de reconnaître des tiers. Pour les personnes qui préfèrent lire avant de témoigner, nos pages thématiques présentent les sujets abordés et nos guides publics proposent des repères. Il n’y a aucune obligation d’écrire pour chercher des informations sur un sujet qui vous touche.',
      })
      const themeEntries = entries.filter(e => e.path.startsWith('/themes/'))
      const guideEntries = entries.filter(e => e.path.startsWith('/guides/'))
      const entriesByPath = new Map(entries.map(entry => [entry.path, entry]))
      // Garder l’ordre des articles et pointer directement vers les guides migrés.
      const focusedEntries = focusedArticles.flatMap(({ slug }) => {
        const path = '/comprendre/' + slug
        const entry = entriesByPath.get(guideRedirects.get(path) || path)
        return entry ? [entry] : []
      })
      for (const entry of entries) {
        const canonical = base + entry.path
        const title = escapeHtml(entry.title)
        const desc = escapeHtml(entry.description)
        const related = entry.relatedGuides?.map(slug => {
          const guide = guideEntries.find(candidate => candidate.path === '/guides/' + slug)
          if (!guide) throw new Error('[SEO] Guide associé introuvable : ' + slug)
          return guide
        })
        const links = related ?? (entry.path === '/ressources' ? entries.filter(e => e.path === '/themes/anxiete-depression' || e.path === '/themes/confiance-estime-de-soi') : entry.path === '/ecrire' ? themeEntries : entry.path.startsWith('/guides/') ? guideEntries.filter(e=>e.path!==entry.path) : entry.path.startsWith('/comprendre/') ? focusedEntries.filter(e => e.path !== entry.path) : entry.path.startsWith('/themes/') ? focusedEntries.slice(0, 8) : [])
        const linkSection = links.length ? '<nav aria-label="Autres articles"><h2>' + (related ? 'Guides sur ce thème' : 'À découvrir également') + '</h2><ul>' + links.map(e => '<li><a href="' + escapeHtml(e.path) + '">' + escapeHtml(e.heading) + '</a></li>').join('') + '</ul></nav>' : ''
        const guideSection = entry.path.startsWith('/guides/')
          ? '<nav aria-label="Poursuivre la lecture"><ul>' + themeEntries
            .filter(theme => theme.relatedGuides?.includes(entry.path.slice('/guides/'.length)))
            .map(theme => '<li><a href="' + escapeHtml(theme.path) + '">' + escapeHtml(theme.heading) + '</a></li>').join('')
            + '<li><a href="/ressources">Découvrir les Ressources du Cœur</a></li></ul></nav>'
          : ''
        const writeLink = entry.path === '/guides/solitude-apres-divorce'
          ? '<p><a href="/ecrire">Mettre des mots sur l’après-divorce</a>. Vous pouvez écrire sous un pseudonyme, après avoir créé un compte.</p>'
          : entry.path === '/guides/perdre-un-parent-a-l-age-adulte'
            ? '<p>Vous pouvez aussi <a href="/ecrire">écrire sous un pseudonyme</a> à votre rythme.</p>'
            : ''
        const writeActions = entry.path === '/ecrire'
          ? '<p><a href="/compte?retour=ecrire&amp;mode=inscription">Créer mon compte pour écrire</a> · <a href="/compte?retour=ecrire">Me connecter pour écrire</a></p>'
          : ''
        const cafeLink = entry.path === cafePage.path ? '<p><a href="/compte?retour=cafe">' + escapeHtml(cafePage.cta) + '</a></p>' : ''
        const legalLinks = '<nav aria-label="Informations légales"><p><a href="/mentions-legales">Mentions légales</a> · <a href="/confidentialite">Confidentialité</a> · <a href="/regles-utilisation">Règles d’utilisation</a> · <a href="/a-propos">À propos</a></p></nav>'
        const visible = '<main style="max-width:900px;margin:50px auto;padding:24px;font-family:Georgia,serif;color:#654b3d"><h1>' + escapeHtml(entry.heading) + '</h1><p style="white-space:pre-wrap;line-height:1.8">' + escapeHtml(entry.body) + '</p>' + cafeLink + writeActions + writeLink + guideSection + linkSection + (entry.path === '/aide' ? helpDirectory + '<p><a href="/">Retour à l’accueil</a></p>' : helpLinks) + legalLinks + '</main>'
        const page = html
          .replace(/<title>[^<]*<\/title>/, '<title>' + title + '</title>')
          .replace(/(<meta name="description" content=")[^"]*(")/, '$1' + desc + '$2')
          .replace(/(<link rel="canonical" href=")[^"]*(")/, '$1' + canonical + '$2')
          .replace(/(<meta property="og:url" content=")[^"]*(")/, '$1' + canonical + '$2')
          .replace(/(<meta property="og:title" content=")[^"]*(")/, '$1' + title + '$2')
          .replace(/(<meta property="og:description" content=")[^"]*(")/, '$1' + desc + '$2')
          .replace(/(<meta name="twitter:title" content=")[^"]*(")/, '$1' + title + '$2')
          .replace(/(<meta name="twitter:description" content=")[^"]*(")/, '$1' + desc + '$2')
          .replace('<div id="root"></div>', '<div id="root">' + visible + '</div>')
        const folder = join(dist, entry.path.slice(1))
        await mkdir(folder, { recursive: true })
        await writeFile(join(folder, 'index.html'), page)
      }
      // Conserver uniquement les URLs de base et les thèmes publics.
      const fallbackXml = await readFile(join(process.cwd(), 'public/sitemap.xml'), 'utf8').catch(() => '')
      const fallbackPaths = [...fallbackXml.matchAll(/<loc>https:\/\/www\.lescourriersducoeur\.fr([^<]*)<\/loc>/g)]
        .map(match => match[1])
        .filter(path => path === '/' || path === '/ecrire' || /^\/themes\/[a-z0-9-]+$/.test(path))
      const sitemapEntries = new Map<string, { path: string; date?: string }>()
      for (const path of fallbackPaths) sitemapEntries.set(path, { path })
      for (const entry of [{ path: '/' }, { path: '/ecrire' }, ...entries]) sitemapEntries.set(entry.path, { path: entry.path, date: 'date' in entry ? entry.date : undefined })
      const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + [...sitemapEntries.values()].map(entry => '  <url><loc>' + escapeXml(base + entry.path) + '</loc>' + (entry.date && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) ? '<lastmod>' + entry.date + '</lastmod>' : '') + '</url>').join('\n')
        + '\n</urlset>\n'
      const expectedPaths = ['/', '/mentions-legales', '/regles-utilisation', '/confidentialite', '/a-propos', '/aide', '/ecrire', '/ressources', ...themeEntries.map(e => e.path), ...focusedEntries.map(e=>e.path)]
      for (const path of expectedPaths) {
        if (!sitemapEntries.has(path)) throw new Error('[SEO] URL manquante du sitemap : ' + path)
      }
      for (const [source, destination] of guideRedirects) {
        if (!sitemapEntries.has(destination) || sitemapEntries.has(source)) {
          throw new Error('[SEO] Le sitemap doit contenir uniquement la destination de la redirection : ' + destination)
        }
      }
      // Donner aussi une vraie version HTML à l'accueil : le crawler ne doit pas dépendre de JavaScript.
      const homeStart = '<p>Un espace pour écrire, lire, comprendre et échanger. Sous pseudonyme, à votre rythme, sans jugement.</p><ul><li><a href="/#tous-les-courriers">Les Courriers du Cœur</a> · témoigner</li><li><a href="/plumes">La Plume du Jour</a> · s’inspirer</li><li><a href="/cafe-du-coeur">Le Café du Cœur</a> · échanger</li><li><a href="/ressources">Les Ressources du Cœur</a> · avancer</li></ul><p><a href="/ecrire">Écrire sous un pseudonyme</a></p>'
      const homeGuides = '<h2>Des questions qui nous touchent</h2><ul><li><a href="/guides/solitude-affective-pourquoi-je-me-sens-seul">Se sentir seul, même entouré</a></li><li><a href="/guides/perdre-un-parent-a-l-age-adulte">Perdre un parent à l’âge adulte</a></li><li><a href="/guides/epuisement-emotionnel-comment-le-reconnaitre">Reconnaître l’épuisement émotionnel</a></li></ul>'
      const homeThemeLinks = '<ul>' + themeEntries.map(e => '<li><a href="' + escapeHtml(e.path) + '">' + escapeHtml(e.heading) + '</a></li>').join('') + '</ul>'
      const homeIntro = '<main style="max-width:920px;margin:40px auto;padding:24px;font-family:Georgia,serif;color:#654b3d;line-height:1.8"><h1>Les Courriers du Cœur</h1><p>S’exprimer. Comprendre. Avancer.</p>' + helpLinks + homeStart + '<p>Les témoignages et réponses sont publiés sous pseudonyme après modération. Les extraits sont publics, les courriers complets accessibles aux membres inscrits.</p><section id="tous-les-courriers"><h2>Lire les extraits et explorer les témoignages par thème</h2><p>Consultez nos rubriques et guides publics ; les extraits de courriers sont chargés en direct pour respecter leur statut de publication.</p>' + homeThemeLinks + '<p><a href="/compte">Se connecter ou créer un compte</a></p></section>' + homeGuides + '<p><a href="/mentions-legales">Mentions légales</a> · <a href="/confidentialite">Confidentialité</a> · <a href="/regles-utilisation">Règles d’utilisation</a> · <a href="/a-propos">À propos</a></p><h2>Nos engagements</h2><p>Un espace d’entraide créé par Anne-Laure, professionnelle des ressources humaines. Les courriers et réponses sont modérés. Ce site ne remplace pas des soins ni les secours.</p></main>'
      const homeSchema = {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'Les Courriers du Cœur', url: base + '/', inLanguage: 'fr-FR', description: 'Témoignages sous pseudonyme et articles documentés sur les épreuves de la vie.' },
          { '@type': 'Organization', name: 'Les Courriers du Cœur', url: base + '/' },
        ],
      }
      const homeHtml = html.replace('<div id="root"></div>', '<div id="root">' + homeIntro + '</div>')
        .replace('</head>', '<script type="application/ld+json">' + JSON.stringify(homeSchema).replace(/</g, '\\u003c') + '</script></head>')
      await writeFile(join(dist, 'index.html'), homeHtml)
      await writeFile(join(dist, 'sitemap.xml'), sitemap)
      if (themeEntries.length !== 15) throw new Error('[SEO] Pages thématiques manquantes')
      console.log('[SEO] ' + entries.length + ' pages statiques générées et sitemap mis à jour.')
    },
  }
}

export default defineConfig({ plugins: [react(), seoPages()] })
