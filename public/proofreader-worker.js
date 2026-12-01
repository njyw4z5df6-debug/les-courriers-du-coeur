/* global importScripts, helpers, conj, phonet, mfsp, gc_engine, postMessage, self */

let frenchSpelling

function loadEngine() {
  const root = new URL('/grammalecte/', self.location.origin)
  const scripts = [
    'graphspell/helpers.js', 'graphspell/str_transform.js', 'graphspell/char_player.js',
    'graphspell/lexgraph_fr.js', 'graphspell/ibdawg.js', 'graphspell/spellchecker.js',
    'graphspell/tokenizer.js', 'text.js', 'fr/conj.js', 'fr/mfsp.js', 'fr/phonet.js', 'fr/cregex.js',
    'fr/gc_options.js', 'fr/gc_functions.js', 'fr/gc_rules.js', 'fr/gc_rules_graph.js', 'fr/gc_engine.js',
  ]
  importScripts(...scripts.map(name => new URL(name, root).href))
  conj.init(helpers.loadFile(new URL('fr/conj_data.json', root).href))
  phonet.init(helpers.loadFile(new URL('fr/phonet_data.json', root).href))
  mfsp.init(helpers.loadFile(new URL('fr/mfsp_data.json', root).href))
  gc_engine.load('JavaScript', 'aHSL', new URL('graphspell/_dictionaries', root).href)
  frenchSpelling = gc_engine.getSpellChecker()
}

self.onmessage = ({ data: input }) => {
  try {
    if (!frenchSpelling) loadEngine()
    const corrections = []
    let offset = 0
    for (const line of input.split('\n')) {
      const grammar = gc_engine.parse(line, 'FR').map(item => ({
        start: item.nStart, end: item.nEnd, suggestions: item.aSuggestions,
      })).filter(item => item.suggestions.length > 0)

      for (const item of frenchSpelling.parseParagraph(line)) {
        const { nStart: start, nEnd: end, sValue } = item
        if (corrections.length + grammar.length >= 30) break
        if (grammar.some(item => item.start < end && item.end > start)) continue
        const options = frenchSpelling.suggest(sValue, 4).next().value ?? []
        if (options.length) grammar.push({ start, end, suggestions: options })
      }

      let previousEnd = 0
      for (const item of grammar.sort((a, b) => a.start - b.start)) {
        if (item.start < previousEnd || item.end <= item.start || item.end > line.length) continue
        const original = line.slice(item.start, item.end)
        const suggestions = [...new Set(item.suggestions.filter(value => value !== original))].slice(0, 4)
        if (!suggestions.length) continue
        corrections.push({ start: item.start + offset, end: item.end + offset, original, suggestions })
        previousEnd = item.end
        if (corrections.length >= 30) break
      }

      if (corrections.length >= 30) break
      offset += line.length + 1
    }
    postMessage({ corrections })
  } catch {
    postMessage({ failed: true })
  }
}
