import { describe, expect, it } from 'vitest';
import {
  detectViralClips,
  extractFocusTerms,
  type AcousticAnalysis,
} from '../src/utils/localAi';
import { formatMinuteInput, parseMinuteInput } from '../src/components/CreatePage';
import type { ProjectConfig, TranscriptSegment } from '../src/types/editor';

const DURATION = 600; // vídeo de 10 minutos

function uniformAcoustic(): AcousticAnalysis {
  return {
    rmsBins: Array(Math.ceil(DURATION / 0.25)).fill(0.5),
    binDuration: 0.25,
    noiseFloor: 0.1,
    peakRms: 0.5,
    speechSegments: [],
  };
}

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

function generate(overrides: Partial<ProjectConfig> = {}) {
  return detectViralClips(
    DURATION,
    [],
    uniformAcoustic(),
    Array(100).fill(0.5),
    baseConfig(overrides)
  );
}

describe('detectViralClips · cantidad de shorts', () => {
  it('respeta la cantidad pedida por el usuario', () => {
    expect(generate({ clipCount: 3 })).toHaveLength(3);
    expect(generate({ clipCount: 8 })).toHaveLength(8);
  });

  it('sin cantidad configurada genera 5, como antes', () => {
    const legacy = baseConfig();
    delete (legacy as Partial<ProjectConfig>).clipCount;
    const clips = detectViralClips(
      DURATION,
      [],
      uniformAcoustic(),
      Array(100).fill(0.5),
      legacy
    );
    expect(clips).toHaveLength(5);
  });

  it('limita la cantidad al rango 1–20', () => {
    expect(generate({ clipCount: 0 })).toHaveLength(1);
    expect(generate({ clipCount: 99 }).length).toBeLessThanOrEqual(20);
  });
});

describe('detectViralClips · tramo de impacto', () => {
  it('elige primero los clips del tramo marcado por el usuario', () => {
    const clips = generate({ clipCount: 3, focusStartSec: 300, focusEndSec: 420 });
    expect(clips).toHaveLength(3);
    for (const clip of clips) {
      expect(Math.min(clip.end, 420) - Math.max(clip.start, 300)).toBeGreaterThan(0);
    }
  });

  it('sin tramo marcado, los primeros clips salen del principio (comportamiento anterior)', () => {
    const clips = generate({ clipCount: 3 });
    expect(clips[0].start).toBe(0);
  });

  it('con solo «desde», prioriza los clips posteriores a ese minuto', () => {
    const clips = generate({ clipCount: 2, focusStartSec: 480, focusEndSec: null });
    expect(clips).toHaveLength(2);
    for (const clip of clips) {
      expect(clip.end).toBeGreaterThan(480);
    }
  });

  it('marca en el motivo los clips del tramo de impacto', () => {
    const clips = generate({ clipCount: 2, focusStartSec: 300, focusEndSec: 420 });
    for (const clip of clips) {
      expect(clip.viralReason).toContain('tramo de impacto');
    }
  });
});

describe('detectViralClips · momentos pedidos por el usuario', () => {
  // Transcripción: charla tranquila salvo entre 300s y 420s, donde se
  // habla de la pelea (sin acento a propósito en un segmento).
  function transcriptWithFight(): TranscriptSegment[] {
    const segs: TranscriptSegment[] = [];
    for (let t = 0; t < DURATION; t += 10) {
      const inFight = t >= 300 && t < 420;
      segs.push({
        start: t,
        end: t + 10,
        text: inFight
          ? 'y entonces empieza la pelea, el campeon golpea fuerte en la pelea'
          : 'seguimos hablando tranquilos de la introducción y de otros temas',
      });
    }
    return segs;
  }

  it('elige primero los tramos que coinciden con lo pedido', () => {
    const clips = detectViralClips(
      DURATION,
      transcriptWithFight(),
      uniformAcoustic(),
      Array(100).fill(0.5),
      baseConfig({ clipCount: 2, focusKeywords: 'las peleas del campeón' })
    );
    expect(clips).toHaveLength(2);
    for (const clip of clips) {
      expect(Math.min(clip.end, 420) - Math.max(clip.start, 300)).toBeGreaterThan(0);
      expect(clip.viralReason).toContain('momentos que pediste');
    }
  });

  it('sin petición de momentos, no aparece ese motivo', () => {
    const clips = generate({ clipCount: 2 });
    for (const clip of clips) {
      expect(clip.viralReason).not.toContain('momentos que pediste');
    }
  });

  it('extrae las palabras significativas y quita las vacías', () => {
    expect(extractFocusTerms('quiero solo las peleas y los goles')).toEqual([
      'peleas',
      'goles',
    ]);
    expect(extractFocusTerms('')).toEqual([]);
  });
});

describe('parseMinuteInput / formatMinuteInput', () => {
  it('acepta minutos y min:seg', () => {
    expect(parseMinuteInput('12')).toBe(720);
    expect(parseMinuteInput('12.5')).toBe(750);
    expect(parseMinuteInput('12:30')).toBe(750);
    expect(parseMinuteInput('0:45')).toBe(45);
  });

  it('vacío o no válido devuelve null', () => {
    expect(parseMinuteInput('')).toBeNull();
    expect(parseMinuteInput('   ')).toBeNull();
    expect(parseMinuteInput('abc')).toBeNull();
    expect(parseMinuteInput('12:75')).toBeNull();
    expect(parseMinuteInput('-3')).toBeNull();
  });

  it('formatea segundos de vuelta a texto', () => {
    expect(formatMinuteInput(720)).toBe('12');
    expect(formatMinuteInput(750)).toBe('12:30');
    expect(formatMinuteInput(null)).toBe('');
    expect(formatMinuteInput(undefined)).toBe('');
  });
});
