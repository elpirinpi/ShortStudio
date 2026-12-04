import { describe, expect, it } from 'vitest';
import {
  buildAudioCleanupFilters,
  buildDenoiseFilter,
  buildLoudnormFilter,
  normalizeAudioCleanupOptions,
  parseFfmpegDuration,
  parseLoudnormMeasured,
  parseSilenceDetectOutput,
  type LoudnormMeasured,
} from '../server/audioCleanup';

const SILENCE_STDERR = `
[silencedetect @ 0x123] silence_start: 1.234
[silencedetect @ 0x123] silence_end: 3.456 | silence_duration: 2.222
[silencedetect @ 0x123] silence_start: 10
[silencedetect @ 0x123] silence_end: 11.5 | silence_duration: 1.5
`;

const LOUDNORM_STDERR = `
[Parsed_loudnorm_0 @ 0x456] 
{
  "input_i": "-23.45",
  "input_tp": "-2.10",
  "input_lra": "5.60",
  "input_thresh": "-34.20",
  "target_offset": "0.35"
}
`;

const MEASURED: LoudnormMeasured = {
  inputI: -23.45,
  inputTp: -2.1,
  inputLra: 5.6,
  inputThresh: -34.2,
  targetOffset: 0.35,
};

describe('parseSilenceDetectOutput', () => {
  it('extrae los rangos emparejando inicios y finales', () => {
    expect(parseSilenceDetectOutput(SILENCE_STDERR)).toEqual([
      { start: 1.234, end: 3.456, duration: 2.222 },
      { start: 10, end: 11.5, duration: 1.5 },
    ]);
  });

  it('sin silencios o con entrada vacía devuelve lista vacía', () => {
    expect(parseSilenceDetectOutput('')).toEqual([]);
    expect(parseSilenceDetectOutput('Duration: 00:00:10.00')).toEqual([]);
  });

  it('un final sin inicio usa end - duration como inicio', () => {
    const out = parseSilenceDetectOutput('silence_end: 5 | silence_duration: 2');
    expect(out).toEqual([{ start: 3, end: 5, duration: 2 }]);
  });
});

describe('parseFfmpegDuration', () => {
  it('lee la línea Duration de ffmpeg', () => {
    expect(parseFfmpegDuration('  Duration: 00:01:05.50, start: 0.000000')).toBe(65.5);
    expect(parseFfmpegDuration('Duration: 01:00:00.00')).toBe(3600);
  });

  it('sin línea Duration devuelve null', () => {
    expect(parseFfmpegDuration('cualquier otra salida')).toBeNull();
    expect(parseFfmpegDuration('')).toBeNull();
  });
});

describe('parseLoudnormMeasured', () => {
  it('extrae el bloque JSON de medición', () => {
    expect(parseLoudnormMeasured(LOUDNORM_STDERR)).toEqual(MEASURED);
  });

  it('sin bloque válido devuelve null', () => {
    expect(parseLoudnormMeasured('sin json')).toBeNull();
    expect(parseLoudnormMeasured('')).toBeNull();
    expect(parseLoudnormMeasured('{ "input_i": "abc" }')).toBeNull();
  });
});

describe('buildLoudnormFilter y buildDenoiseFilter', () => {
  it('loudnorm de una pasada sin medición', () => {
    expect(buildLoudnormFilter()).toBe('loudnorm=I=-14:TP=-1.5:LRA=11');
    expect(buildLoudnormFilter(null)).toBe('loudnorm=I=-14:TP=-1.5:LRA=11');
  });

  it('loudnorm de dos pasadas con medición', () => {
    const f = buildLoudnormFilter(MEASURED);
    expect(f).toContain('measured_I=-23.45');
    expect(f).toContain('measured_TP=-2.1');
    expect(f).toContain('measured_LRA=5.6');
    expect(f).toContain('measured_thresh=-34.2');
    expect(f).toContain('offset=0.35');
    expect(f).toContain('linear=true');
  });

  it('denoise mapea 0..100 a -32..-20 dB y limita extremos', () => {
    expect(buildDenoiseFilter(0)).toBe('afftdn=nf=-32');
    expect(buildDenoiseFilter(100)).toBe('afftdn=nf=-20');
    expect(buildDenoiseFilter(50)).toBe('afftdn=nf=-26');
    expect(buildDenoiseFilter(250)).toBe('afftdn=nf=-20');
    expect(buildDenoiseFilter(Number.NaN)).toBe('afftdn=nf=-27.2');
  });
});

describe('normalizeAudioCleanupOptions', () => {
  it('valores por defecto seguros', () => {
    expect(normalizeAudioCleanupOptions(undefined)).toEqual({
      enabled: false,
      normalize: true,
      denoise: false,
      denoiseStrength: 40,
      measured: null,
    });
    expect(normalizeAudioCleanupOptions(null).enabled).toBe(false);
  });

  it('respeta las opciones y limita la fuerza de denoise', () => {
    const opts = normalizeAudioCleanupOptions({
      enabled: true,
      normalize: false,
      denoise: true,
      denoiseStrength: 250,
    });
    expect(opts).toMatchObject({
      enabled: true,
      normalize: false,
      denoise: true,
      denoiseStrength: 100,
    });
  });

  it('una medición con valores no finitos se descarta a null', () => {
    const opts = normalizeAudioCleanupOptions({
      enabled: true,
      measured: { inputI: Number.NaN, inputTp: -2, inputLra: 5, inputThresh: -30, targetOffset: 0 },
    });
    expect(opts.measured).toBeNull();
  });

  it('una medición completa se conserva', () => {
    const opts = normalizeAudioCleanupOptions({ enabled: true, measured: MEASURED });
    expect(opts.measured).toEqual(MEASURED);
  });
});

describe('buildAudioCleanupFilters', () => {
  it('desactivado no produce filtros', () => {
    expect(buildAudioCleanupFilters(normalizeAudioCleanupOptions({ enabled: false }))).toEqual([]);
  });

  it('orden: denoise primero, loudnorm después y remuestreo al final', () => {
    const filters = buildAudioCleanupFilters(
      normalizeAudioCleanupOptions({ enabled: true, denoise: true, denoiseStrength: 50 }),
    );
    expect(filters).toEqual(['afftdn=nf=-26', 'loudnorm=I=-14:TP=-1.5:LRA=11', 'aresample=48000']);
  });

  it('sin normalizar solo va el denoise', () => {
    const filters = buildAudioCleanupFilters(
      normalizeAudioCleanupOptions({ enabled: true, denoise: true, normalize: false }),
    );
    expect(filters).toEqual(['afftdn=nf=-27.2']);
  });
});
