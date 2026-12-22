// Neuronal inference adapter for the local reading worker.
// SPDX-License-Identifier: GPL-3.0-or-later
export function phonemeIds(reader, text, config) {
  const map = config.phoneme_id_map
  const ids = [...map['^'], ...map['_']]
  const append = (p) => { if (map[p]) ids.push(...map[p], ...map['_']) }
  // eSpeak omits punctuation from its IPA output; keep punctuation in the
  // model input so the neural voice can distinguish questions and pauses.
  const chunks = text.match(/[^,;:.!?…]+|[,;:.!?…]+/gu) || [text]
  for (const chunk of chunks) {
    if (/^[,;:.!?…]+$/u.test(chunk)) {
      for (const p of chunk.replace(/…/g, '...')) append(p)
      continue
    }
    const ipa = reader.phonemes(chunk.trim(), { voice: config.espeak.voice }).trim().replace(/\s+/gu, ' ')
    if (chunk.startsWith(' ') && ipa) append(' ')
    for (const p of ipa) append(p)
  }
  ids.push(...map['$'])
  return BigInt64Array.from(ids, BigInt)
}

export async function synthesizeNeural(ort, session, reader, config, text) {
  const ids = phonemeIds(reader, text, config)
  const inputs = {
    input: new ort.Tensor('int64', ids, [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
    scales: new ort.Tensor('float32', Float32Array.of(config.inference.noise_scale, 1.06, config.inference.noise_w), [3]),
  }
  let outputs
  try {
    outputs = await session.run(inputs)
    const raw = outputs.output.data
    // Keep an independent PCM buffer so ORT can release its tensors.
    const samples = Float32Array.from(raw)
    let peak = 0
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
    if (!Number.isFinite(peak) || peak === 0) throw new Error('Empty audio')
    const gain = Math.min(3, 0.9 / peak)
    for (let i = 0; i < samples.length; i++) samples[i] *= gain
    return { samples, sampleRate: config.audio.sample_rate }
  } finally {
    for (const tensor of Object.values(inputs)) tensor.dispose?.()
    if (outputs) for (const tensor of Object.values(outputs)) tensor.dispose?.()
  }
}

export async function loadNeural() {
  const root = new URL('./neural-v1/', import.meta.url)
  const ort = await import(new URL('ort.wasm.min.mjs', root).href)
  ort.env.wasm.numThreads = 1 // works without cross-origin isolation
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmPaths = root.href
  const response = await fetch(new URL('voice.onnx.json', root), { credentials: 'same-origin' })
  if (!response.ok) throw new Error('Voice config unavailable')
  const config = await response.json()
  // Only static assets are retrieved. The words being spoken remain in memory.
  const session = await ort.InferenceSession.create(new URL('voice.onnx', root).href, { executionProviders: ['wasm'] })
  return { ort, session, config }
}
