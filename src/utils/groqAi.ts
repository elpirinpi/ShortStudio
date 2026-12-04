/**
 * Integración opcional con la API de Groq (nube):
 *
 * 1. Transcripción con Whisper alojado (whisper-large-v3 / -turbo): la misma
 *    entrada (PCM 16 kHz mono) que usa el Whisper local, pero enviada en
 *    ventanas WAV de 300 s (300 s × 32 KB/s ≈ 9,6 MB, por debajo del límite
 *    de 25 MB del plan gratis). Devuelve palabras con tiempos para reusar el
 *    agrupado en segmentos del pipeline local.
 * 2. Detección de momentos con un modelo de texto: recibe la transcripción
 *    con marcas de tiempo y elige los mejores cortes para formato corto.
 *
 * Todo es opcional y con respaldo: cualquier fallo (sin red, clave inválida,
 * límite alcanzado) lanza un error y el llamador sigue con el motor local.
 */
import type { GroqConfig, ProjectConfig, TranscriptSegment } from '../types/editor';

const GROQ_API_BASE = 'https://api.groq.com/openai/v1';
/**
 * Modelos de texto a intentar, en orden. Según la documentación oficial
 * de Groq, los gpt-oss son modelos de Producción y qwen/qwen3.8-27b es
 * Preview («solo para evaluación, no usar en producción», el más caro y
 * con menor salida máxima), así que los gpt-oss van primero y qwen queda
 * de respaldo (es el que el plan gratis de la propietaria ofrece hoy,
 * confirmado en su consola). Si un modelo responde «no disponible»
 * (400/404), se prueba el siguiente.
 */
export const GROQ_CHAT_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
] as const;
export const GROQ_CHAT_MODEL = GROQ_CHAT_MODELS[0];
const GROQ_WINDOW_SECONDS = 300;
/** Solape entre ventanas consecutivas, como recomienda la guía de Groq. */
export const GROQ_OVERLAP_SECONDS = 10;

/** Inicios (en segundos) de las ventanas de transcripción con solape. */
export function groqWindowStarts(totalSeconds: number): number[] {
  const step = GROQ_WINDOW_SECONDS - GROQ_OVERLAP_SECONDS;
  const starts: number[] = [0];
  // Solo se abre otra ventana si a la última le queda audio por cubrir;
  // una ventana que solo repitiera el solape sería una llamada inútil.
  while (starts[starts.length - 1] + GROQ_WINDOW_SECONDS < totalSeconds) {
    starts.push(starts[starts.length - 1] + step);
  }
  return starts;
}

/** Primer modelo de texto de la lista que la cuenta puede usar, o null. */
export function pickGroqChatModel(availableIds: string[]): string | null {
  const set = new Set(availableIds);
  return GROQ_CHAT_MODELS.find((m) => set.has(m)) ?? null;
}

export interface GroqConnectionTest {
  ok: boolean;
  detail: string;
  chatModel: string | null;
}

/**
 * Prueba la clave contra Groq y comprueba qué modelos puede usar la
 * cuenta (transcripción y texto), para que un problema se vea en Ajustes
 * y no como un respaldo silencioso al crear un proyecto.
 */
export async function testGroqConnection(apiKey: string): Promise<GroqConnectionTest> {
  const key = apiKey.trim();
  if (!key) return { ok: false, detail: 'Pega primero tu clave de Groq.', chatModel: null };
  let resp: Response;
  try {
    resp = await fetch(`${GROQ_API_BASE}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return {
      ok: false,
      detail: 'Sin conexión con Groq (revisa tu internet; en algunas redes solo responde con VPN).',
      chatModel: null,
    };
  }
  if (resp.status === 401) {
    return {
      ok: false,
      detail: 'Groq rechazó la clave. Crea una nueva en console.groq.com/keys y pégala completa.',
      chatModel: null,
    };
  }
  if (!resp.ok) {
    return { ok: false, detail: `Groq respondió ${resp.status}.`, chatModel: null };
  }
  const data = (await resp.json().catch(() => null)) as {
    data?: Array<{ id?: string }>;
  } | null;
  const ids = (data?.data ?? []).map((m) => m.id).filter((x): x is string => !!x);
  const hasStt = ids.some((id) => id.startsWith('whisper-large-v3'));
  const chatModel = pickGroqChatModel(ids);
  if (!hasStt && !chatModel) {
    return {
      ok: false,
      detail: 'La clave funciona, pero tu plan de Groq no ofrece los modelos que la app usa.',
      chatModel: null,
    };
  }
  if (!hasStt) {
    return {
      ok: false,
      detail: 'La clave funciona, pero tu plan no ofrece Whisper para transcribir.',
      chatModel,
    };
  }
  if (!chatModel) {
    return {
      ok: true,
      detail:
        'Clave válida: la transcripción en la nube funcionará. La elección de momentos con IA no está en tu plan; se usarán las señales locales.',
      chatModel: null,
    };
  }
  return {
    ok: true,
    detail: `Clave válida. Transcripción en la nube lista y momentos con IA usando ${chatModel}.`,
    chatModel,
  };
}

/** Codifica PCM Float32 (16 kHz mono) como WAV PCM de 16 bits. */
export function encodeWav16kMono(pcm: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 16000, true);
  view.setUint32(28, 16000 * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

type GroqChunk = { timestamp: [number, number | null]; text: string };

interface GroqTranscriptionResponse {
  text?: string;
  words?: Array<{ word: string; start: number; end: number }>;
  segments?: Array<{ start: number; end: number; text: string }>;
}

/** Mensaje legible de un error HTTP de Groq a partir de su cuerpo JSON. */
export function describeGroqHttpError(status: number, bodyText: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = parsed?.error?.message?.trim() || '';
  } catch {
    // Sin JSON válido: se usa el texto crudo más abajo.
  }
  if (!detail) detail = bodyText.trim().slice(0, 200);
  return detail ? `Groq respondió ${status}: ${detail}` : `Groq respondió ${status}`;
}

const GROQ_NETWORK_HINT =
  'Sin conexión con Groq: la petición no llegó. Revisa tu internet; en algunas redes Groq solo responde con VPN.';

/**
 * Transcribe el PCM completo con Groq, ventana a ventana, y devuelve el
 * texto y los fragmentos con tiempos ya desplazados a la línea global,
 * listos para `groupWhisperChunksIntoSegments`.
 */
export async function transcribePcmWithGroq(
  pcm16k: Float32Array,
  cfg: GroqConfig,
  language: string,
  onProgress: (pct: number, label: string) => void,
): Promise<{ text: string; chunks: GroqChunk[] }> {
  const windowSamples = GROQ_WINDOW_SECONDS * 16000;
  const totalSeconds = pcm16k.length / 16000;
  const starts = groqWindowStarts(totalSeconds);
  const windowCount = starts.length;
  const allChunks: GroqChunk[] = [];

  // La vía principal pasa por el servidor local de la app, que comprime
  // la ventana con FFmpeg (Opus ~0,9 MB en vez de los 9,6 MB del WAV)
  // antes de subirla: en conexiones lentas el WAV moría en la primera
  // ventana. Sin servidor local (modo web) se sube directo a Groq.
  let useServerRoute = true;

  const transcribeWindowDirect = async (
    windowPcm: Float32Array,
  ): Promise<GroqTranscriptionResponse> => {
    const form = new FormData();
    form.append('file', encodeWav16kMono(windowPcm), 'audio.wav');
    form.append('model', cfg.sttModel);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('timestamp_granularities[]', 'segment');
    if (language && language !== 'auto') form.append('language', language);
    const resp = await fetch(`${GROQ_API_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(240_000),
    });
    if (!resp.ok) {
      throw new Error(describeGroqHttpError(resp.status, await resp.text().catch(() => '')));
    }
    return (await resp.json()) as GroqTranscriptionResponse;
  };

  let bridgeDown = false;
  const transcribeWindow = async (windowPcm: Float32Array): Promise<GroqTranscriptionResponse> => {
    if (useServerRoute) {
      try {
        const params = new URLSearchParams({ model: cfg.sttModel });
        if (language) params.set('language', language);
        const resp = await fetch(`/api/groq/transcribe?${params.toString()}`, {
          method: 'POST',
          headers: { 'x-groq-key': cfg.apiKey, 'Content-Type': 'audio/wav' },
          body: encodeWav16kMono(windowPcm),
          signal: AbortSignal.timeout(300_000),
        });
        if (resp.status === 404) {
          useServerRoute = false; // Sin servidor local: subida directa.
          bridgeDown = true;
        } else if (!resp.ok) {
          const payload = (await resp.json().catch(() => null)) as { error?: string } | null;
          throw new Error(payload?.error || `El puente local respondió ${resp.status}.`);
        } else {
          return (await resp.json()) as GroqTranscriptionResponse;
        }
      } catch (err) {
        if (err instanceof TypeError) {
          useServerRoute = false; // El puente no responde: se prueba directo.
          bridgeDown = true;
        } else {
          throw err;
        }
      }
    }
    try {
      return await transcribeWindowDirect(windowPcm);
    } catch (err) {
      if (err instanceof TypeError) {
        throw new Error(
          bridgeDown
            ? 'El puente local de la app no respondió y la subida directa a Groq tampoco llegó. Si acabas de actualizar, cierra la app por completo y vuelve a abrirla.'
            : GROQ_NETWORK_HINT,
          { cause: err },
        );
      }
      throw err;
    }
  };

  for (let w = 0; w < windowCount; w++) {
    const offsetSec = starts[w];
    const startSample = Math.floor(offsetSec * 16000);
    const windowPcm = pcm16k.subarray(startSample, startSample + windowSamples);
    // Zona de propiedad de esta ventana: con el solape, cada ventana
    // «posee» hasta la mitad del solape con la siguiente; las palabras
    // del borde se quedan de una sola ventana y no se duplican.
    const ownFrom = offsetSec + (w > 0 ? GROQ_OVERLAP_SECONDS / 2 : 0);
    const nextStart = starts[w + 1];
    const ownTo = nextStart !== undefined ? nextStart + GROQ_OVERLAP_SECONDS / 2 : Infinity;
    onProgress(
      Math.round((w / windowCount) * 100),
      windowCount > 1
        ? `Transcribiendo con Groq (parte ${w + 1} de ${windowCount})...`
        : 'Transcribiendo con Groq...',
    );

    let data: GroqTranscriptionResponse;
    try {
      data = await transcribeWindow(windowPcm);
    } catch (err) {
      // Un tropiezo de red en una ventana no debe tumbar toda la
      // transcripción: se reintenta una vez antes de rendirse.
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('no pudo contactar') || msg.startsWith('Sin conexión')) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        data = await transcribeWindow(windowPcm);
      } else {
        throw err;
      }
    }

    if (data.words && data.words.length > 0) {
      for (const wd of data.words) {
        const text = (wd.word || '').trim();
        if (!text) continue;
        const absStart = wd.start + offsetSec;
        if (absStart < ownFrom || absStart >= ownTo) continue;
        allChunks.push({
          text,
          timestamp: [absStart, typeof wd.end === 'number' ? wd.end + offsetSec : null],
        });
      }
    } else if (data.segments && data.segments.length > 0) {
      for (const seg of data.segments) {
        const text = (seg.text || '').trim();
        if (!text) continue;
        const absStart = seg.start + offsetSec;
        if (absStart < ownFrom || absStart >= ownTo) continue;
        allChunks.push({
          text,
          timestamp: [absStart, typeof seg.end === 'number' ? seg.end + offsetSec : null],
        });
      }
    }
  }

  onProgress(100, 'Transcripción de Groq recibida.');
  if (allChunks.length === 0) throw new Error('Groq no devolvió palabras con tiempos');
  return { text: allChunks.map((c) => c.text).join(' '), chunks: allChunks };
}

export interface AiMoment {
  start: number;
  end: number;
  title: string;
  reason: string;
  score: number;
}

/**
 * Valida y acota los momentos que devuelve el modelo: números finitos,
 * dentro del vídeo, duración razonable según el formato pedido, sin
 * solapamientos fuertes y como máximo la cantidad pedida. Función pura.
 */
export function validateAiMoments(
  raw: unknown,
  duration: number,
  config: ProjectConfig,
): AiMoment[] {
  if (!Array.isArray(raw) || duration <= 0) return [];

  const minDesired =
    config.targetDuration === '<30s' ? 10 : config.targetDuration === '30-60s' ? 20 : 12;
  const maxDesired =
    config.targetDuration === '<30s' ? 30 : config.targetDuration === '30-60s' ? 65 : 50;
  const hardMin = Math.min(8, duration);
  const requested = Math.round(config.clipCount ?? 5);
  const maxClips = Math.min(20, Math.max(1, Number.isNaN(requested) ? 5 : requested));

  const focusStart =
    typeof config.focusStartSec === 'number' && config.focusStartSec >= 0
      ? config.focusStartSec
      : null;
  const focusEnd =
    focusStart !== null && typeof config.focusEndSec === 'number' && config.focusEndSec > focusStart
      ? config.focusEndSec
      : null;
  const inFocus = (m: { start: number; end: number }): boolean => {
    if (focusStart === null) return true;
    if (focusEnd === null) return m.end > focusStart;
    return Math.min(m.end, focusEnd) - Math.max(m.start, focusStart) > 0;
  };

  const cleaned: AiMoment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    let start = Number(rec.start);
    let end = Number(rec.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) continue; // rango invertido: es basura, no un momento corto
    start = Math.max(0, Math.min(start, Math.max(0, duration - hardMin)));
    end = Math.max(start, Math.min(end, duration));
    if (end - start > maxDesired) end = start + maxDesired;
    if (end - start < minDesired) end = Math.min(duration, start + minDesired);
    if (end - start < hardMin) continue;
    const scoreRaw = Number(rec.score);
    cleaned.push({
      start: Number(start.toFixed(1)),
      end: Number(end.toFixed(1)),
      title: typeof rec.title === 'string' ? rec.title.trim().slice(0, 90) : '',
      reason: typeof rec.reason === 'string' ? rec.reason.trim().slice(0, 240) : '',
      score: Number.isFinite(scoreRaw) ? Math.max(0, Math.min(100, scoreRaw)) : 70,
    });
  }

  // Si el usuario marcó un tramo, los momentos de fuera solo se usan si el
  // modelo no encontró ninguno dentro.
  const focused = cleaned.filter(inFocus);
  const pool = focusStart !== null && focused.length > 0 ? focused : cleaned;

  pool.sort((a, b) => b.score - a.score);
  const selected: AiMoment[] = [];
  for (const cand of pool) {
    if (selected.length >= maxClips) break;
    const overlaps = selected.some(
      (s) =>
        Math.min(s.end, cand.end) - Math.max(s.start, cand.start) > (cand.end - cand.start) * 0.35,
    );
    if (!overlaps) selected.push(cand);
  }
  return selected;
}

/** Presupuesto de caracteres de transcripción para el prompt de momentos. */
export const GROQ_PROMPT_TRANSCRIPT_MAX_CHARS = 16_000;

/**
 * Une segmentos en líneas de hasta ~15 s para el prompt. Si el total
 * supera el presupuesto, se muestrean líneas repartidas por todo el
 * vídeo: en el plan gratis el límite es de 8.000 tokens por minuto y
 * una petición que lo supera recibe un 413 que no se arregla esperando
 * ni cambiando de modelo; hay que acortar la petición conservando la
 * cobertura completa del vídeo.
 */
export function buildPromptLines(
  transcript: TranscriptSegment[],
  maxChars: number = GROQ_PROMPT_TRANSCRIPT_MAX_CHARS,
): string {
  const lines: string[] = [];
  let bufStart: number | null = null;
  let bufEnd = 0;
  let bufText: string[] = [];
  const flush = () => {
    if (bufStart === null || bufText.length === 0) return;
    lines.push(`[${bufStart.toFixed(1)}-${bufEnd.toFixed(1)}] ${bufText.join(' ')}`);
    bufStart = null;
    bufText = [];
  };
  for (const seg of transcript) {
    if (bufStart === null) bufStart = seg.start;
    bufText.push(seg.text);
    bufEnd = seg.end;
    if (bufEnd - bufStart >= 15) flush();
  }
  flush();
  const full = lines.join('\n');
  if (full.length <= maxChars || lines.length <= 2) return full;
  const avgLine = full.length / lines.length;
  const keepCount = Math.max(2, Math.floor(maxChars / avgLine));
  const step = lines.length / keepCount;
  const picked: string[] = [];
  for (let i = 0; i < keepCount; i++) {
    picked.push(lines[Math.min(lines.length - 1, Math.floor(i * step))]);
  }
  // El final del vídeo siempre queda representado.
  if (picked[picked.length - 1] !== lines[lines.length - 1]) {
    picked[picked.length - 1] = lines[lines.length - 1];
  }
  return picked.join('\n');
}

/** Esquema de Structured Outputs para la elección de momentos. */
const MOMENTS_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clips'],
  properties: {
    clips: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'title', 'reason', 'score'],
        properties: {
          start: { type: 'number' },
          end: { type: 'number' },
          title: { type: 'string' },
          reason: { type: 'string' },
          score: { type: 'number' },
        },
      },
    },
  },
} as const;

/**
 * Pide al modelo de texto de Groq los mejores momentos para formato corto.
 * Devuelve [] si el modelo no propone nada válido; lanza si la API falla.
 */
export async function detectMomentsWithGroq(
  transcript: TranscriptSegment[],
  duration: number,
  config: ProjectConfig,
  apiKey: string,
): Promise<AiMoment[]> {
  const requested = Math.round(config.clipCount ?? 5);
  const count = Math.min(20, Math.max(1, Number.isNaN(requested) ? 5 : requested));
  const rangeText =
    config.targetDuration === '<30s'
      ? 'entre 10 y 30 segundos'
      : config.targetDuration === '30-60s'
        ? 'entre 25 y 60 segundos'
        : 'entre 15 y 45 segundos';

  const focusParts: string[] = [];
  if (config.focusKeywords?.trim()) {
    focusParts.push(
      `El usuario pidió momentos sobre esto, priorízalos por encima de todo: «${config.focusKeywords.trim()}».`,
    );
  }
  if (typeof config.focusStartSec === 'number' && config.focusStartSec >= 0) {
    const hasta =
      typeof config.focusEndSec === 'number' && config.focusEndSec > config.focusStartSec
        ? ` y los ${config.focusEndSec} segundos`
        : '';
    focusParts.push(
      `El usuario marcó un tramo de impacto desde los ${config.focusStartSec} segundos${hasta}: elige los momentos dentro de ese tramo.`,
    );
  }

  const system =
    'Eres un editor experto en vídeos cortos verticales (Shorts, TikTok y Reels). ' +
    'Eliges momentos que funcionan solos fuera de contexto: gancho fuerte en los primeros 3 segundos, ' +
    'una idea completa con cierre, emoción, sorpresa o una frase memorable. ' +
    'Respondes SOLO con JSON válido, sin texto extra.';
  const user =
    `El vídeo dura ${duration.toFixed(1)} segundos. Elige los ${count} mejores momentos para clips cortos de ${rangeText} cada uno.\n` +
    (focusParts.length > 0 ? `${focusParts.join(' ')}\n` : '') +
    'Usa los tiempos de la transcripción (en segundos). No solapes momentos. ' +
    'El título debe ser corto y atractivo; el motivo, una frase breve en español.\n' +
    'Formato exacto: {"clips":[{"start":0,"end":0,"title":"...","reason":"...","score":0}]}\n\n' +
    `Transcripción:\n${buildPromptLines(transcript)}`;

  // Structured Outputs (lo que Groq recomienda para producción): los
  // gpt-oss garantizan el esquema con strict:true; qwen lo admite en
  // modo best-effort (strict:false). El razonamiento va al mínimo y
  // oculto para que no se coma el presupuesto de salida y trunque el
  // JSON (error 400 json_validate_failed, que es reintentable).
  const buildBody = (model: string) => {
    const isQwen = model.startsWith('qwen/');
    return {
      model,
      temperature: 0.3,
      max_completion_tokens: 2048,
      reasoning_effort: isQwen ? 'none' : 'low',
      reasoning_format: 'hidden',
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'momentos_clips',
          strict: !isQwen,
          schema: MOMENTS_JSON_SCHEMA,
        },
      },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    };
  };

  // Se prueban los modelos en orden: si el plan no ofrece uno (400/404),
  // se pasa al siguiente. Clave inválida (401) o petición demasiado
  // grande para el plan (413) cortan ahí: rotar no los arregla. Ante un
  // 429 se respeta la espera que pide Groq si es corta.
  let data: { choices?: Array<{ message?: { content?: string } }> } | null = null;
  let lastModelError = '';
  for (const model of GROQ_CHAT_MODELS) {
    let retried = false;
    for (;;) {
      const resp = await fetch(`${GROQ_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildBody(model)),
        signal: AbortSignal.timeout(120_000),
      });
      if (resp.ok) {
        data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        break;
      }
      const bodyText = await resp.text().catch(() => '');
      const errorDetail = describeGroqHttpError(resp.status, bodyText);
      if (resp.status === 401) throw new Error(errorDetail);
      if (resp.status === 413) {
        throw new Error(
          `La petición es demasiado grande para el plan de Groq y acortarla no bastó. ${errorDetail}`,
        );
      }
      if (resp.status === 429) {
        const retryAfter = Number(resp.headers.get('retry-after') || '');
        if (!retried && Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 15) {
          retried = true;
          await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
          continue;
        }
        throw new Error(errorDetail);
      }
      if (resp.status === 400 && bodyText.includes('json_validate_failed') && !retried) {
        retried = true;
        continue;
      }
      if (resp.status === 400 || resp.status === 404) {
        lastModelError = `el modelo ${model} no está disponible en tu plan (${errorDetail})`;
        break;
      }
      throw new Error(errorDetail);
    }
    if (data) break;
  }
  if (!data) {
    throw new Error(
      `Ningún modelo de texto de Groq está disponible (${lastModelError || 'sin detalle'})`,
    );
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }
  const clips = (parsed as { clips?: unknown })?.clips;
  return validateAiMoments(clips, duration, config);
}
