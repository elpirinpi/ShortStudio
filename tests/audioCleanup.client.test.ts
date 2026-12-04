import { describe, expect, it } from 'vitest';
import {
  buildSpeechSegmentsFromSilences,
  detectFillerMarks,
  normalizeWordText,
  parseFillerList,
  subtractCutsFromSegments,
} from '../src/utils/audioCleanup';
import type { TranscriptSegment } from '../src/types/editor';

describe('normalizeWordText', () => {
  it('pasa a minúsculas y quita acentos y puntuación de los extremos', () => {
    expect(normalizeWordText('¡Éste!')).toBe('este');
    expect(normalizeWordText('  Camión, ')).toBe('camion');
    expect(normalizeWordText('O SEA')).toBe('o sea');
  });

  it('entradas vacías o solo puntuación dan cadena vacía', () => {
    expect(normalizeWordText('')).toBe('');
    expect(normalizeWordText('...')).toBe('');
  });
});

describe('parseFillerList', () => {
  it('las frases van antes que las palabras sueltas', () => {
    expect(parseFillerList('sea, o sea')).toEqual(['o sea', 'sea']);
  });

  it('normaliza, deduplica y descarta vacíos', () => {
    expect(parseFillerList(' Eh , eh, ,ESTE ')).toEqual(['este', 'eh']);
  });

  it('la lista por defecto contiene las muletillas esperadas', () => {
    const list = parseFillerList('eh, mmm, em, este, o sea, es decir');
    expect(list).toContain('o sea');
    expect(list).toContain('es decir');
    expect(list.indexOf('o sea')).toBeLessThan(list.indexOf('eh'));
  });

  it('texto vacío produce lista vacía', () => {
    expect(parseFillerList('')).toEqual([]);
  });
});

describe('detectFillerMarks', () => {
  const transcript: TranscriptSegment[] = [
    {
      start: 0,
      end: 3,
      text: 'este es un ejemplo este',
      words: [
        { start: 0, end: 0.3, text: 'este' },
        { start: 0.35, end: 0.55, text: 'es' },
        { start: 0.6, end: 0.8, text: 'un' },
        { start: 0.85, end: 1.6, text: 'ejemplo' },
        { start: 1.7, end: 2, text: 'este' },
      ],
    },
  ];

  it('detecta cada aparición con sus tiempos y activada', () => {
    const marks = detectFillerMarks(transcript, 'este');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toEqual({ start: 0, end: 0.3, text: 'este', enabled: true });
    expect(marks[1]).toEqual({ start: 1.7, end: 2, text: 'este', enabled: true });
  });

  it('detecta frases de dos palabras como una sola marca', () => {
    const t: TranscriptSegment[] = [
      {
        start: 0,
        end: 1,
        text: 'o sea que sí',
        words: [
          { start: 0, end: 0.2, text: 'o' },
          { start: 0.2, end: 0.5, text: 'sea' },
          { start: 0.5, end: 0.7, text: 'que' },
          { start: 0.7, end: 0.9, text: 'sí' },
        ],
      },
    ];
    const marks = detectFillerMarks(t, 'o sea, sea');
    expect(marks).toEqual([{ start: 0, end: 0.5, text: 'o sea', enabled: true }]);
  });

  it('ignora palabras sin tiempos válidos y segmentos sin palabras', () => {
    const t: TranscriptSegment[] = [
      { start: 0, end: 1, text: 'sin palabras' },
      {
        start: 1,
        end: 2,
        text: 'este',
        words: [{ start: Number.NaN, end: 1.5, text: 'este' }],
      },
    ];
    expect(detectFillerMarks(t, 'este')).toEqual([]);
  });

  it('sin transcripción o sin muletillas no hay marcas', () => {
    expect(detectFillerMarks(null, 'este')).toEqual([]);
    expect(detectFillerMarks(transcript, '')).toEqual([]);
    expect(detectFillerMarks(undefined, 'este')).toEqual([]);
  });
});

describe('subtractCutsFromSegments', () => {
  it('parte un segmento por un corte interior', () => {
    expect(subtractCutsFromSegments([{ start: 0, end: 10 }], [{ start: 4, end: 6 }])).toEqual([
      { start: 0, end: 4 },
      { start: 6, end: 10 },
    ]);
  });

  it('un corte que cubre todo el segmento lo elimina', () => {
    expect(subtractCutsFromSegments([{ start: 2, end: 3 }], [{ start: 0, end: 9 }])).toEqual([]);
  });

  it('descarta los restos más cortos que el mínimo', () => {
    expect(subtractCutsFromSegments([{ start: 0, end: 5 }], [{ start: 0.05, end: 4 }])).toEqual([
      { start: 4, end: 5 },
    ]);
  });

  it('sin cortes válidos devuelve una copia de los segmentos', () => {
    const segs = [{ start: 0, end: 2 }];
    const out = subtractCutsFromSegments(segs, [{ start: 5, end: 5 }]);
    expect(out).toEqual(segs);
    expect(out).not.toBe(segs);
  });

  it('aplica varios cortes desordenados', () => {
    expect(
      subtractCutsFromSegments(
        [{ start: 0, end: 10 }],
        [
          { start: 7, end: 8 },
          { start: 2, end: 3 },
        ],
      ),
    ).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 7 },
      { start: 8, end: 10 },
    ]);
  });
});

describe('buildSpeechSegmentsFromSilences', () => {
  it('sin silencios devuelve el rango completo', () => {
    expect(buildSpeechSegmentsFromSilences([], 1, 6)).toEqual([{ start: 1, end: 6 }]);
  });

  it('convierte un silencio en dos segmentos de voz con respiro', () => {
    const segs = buildSpeechSegmentsFromSilences([{ start: 2, end: 4 }], 0, 6);
    expect(segs).toEqual([
      { start: 0, end: 2.09 },
      { start: 3.91, end: 6 },
    ]);
  });

  it('ignora silencios más cortos que el mínimo', () => {
    expect(buildSpeechSegmentsFromSilences([{ start: 2, end: 2.3 }], 0, 6)).toEqual([
      { start: 0, end: 6 },
    ]);
  });

  it('recorta los silencios a los límites del rango', () => {
    const segs = buildSpeechSegmentsFromSilences([{ start: -5, end: 1.5 }], 0, 6);
    expect(segs).toEqual([{ start: 1.41, end: 6 }]);
  });
});
