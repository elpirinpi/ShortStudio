import { describe, expect, it } from 'vitest';
import { timedRecognition } from '../src/utils/whisperResult';

describe('alineación por ventana Whisper', () => {
  it('conserva la voz cuando una ventana larga llega sin marcas', () => {
    expect(timedRecognition({ text: 'buenos días' }, 4.5).chunks).toEqual([
      { text: 'buenos días', timestamp: [0, 4.5] },
    ]);
  });
  it('respeta marcas reales y recorta al final del audio', () => {
    const chunks = [{ text: 'hola', timestamp: [1, 8] as [number, number] }];
    expect(timedRecognition({ text: 'hola', chunks }, 2).chunks).toEqual([
      { text: 'hola', timestamp: [1, 2] },
    ]);
  });
  it('no inventa palabras si no hay reconocimiento', () => {
    expect(timedRecognition({ text: ' ' }, 6).chunks).toEqual([]);
  });
});
