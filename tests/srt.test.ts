import { describe, expect, it } from 'vitest';
import {
  exportSubtitlesToSRT,
  formatSrtTimestamp,
  formatTime,
  hexToRgba,
  isColorBright,
  parseSRT,
  splitScriptToSubtitles,
} from '../src/utils/srt';
import type { SubtitleCue } from '../src/types/editor';

describe('formatTime', () => {
  it('formatea minutos, segundos y décimas', () => {
    expect(formatTime(0)).toBe('00:00.0');
    expect(formatTime(61.5)).toBe('01:01.5');
    expect(formatTime(600)).toBe('10:00.0');
    expect(formatTime(125.97)).toBe('02:05.9');
  });

  it('valores inválidos se tratan como 0', () => {
    expect(formatTime(-3)).toBe('00:00.0');
    expect(formatTime(Number.NaN)).toBe('00:00.0');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00.0');
  });
});

describe('formatSrtTimestamp', () => {
  it('formatea con horas y milisegundos', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(3661.25)).toBe('01:01:01,250');
    expect(formatSrtTimestamp(59.5)).toBe('00:00:59,500');
  });

  it('nunca emite 1000 milisegundos', () => {
    expect(formatSrtTimestamp(0.9999)).toBe('00:00:00,999');
  });
});

describe('exportSubtitlesToSRT', () => {
  const cues: SubtitleCue[] = [
    { id: 2, start: 3, end: 4.5, text: 'segundo *bloque*' },
    { id: 1, start: 0.5, end: 2, text: 'primer bloque' },
  ];

  it('ordena por inicio, numera y quita los marcadores de énfasis', () => {
    const srt = exportSubtitlesToSRT(cues);
    const blocks = srt.split('\n\n');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toBe('1\n00:00:00,500 --> 00:00:02,000\nprimer bloque');
    expect(blocks[1]).toBe('2\n00:00:03,000 --> 00:00:04,500\nsegundo bloque');
  });

  it('una lista vacía produce una cadena vacía', () => {
    expect(exportSubtitlesToSRT([])).toBe('');
  });
});

describe('parseSRT', () => {
  it('hace el viaje de ida y vuelta con exportSubtitlesToSRT', () => {
    const original: SubtitleCue[] = [
      { id: 1, start: 0.5, end: 2, text: 'primer bloque' },
      { id: 2, start: 3, end: 4.5, text: 'segundo bloque' },
    ];
    const parsed = parseSRT(exportSubtitlesToSRT(original));
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ start: 0.5, end: 2, text: 'primer bloque' });
    expect(parsed[1]).toMatchObject({ start: 3, end: 4.5, text: 'segundo bloque' });
  });

  it('acepta finales de línea CRLF y quita etiquetas HTML', () => {
    const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\n<i>Hola</i> mundo\r\n';
    const parsed = parseSRT(srt);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].text).toBe('Hola mundo');
  });

  it('garantiza una duración mínima de 0.3 s', () => {
    const parsed = parseSRT('1\n00:00:01,000 --> 00:00:01,100\ncorto');
    expect(parsed[0].end).toBeCloseTo(1.3, 5);
  });

  it('ignora bloques sin línea de tiempos o sin texto', () => {
    expect(parseSRT('esto no es un srt')).toEqual([]);
    expect(parseSRT('1\n00:00:01,000 --> 00:00:02,000\n')).toEqual([]);
    expect(parseSRT('')).toEqual([]);
  });

  it('acepta el punto como separador de milisegundos', () => {
    const parsed = parseSRT('1\n00:00:01.500 --> 00:00:02.500\ncon punto');
    expect(parsed[0].start).toBeCloseTo(1.5, 5);
  });
});

describe('colores', () => {
  it('isColorBright distingue claros y oscuros', () => {
    expect(isColorBright('#ffffff')).toBe(true);
    expect(isColorBright('#000000')).toBe(false);
    expect(isColorBright('#facc15')).toBe(true);
  });

  it('isColorBright con formato inválido devuelve true por defecto', () => {
    expect(isColorBright('#fff')).toBe(true);
    expect(isColorBright('')).toBe(true);
  });

  it('hexToRgba convierte y valida', () => {
    expect(hexToRgba('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
    expect(hexToRgba('00ff00', 1)).toBe('rgba(0, 255, 0, 1)');
    expect(hexToRgba('#xyz', 0.25)).toBe('rgba(15, 23, 42, 0.25)');
  });
});

describe('splitScriptToSubtitles', () => {
  it('texto vacío no produce subtítulos', () => {
    expect(splitScriptToSubtitles('   ', 4, 0, 10)).toEqual([]);
  });

  it('divide por palabras y reparte el tiempo dentro del rango', () => {
    const cues = splitScriptToSubtitles('uno dos tres cuatro cinco seis', 2, 0, 9);
    expect(cues).toHaveLength(3);
    expect(cues[0].text).toBe('uno dos');
    expect(cues[0].start).toBe(0);
    for (const cue of cues) {
      expect(cue.end).toBeGreaterThan(cue.start);
      expect(cue.start).toBeGreaterThanOrEqual(0);
    }
    expect(cues[2].end).toBeLessThanOrEqual(9.01);
  });

  it('los bloques más largos reciben más tiempo', () => {
    const cues = splitScriptToSubtitles('a bb cccccccccccc', 1, 0, 10);
    const durations = cues.map((c) => c.end - c.start);
    expect(durations[2]).toBeGreaterThan(durations[0]);
  });
});
