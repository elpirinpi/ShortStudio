import { describe, expect, it } from 'vitest';
import {
  buildSpeakerTrackKeyframes,
  type FaceSample,
  type FaceSampleFace,
} from '../src/utils/faceTracker';

const A_X = 0.3;
const B_X = 0.7;

function face(x: number, mouthMotion: number): FaceSampleFace {
  return { x, y: 0.42, w: 0.16, h: 0.28, confidence: 0.9, mouthMotion };
}

/** Muestras cada 0,5 s de 0 a 20 s con dos personas: A (izquierda) y B (derecha). */
function twoPeople(motionA: (t: number) => number, motionB: (t: number) => number): FaceSample[] {
  const samples: FaceSample[] = [];
  for (let t = 0; t <= 20; t += 0.5) {
    samples.push({ time: t, faces: [face(A_X, motionA(t)), face(B_X, motionB(t))] });
  }
  return samples;
}

function xAt(samples: FaceSample[], t: number, isSpeech?: (time: number) => boolean): number {
  const kfs = buildSpeakerTrackKeyframes(samples, { isSpeech, minHoldSec: 1.2 });
  const kf = kfs.find((k) => Math.abs(k.time - t) < 0.01);
  if (!kf) throw new Error(`sin keyframe en t=${t}`);
  return kf.x;
}

describe('buildSpeakerTrackKeyframes · orador activo', () => {
  it('sigue a quien habla y cambia cuando el otro toma la palabra', () => {
    const samples = twoPeople(
      (t) => (t >= 10 ? 0.12 : 0.005),
      (t) => (t < 10 ? 0.1 : 0.005),
    );
    expect(xAt(samples, 5)).toBeCloseTo(B_X, 3);
    expect(xAt(samples, 17)).toBeCloseTo(A_X, 3);
  });

  it('un gesto corto de la otra persona no roba el encuadre', () => {
    const samples = twoPeople(
      (t) => (t === 8 ? 0.3 : 0.004),
      () => 0.08,
    );
    expect(xAt(samples, 8)).toBeCloseTo(B_X, 3);
    expect(xAt(samples, 10)).toBeCloseTo(B_X, 3);
    expect(xAt(samples, 16)).toBeCloseTo(B_X, 3);
  });

  it('el movimiento sin voz no cuenta como habla', () => {
    // Voz solo hasta el segundo 6 (habla B). Después hay silencio y A se
    // mueve mucho, pero sin voz no debe tomar el encuadre.
    const samples = twoPeople(
      (t) => (t > 6 ? 0.12 : 0.004),
      (t) => (t <= 6 ? 0.06 : 0.004),
    );
    const isSpeech = (t: number) => t <= 6;
    expect(xAt(samples, 4, isSpeech)).toBeCloseTo(B_X, 3);
    expect(xAt(samples, 12, isSpeech)).toBeCloseTo(B_X, 3);
  });

  it('con una sola persona la sigue siempre a ella', () => {
    const samples: FaceSample[] = [];
    for (let t = 0; t <= 10; t += 0.5) {
      samples.push({ time: t, faces: [face(A_X, t < 5 ? 0.09 : 0.004)] });
    }
    expect(xAt(samples, 2)).toBeCloseTo(A_X, 3);
    expect(xAt(samples, 9)).toBeCloseTo(A_X, 3);
  });

  it('si una muestra no detecta caras, mantiene la última posición', () => {
    const samples = twoPeople(
      () => 0.004,
      () => 0.09,
    );
    samples[6].faces = []; // t = 3 sin detecciones
    const kfs = buildSpeakerTrackKeyframes(samples, { minHoldSec: 1.2 });
    const kf = kfs.find((k) => Math.abs(k.time - 3) < 0.01);
    expect(kf?.x).toBeCloseTo(B_X, 3);
  });

  it('sin muestras devuelve una pista vacía', () => {
    expect(buildSpeakerTrackKeyframes([])).toEqual([]);
  });
});
