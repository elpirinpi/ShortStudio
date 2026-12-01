import { describe, expect, it } from 'vitest';
import {
  buildPromptLines,
  describeGroqHttpError,
  encodeWav16kMono,
  groqWindowStarts,
  pickGroqChatModel,
  validateAiMoments,
} from '../src/utils/groqAi';
import type { TranscriptSegment } from '../src/types/editor';
import type { ProjectConfig } from '../src/types/editor';

function baseConfig(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    ratio: '9:16',
    framing: 'cover',
    targetDuration: '30-60s',
    language: 'es',
    subtitlePreset: 'mrbeast',
    generateProgressBar: true,
    autoFaceTrack: false,
    clipCount: 5,
    focusStartSec: null,
    focusEndSec: null,
    focusKeywords: '',
    ...overrides,
  };
}

describe('encodeWav16kMono', () => {
  it('produce un WAV PCM con cabecera RIFF y el tamaño correcto', async () => {
    const pcm = new Float32Array(16000); // 1 segundo de silencio
    const blob = encodeWav16kMono(pcm);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 16000 * 2);
    const buf = new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(...buf.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...buf.slice(8, 12))).toBe('WAVE');
  });

  it('recorta los valores fuera de rango sin romper el formato', async () => {
    const pcm = new Float32Array([2, -2, 0.5]);
    const blob = encodeWav16kMono(pcm);
    expect(blob.size).toBe(44 + 3 * 2);
  });
});

describe('describeGroqHttpError', () => {
  it('extrae el mensaje real del JSON de error de Groq', () => {
    const msg = describeGroqHttpError(400, '{"error":{"message":"model not found"}}');
    expect(msg).toBe('Groq respondió 400: model not found');
  });
  it('usa el texto crudo recortado si no hay JSON', () => {
    expect(describeGroqHttpError(502, 'Bad Gateway')).toBe('Groq respondió 502: Bad Gateway');
  });
  it('sin detalle devuelve solo el estado', () => {
    expect(describeGroqHttpError(500, '')).toBe('Groq respondió 500');
  });
});

describe('groqWindowStarts', () => {
  it('un vídeo corto usa una sola ventana', () => {
    expect(groqWindowStarts(120)).toEqual([0]);
    expect(groqWindowStarts(300)).toEqual([0]);
  });
  it('las ventanas avanzan con solape de 10 s (paso 290)', () => {
    expect(groqWindowStarts(301)).toEqual([0, 290]);
    expect(groqWindowStarts(900)).toEqual([0, 290, 580, 870]);
  });
  it('duración cero devuelve el inicio por defecto', () => {
    expect(groqWindowStarts(0)).toEqual([0]);
  });
});

describe('buildPromptLines', () => {
  const seg = (start: number, text: string): TranscriptSegment => ({
    start,
    end: start + 15,
    text,
  });
  it('incluye todas las líneas si caben en el presupuesto', () => {
    const out = buildPromptLines([seg(0, 'hola'), seg(15, 'mundo')], 16_000);
    expect(out).toContain('hola');
    expect(out).toContain('mundo');
  });
  it('muestrea repartido por todo el vídeo cuando no cabe (anti-413)', () => {
    const transcript: TranscriptSegment[] = [];
    for (let i = 0; i < 200; i++) transcript.push(seg(i * 15, `frase número ${i} con bastante texto`));
    const out = buildPromptLines(transcript, 2_000);
    expect(out.length).toBeLessThanOrEqual(2_200);
    expect(out).toContain('frase número 0');
    expect(out).toContain('frase número 199');
  });
});

describe('pickGroqChatModel', () => {
  it('elige gpt-oss-120b (Producción) aunque qwen también esté', () => {
    expect(
      pickGroqChatModel(['whisper-large-v3-turbo', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b'])
    ).toBe('openai/gpt-oss-120b');
  });

  it('cae a los modelos de respaldo en orden (20b y luego qwen)', () => {
    expect(pickGroqChatModel(['openai/gpt-oss-20b'])).toBe('openai/gpt-oss-20b');
    expect(pickGroqChatModel(['qwen/qwen3.8-27b'])).toBe('qwen/qwen3.8-27b');
  });

  it('devuelve null si ningún modelo de texto está disponible', () => {
    expect(pickGroqChatModel(['whisper-large-v3-turbo'])).toBeNull();
    expect(pickGroqChatModel([])).toBeNull();
  });
});

describe('validateAiMoments', () => {
  it('descarta entradas que no son una lista de momentos válidos', () => {
    expect(validateAiMoments(null, 600, baseConfig())).toEqual([]);
    expect(validateAiMoments('texto', 600, baseConfig())).toEqual([]);
    expect(
      validateAiMoments([{ start: 'x', end: 10 }, { start: 50, end: 40 }, null], 600, baseConfig())
    ).toEqual([]);
  });

  it('acota los momentos a la duración del vídeo y al largo del formato', () => {
    const out = validateAiMoments(
      [{ start: 550, end: 900, title: 'Final', reason: 'Cierre', score: 90 }],
      600,
      baseConfig()
    );
    expect(out).toHaveLength(1);
    expect(out[0].start).toBe(550);
    // 30-60s => máximo deseado 65 s
    expect(out[0].end).toBe(615 - 15); // 550 + 65 = 615, pero el vídeo termina en 600
    expect(out[0].end).toBeLessThanOrEqual(600);
  });

  it('alarga los momentos demasiado cortos hasta el mínimo del formato', () => {
    const out = validateAiMoments(
      [{ start: 100, end: 105, score: 80 }],
      600,
      baseConfig()
    );
    expect(out).toHaveLength(1);
    expect(out[0].end - out[0].start).toBe(20); // mínimo deseado de 30-60s
  });

  it('ordena por puntuación, evita solapamientos y respeta la cantidad pedida', () => {
    const raw = [
      { start: 0, end: 40, score: 60 },
      { start: 10, end: 50, score: 95 }, // solapa con el de mayor prioridad tras ordenar
      { start: 100, end: 140, score: 90 },
      { start: 200, end: 240, score: 85 },
      { start: 300, end: 340, score: 80 },
    ];
    const out = validateAiMoments(raw, 600, baseConfig({ clipCount: 3 }));
    expect(out).toHaveLength(3);
    expect(out[0].score).toBe(95);
    // El momento 0-40 (score 60) no entra: solapa con el de 95 y además sobra por cantidad
    expect(out.some((m) => m.start === 0)).toBe(false);
  });

  it('prioriza el tramo de impacto si el modelo propone momentos dentro', () => {
    const raw = [
      { start: 0, end: 40, score: 99 },
      { start: 320, end: 360, score: 60 },
    ];
    const out = validateAiMoments(
      raw,
      600,
      baseConfig({ focusStartSec: 300, focusEndSec: 420 })
    );
    expect(out).toHaveLength(1);
    expect(out[0].start).toBe(320);
  });

  it('conserva título y motivo recortados y la puntuación acotada', () => {
    const out = validateAiMoments(
      [{ start: 0, end: 40, title: '  Gancho  ', reason: 'Empieza fuerte', score: 140 }],
      600,
      baseConfig()
    );
    expect(out[0].title).toBe('Gancho');
    expect(out[0].reason).toBe('Empieza fuerte');
    expect(out[0].score).toBe(100);
  });
});
