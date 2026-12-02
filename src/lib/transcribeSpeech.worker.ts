import { env, pipeline } from '@huggingface/transformers'

env.allowLocalModels = false
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1
  env.backends.onnx.wasm.wasmPaths = undefined
}

self.onmessage = async (event: MessageEvent<Float32Array>) => {
  try {
    const transcribe = await pipeline('automatic-speech-recognition', 'Xenova/whisper-base', {
      device: 'wasm',
      dtype: 'q8',
      revision: '64da57285918e20ea79ea5c88eed7197933abaa8',
    })
    self.postMessage({ ready: true })
    const result = await transcribe(event.data, { language: 'french', task: 'transcribe', return_timestamps: false })
    self.postMessage({ text: Array.isArray(result) ? result[0]?.text ?? '' : result.text })
  } catch {
    self.postMessage({ error: true })
  }
}
