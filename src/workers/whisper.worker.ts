import { pipeline, env } from '@huggingface/transformers';
import { timedRecognition, type Recognition } from '../utils/whisperResult';

env.allowLocalModels = false;
env.useBrowserCache = true;

type Request = { type: 'transcribe'; audio: Float32Array; modelId: string; language: string };
type Recognizer = (audio: Float32Array, options: Record<string, unknown>) => Promise<Recognition>;
let cachedPipeline: Recognizer | null = null;
let cachedModelId = '';

self.addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  if (data.type !== 'transcribe') return;
  const { audio, modelId, language } = data;
  try {
    if (!cachedPipeline || cachedModelId !== modelId) {
      self.postMessage({ type: 'status', message: `Cargando Whisper ${modelId}…` });
      const recognizer = await pipeline('automatic-speech-recognition', modelId, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            const progress = Math.round(info.progress);
            self.postMessage({
              type: 'progress',
              progress,
              message: `Descargando Whisper (${progress}%)…`,
            });
          }
        },
      });
      cachedPipeline = recognizer as unknown as Recognizer;
      cachedModelId = modelId;
    }
    self.postMessage({ type: 'status', message: 'Transcribiendo voz localmente con Whisper…' });
    const options = {
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
      do_sample: false,
      ...(language && language !== 'auto' ? { language } : {}),
    };
    // Transformers.js backends differ in beam-search support. Try higher-quality
    // decoding only for Base and fall back to the supported greedy path.
    let result: Recognition | undefined;
    if (modelId.endsWith('/whisper-base')) {
      try {
        result = await cachedPipeline(audio, {
          ...options,
          num_beams: 3,
          return_timestamps: 'word',
        });
      } catch {
        /* Retry with the original decoder below. */
      }
    }
    if (!result) {
      try {
        result = await cachedPipeline(audio, { ...options, return_timestamps: 'word' });
      } catch {
        result = await cachedPipeline(audio, { ...options, return_timestamps: true });
      }
    }
    if (!result.chunks?.length && result.text.trim()) {
      try {
        const segmented = await cachedPipeline(audio, { ...options, return_timestamps: true });
        if (
          segmented.chunks?.some((c) => c.text.trim()) &&
          segmented.text.trim() === result.text.trim()
        )
          result = segmented;
      } catch {
        /* Keep recognized text even if alignment is unavailable. */
      }
    }
    self.postMessage({ type: 'result', ...timedRecognition(result, audio.length / 16000) });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'Error ejecutando Whisper local',
    });
  }
});
