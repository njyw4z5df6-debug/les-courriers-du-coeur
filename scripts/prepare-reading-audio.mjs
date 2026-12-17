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

// Pin the voice revision and hashes. The browser never contacts the model host.
const { createHash } = await import('node:crypto')
const { createReadStream } = await import('node:fs')
const { execFileSync } = await import('node:child_process')
const neural = join(out, 'neural-v1')
await mkdir(neural, { recursive: true })
const ort = dirname(fileURLToPath(import.meta.resolve('onnxruntime-web')))
await copyFile("scripts/onnxruntime-license.txt", join(neural, "ONNX-LICENSE.txt"))
for (const name of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile(join(ort, name), join(neural, name))
}
const modelURL = 'https://huggingface.co/rhasspy/piper-voices/resolve/614fc090ceb399b07c52e6c9e4c8cc6523a44b9f/fr/fr_FR/siwis/medium/'
const assets = [
  ['voice.onnx', 'fr_FR-siwis-medium.onnx', 'b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef'],
  ['voice.onnx.json', 'fr_FR-siwis-medium.onnx.json', '3b3efdbcdcae930c40d8255527170ec5c87bf05e510b67f53d75fd028df40f43']
]
for (const [file, upstream, expected] of assets) {
  const target = join(neural, file)
  if (process.env.PIPER_MODEL_DIR) await copyFile(join(process.env.PIPER_MODEL_DIR, file), target)
  else execFileSync('curl', ['-fsSL', '--retry', '2', '--max-time', '180', '-o', target, modelURL + upstream], { stdio: 'inherit' })
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(target)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw new Error('Neural voice asset checksum mismatch: ' + file)
}
await copyFile('scripts/piper-neural.mjs', join(out, 'piper-neural.mjs'))
