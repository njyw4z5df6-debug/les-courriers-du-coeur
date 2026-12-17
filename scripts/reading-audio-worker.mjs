// Standalone local speech engine adapter. SPDX-License-Identifier: GPL-3.0-or-later
import { createEspeak, toFloat32 } from './dist/browser.js'
let engine
let neural
self.onmessage = async ({ data }) => {
  const { text, chunk, natural } = data
  if (typeof text !== 'string' || text.length > 200 || !text.trim()) {
    self.postMessage({ error: true, chunk }); return
  }
  try {
    engine ||= createEspeak({
      dataUrl: new URL('./espeak-ng-data/', import.meta.url),
      languages: ['fr'],
      fallback: () => import('./dist/wasm2js.js')
    })
    const reader = await engine
    let samples, sampleRate
    if (natural) {
      const { loadNeural, synthesizeNeural } = await import('./piper-neural.mjs')
      neural ||= loadNeural()
      const { ort, session, config } = await neural
      ;({ samples, sampleRate } = await synthesizeNeural(ort, session, reader, config, text))
    } else {
      const result = reader.synthesize(text, { voice: 'fr-fr', rate: 155, volume: 100, endPause: true })
      samples = toFloat32(result.samples)
      sampleRate = result.sampleRate
    }
    self.postMessage({ samples, sampleRate, chunk }, [samples.buffer])
  } catch {
    // No text, stack traces or personal data in error reports.
    self.postMessage({ error: true, chunk })
  }
}
