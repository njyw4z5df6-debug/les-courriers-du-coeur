// Standalone local speech engine adapter. SPDX-License-Identifier: GPL-3.0-or-later
import { createEspeak, toFloat32 } from './dist/browser.js'
let engine
self.onmessage = async ({ data }) => {
  const { text } = data
  if (typeof text !== 'string' || text.length > 200 || !text.trim()) {
    self.postMessage({ error: true }); return
  }
  try {
    engine ||= createEspeak({
      dataUrl: new URL('./espeak-ng-data/', import.meta.url),
      languages: ['fr'],
      fallback: () => import('./dist/wasm2js.js')
    })
    const reader = await engine
    const result = reader.synthesize(text, { voice: 'fr-fr', rate: 155, volume: 100, endPause: true })
    const samples = toFloat32(result.samples)
    self.postMessage({ samples, sampleRate: result.sampleRate }, [samples.buffer])
  } catch {
    // No text, stack traces or personal data in error reports.
    self.postMessage({ error: true })
  }
}
