import { describe, expect, it } from 'vitest';
import {
  capSpeechSegments,
  computeSpeechSegmentsFromEnergy,
  createDemoAudioProfile,
  getEffectiveOutputDuration,
  getEffectiveSourceDuration,
  getEffectiveSpeechSegments,
  isSettingSilenceCompactable,
  outputTimeToSourceTime,
  remapSubtitlesToOutputTimeline,
  sourceTimeToOutputTime,
} from '../src/utils/clipTiming';
import type { EditorSettings } from '../src/types/editor';

describe('getEffectiveSpeechSegments', () => {
  it('sin corte de silencios devuelve todo el rango de recorte', () => {
    expect(getEffectiveSpeechSegments({ trimStart: 2, trimEnd: 9 })).toEqual([
      { start: 2, end: 9 },
    ]);
  });

  it('con corte activado pero sin segmentos devuelve todo el rango', () => {
    expect(
      getEffectiveSpeechSegments({
        trimStart: 0,
        trimEnd: 5,
        silenceCutEnabled: true,
        speechSegments: [],
      }),
    ).toEqual([{ start: 0, end: 5 }]);
  });

  it('recorta los segmentos al rango y descarta los demasiado cortos', () => {
    const segs = getEffectiveSpeechSegments({
      trimStart: 1,
      trimEnd: 8,
      silenceCutEnabled: true,
      speechSegments: [
        { start: 0, end: 3 },
        { start: 4, end: 4.05 },
        { start: 5, end: 20 },
      ],
    });
    expect(segs).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 8 },
    ]);
  });

  it('fusiona segmentos pegados o casi pegados y los ordena', () => {
    const segs = getEffectiveSpeechSegments({
      trimStart: 0,
      trimEnd: 10,
      silenceCutEnabled: true,
      speechSegments: [
        { start: 5, end: 7 },
        { start: 1, end: 3 },
        { start: 3.03, end: 4 },
      ],
    });
    expect(segs).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 7 },
    ]);
  });

  it('si todos los segmentos quedan fuera, vuelve al rango completo', () => {
    expect(
      getEffectiveSpeechSegments({
        trimStart: 2,
        trimEnd: 4,
        silenceCutEnabled: true,
        speechSegments: [{ start: 10, end: 12 }],
      }),
    ).toEqual([{ start: 2, end: 4 }]);
  });

  it('garantiza un mínimo de 0.1 s entre trimStart y trimEnd', () => {
    expect(getEffectiveSpeechSegments({ trimStart: 3, trimEnd: 3 })).toEqual([
      { start: 3, end: 3.1 },
    ]);
  });
});

describe('capSpeechSegments', () => {
  it('no toca la lista si ya está por debajo del máximo', () => {
    const segs = [
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ];
    expect(capSpeechSegments(segs, 42)).toEqual(segs);
  });

  it('fusiona por los huecos más pequeños hasta llegar al máximo', () => {
    const segs = [
      { start: 0, end: 1 },
      { start: 1.1, end: 2 },
      { start: 5, end: 6 },
      { start: 6.2, end: 7 },
    ];
    const capped = capSpeechSegments(segs, 2);
    expect(capped).toHaveLength(2);
    expect(capped[0]).toEqual({ start: 0, end: 2 });
    expect(capped[1]).toEqual({ start: 5, end: 7 });
  });

  it('no muta el array original', () => {
    const segs = [
      { start: 0, end: 1 },
      { start: 1.1, end: 2 },
      { start: 3, end: 4 },
    ];
    capSpeechSegments(segs, 2);
    expect(segs).toHaveLength(3);
    expect(segs[0].end).toBe(1);
  });
});

describe('duraciones efectivas', () => {
  it('suma solo los segmentos de voz', () => {
    expect(
      getEffectiveSourceDuration({
        trimStart: 0,
        trimEnd: 10,
        silenceCutEnabled: true,
        speechSegments: [
          { start: 0, end: 2 },
          { start: 4, end: 7 },
        ],
      }),
    ).toBe(5);
  });

  it('aplica la velocidad y la limita entre 0.25 y 4', () => {
    const base = { trimStart: 0, trimEnd: 8 };
    expect(getEffectiveOutputDuration({ ...base, speed: 2 })).toBe(4);
    expect(getEffectiveOutputDuration({ ...base, speed: 100 })).toBe(2);
    expect(getEffectiveOutputDuration({ ...base, speed: 0.01 })).toBe(32);
  });
});

describe('mapeo de tiempos fuente <-> salida', () => {
  const segs = [
    { start: 0, end: 2 },
    { start: 4, end: 6 },
  ];

  it('convierte tiempos dentro de los segmentos', () => {
    expect(sourceTimeToOutputTime(1, segs)).toBe(1);
    expect(sourceTimeToOutputTime(5, segs)).toBe(3);
  });

  it('un tiempo en el hueco se queda al final del segmento anterior', () => {
    expect(sourceTimeToOutputTime(3, segs)).toBe(2);
  });

  it('respeta los extremos', () => {
    expect(sourceTimeToOutputTime(-5, segs)).toBe(0);
    expect(sourceTimeToOutputTime(99, segs)).toBe(4);
    expect(sourceTimeToOutputTime(1, [])).toBe(0);
  });

  it('es inverso de outputTimeToSourceTime', () => {
    for (const t of [0, 0.5, 1.9, 4.2, 5.9]) {
      expect(outputTimeToSourceTime(sourceTimeToOutputTime(t, segs), segs)).toBeCloseTo(t, 5);
    }
  });

  it('aplica la velocidad en ambos sentidos', () => {
    expect(sourceTimeToOutputTime(5, segs, 2)).toBe(1.5);
    expect(outputTimeToSourceTime(1.5, segs, 2)).toBe(5);
  });

  it('outputTimeToSourceTime más allá del final devuelve el fin del último segmento', () => {
    expect(outputTimeToSourceTime(99, segs)).toBe(6);
  });
});

describe('remapSubtitlesToOutputTimeline', () => {
  const segs = [
    { start: 0, end: 2 },
    { start: 4, end: 6 },
  ];

  it('remapea un subtítulo dentro de un segmento', () => {
    const out = remapSubtitlesToOutputTimeline(
      [{ id: 1, start: 4.5, end: 5.5, text: 'hola' }],
      segs,
    );
    expect(out).toEqual([{ id: 1, start: 2.5, end: 3.5, text: 'hola' }]);
  });

  it('descarta subtítulos que caen enteros en un hueco cortado', () => {
    const out = remapSubtitlesToOutputTimeline(
      [{ id: 2, start: 2.5, end: 3.5, text: 'silencio' }],
      segs,
    );
    expect(out).toEqual([]);
  });

  it('un subtítulo a caballo entre segmentos se une por los extremos audibles', () => {
    const out = remapSubtitlesToOutputTimeline([{ id: 3, start: 1, end: 5, text: 'largo' }], segs);
    expect(out).toEqual([{ id: 3, start: 1, end: 3, text: 'largo' }]);
  });
});

describe('computeSpeechSegmentsFromEnergy', () => {
  it('sin energía devuelve el rango completo', () => {
    expect(computeSpeechSegmentsFromEnergy([], 20, 10, 1, 9)).toEqual([{ start: 1, end: 9 }]);
  });

  it('todo silencio devuelve el rango completo (nada que cortar)', () => {
    const energy = new Array(80).fill(0);
    expect(computeSpeechSegmentsFromEnergy(energy, 20, 4, 0, 4)).toEqual([{ start: 0, end: 4 }]);
  });

  it('detecta dos bloques de voz separados por un silencio largo', () => {
    const energy = [
      ...new Array(30).fill(0.9),
      ...new Array(30).fill(0),
      ...new Array(20).fill(0.9),
    ];
    const segs = computeSpeechSegmentsFromEnergy(energy, 20, 4, 0, 4);
    expect(segs).toHaveLength(2);
    expect(segs[0].start).toBe(0);
    expect(segs[0].end).toBeCloseTo(1.59, 2);
    expect(segs[1].start).toBeCloseTo(2.91, 2);
    expect(segs[1].end).toBe(4);
  });

  it('acepta energía en escala de bytes (0..255)', () => {
    const energy = [...new Array(40).fill(230), ...new Array(40).fill(2)];
    const segs = computeSpeechSegmentsFromEnergy(energy, 20, 4, 0, 4);
    expect(segs.length).toBeGreaterThanOrEqual(1);
    expect(segs[0].start).toBe(0);
  });

  it('un silencio corto no parte el segmento', () => {
    const energy = [
      ...new Array(20).fill(0.9),
      ...new Array(4).fill(0),
      ...new Array(20).fill(0.9),
    ];
    const segs = computeSpeechSegmentsFromEnergy(energy, 20, 2.2, 0, 2.2);
    expect(segs).toHaveLength(1);
  });
});

describe('createDemoAudioProfile e isSettingSilenceCompactable', () => {
  it('el perfil demo tiene la forma esperada', () => {
    const prof = createDemoAudioProfile(10);
    expect(prof.mediaBlobId).toBe('demo');
    expect(prof.durationSec).toBe(10);
    expect(prof.sampleRateHz).toBe(20);
    expect(prof.energy20Hz).toHaveLength(200);
    expect(prof.peaks).toHaveLength(280);
    expect(prof.peaks.every((p) => p >= 0 && p <= 1)).toBe(true);
  });

  it('detecta cuándo el corte de silencios ahorra tiempo de verdad', () => {
    const base = {
      trimStart: 0,
      trimEnd: 10,
      speed: 1,
      silenceCutEnabled: true,
      speechSegments: [
        { start: 0, end: 4 },
        { start: 6, end: 10 },
      ],
    } as unknown as EditorSettings;
    expect(isSettingSilenceCompactable(base)).toBe(true);
    expect(isSettingSilenceCompactable({ ...base, silenceCutEnabled: false })).toBe(false);
  });
});
