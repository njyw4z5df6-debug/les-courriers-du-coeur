export type Category = {
  name: string
  themeSlug?: string
  symbol: string
  tone: 'rose' | 'sand' | 'sage' | 'clay'
}

export const categories: Category[] = [
  { name: 'Addictions & Dépendances', symbol: '♡', tone: 'rose' },
  { name: 'Famille & Amitié', symbol: '⌂', tone: 'sand' },
  { name: 'Idées noires & détresse psychologique', symbol: '✧', tone: 'sage' },
  { name: 'Parentalité à distance', symbol: '❀', tone: 'rose' },
  { name: 'Deuil & Perte', symbol: '☼', tone: 'sand' },
  { name: 'Violences & Emprise', symbol: '☾', tone: 'clay' },
  { name: 'Anxiété, Dépression & Stress', symbol: '♧', tone: 'sage' },
  { name: 'Travail & Épuisement professionnel', symbol: '✦', tone: 'clay' },
  { name: 'Projets de vie & Nouveaux départs', symbol: '◎', tone: 'sand' },
  { name: 'Conflits familiaux / Séparation conjugale', symbol: '♢', tone: 'sage' },
  { name: 'Solitude & Isolement', themeSlug: 'solitude-isolement', symbol: '☽', tone: 'sand' },
  { name: 'Amour & Relations de couple', themeSlug: 'amour-relations-couple', symbol: '♡', tone: 'rose' },
  { name: 'Enfance & Blessures du passé', themeSlug: 'enfance-blessures-passe', symbol: '✿', tone: 'sage' },
  { name: 'Confiance & Estime de soi', themeSlug: 'confiance-estime-de-soi', symbol: '☆', tone: 'clay' },
  { name: 'Reconstruction & Résilience', themeSlug: 'reconstruction-resilience', symbol: '♧', tone: 'sand' },
]

const legacy: Record<string,string> = {"Addictions":"Addictions & Dépendances","Famille":"Famille & Amitié","Deuil":"Deuil & Perte","Violences":"Violences & Emprise","Anxiété / Dépression":"Anxiété, Dépression & Stress","Travail / Burn-out":"Travail & Épuisement professionnel","Projets de vie (expatriation)":"Projets de vie & Nouveaux départs"}
export const categoryLabel = (name: string) => legacy[name] || name
export const categoryStorage = (name: string) => Object.keys(legacy).find(key => legacy[key] === name) || name

export const categoryGuideSlugs: Partial<Record<string, string>> = {
  'Solitude & Isolement': 'solitude-affective-pourquoi-je-me-sens-seul',
  'Amour & Relations de couple': 'se-sentir-invisible-dans-son-couple',
  'Enfance & Blessures du passé': 'se-reconstruire-apres-enfance-difficile',
  'Confiance & Estime de soi': 'retrouver-confiance-apres-echec',
  'Reconstruction & Résilience': 'separation-conjugale-comment-se-reconstruire',
}
