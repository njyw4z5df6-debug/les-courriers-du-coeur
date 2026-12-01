import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const version = '2.3.0'
const download = 'https://addons.mozilla.org/firefox/downloads/file/4643560/grammalecte_fr-2.3.0.xpi'
const checksum = '443030004dbf62ecd5fc42f7b96872b96c9e3765f1cba4704a2a4170bb945256'
const target = 'dist/grammalecte'
const files = [
  'graphspell/helpers.js', 'graphspell/str_transform.js', 'graphspell/char_player.js',
  'graphspell/lexgraph_fr.js', 'graphspell/ibdawg.js', 'graphspell/spellchecker.js',
  'text.js', 'graphspell/tokenizer.js', 'graphspell/_dictionaries/fr-allvars.json',
  'fr/conj.js', 'fr/mfsp.js', 'fr/phonet.js', 'fr/cregex.js',
  'fr/gc_options.js', 'fr/gc_functions.js', 'fr/gc_rules.js', 'fr/gc_rules_graph.js', 'fr/gc_engine.js',
  'fr/conj_data.json', 'fr/phonet_data.json', 'fr/mfsp_data.json',
]
const scratch = mkdtempSync(join(tmpdir(), 'grammalecte-'))

try {
  const zip = join(scratch, 'engine.xpi')
  execFileSync('curl', ['-fsSL', '--retry', '2', '--max-time', '45', download, '-o', zip])
  const digest = createHash('sha256').update(readFileSync(zip)).digest('hex')
  if (digest !== checksum) throw new Error('Grammalecte archive checksum mismatch')

  for (const name of files) {
    const path = join(target, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, execFileSync('unzip', ['-p', zip, 'grammalecte/' + name], { maxBuffer: 8 * 1024 * 1024 }))
  }
  copyFileSync('scripts/grammalecte-license.txt', join(target, 'LICENSE.txt'))
  writeFileSync(join(target, 'README.txt'),
    'Grammalecte ' + version + '\nCorrecteur français par Olivier R. et Algoo\n' +
    'https://www.grammalecte.net/\nGPL-3.0-only (voir LICENSE.txt)\n\n' +
    'Fichiers JavaScript et dictionnaire distribués sans modification.\nArchive originale de cette version : ' + download + '\n')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
