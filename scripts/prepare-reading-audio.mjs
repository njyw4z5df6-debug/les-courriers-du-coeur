import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = dirname(fileURLToPath(import.meta.resolve('@spelling-creator/spellophone/package.json')))
const out = 'dist/lecture-audio'
const files = [
  'LICENSE',
  'dist/browser.js', 'dist/wasm2js.js',
  ...(await readdir(join(pkg, 'dist'))).filter(name => /^core-.*\.js$/.test(name)).map(name => 'dist/' + name),
  'wasm/espeak-ng.js', 'wasm/espeak-ng.wasm', 'wasm/espeak-ng.legacy.js', 'wasm/espeak-ng.legacy.wasm.js',
  'espeak-ng-data/manifest.json', 'espeak-ng-data/core.bin.gz', 'espeak-ng-data/en_dict.gz', 'espeak-ng-data/fr_dict.gz'
]
for (const name of files) {
  const target = join(out, name)
  await mkdir(dirname(target), { recursive: true })
  await copyFile(join(pkg, name), target)
}
await copyFile('scripts/reading-audio-worker.mjs', join(out, 'worker.mjs'))
await copyFile('scripts/reading-audio-notice.txt', join(out, 'NOTICE.txt'))
