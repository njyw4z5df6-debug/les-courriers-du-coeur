export const christmasCardsPath = '/cartes-de-l-avenir'

// Keep the campaign dates in sync with public/cartes-de-l-avenir/tirage.js.
export function isChristmasCardsSeason(now = new Date()) {
  const values = new Intl.DateTimeFormat('fr-FR', {
    year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Europe/Paris',
  }).formatToParts(now)
  const part = (type: 'year' | 'month' | 'day') => Number(values.find((value) => value.type === type)?.value)
  return part('year') === 2026 && part('month') === 12 && part('day') >= 9
}
