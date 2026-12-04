import { afterEach, describe, expect, it, vi } from 'vitest';

// offlineExporter arrastra media parte de la app (muxers, conector de
// Windows); para probar el perfil de audio basta su firma de subida.
vi.mock('../src/utils/offlineExporter', () => ({
  uploadBlobInChunks: vi.fn(async () => undefined),
}));

import { getOrExtractAudioProfile } from '../src/utils/audioProfile';

function peaksResponse(data: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => data,
    headers: { get: () => null },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getOrExtractAudioProfile', () => {
  it('en modo demo devuelve el perfil de demostración sin tocar la red', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const prof = await getOrExtractAudioProfile({
      mediaBlobId: null,
      source: null,
      isDemo: true,
      durationHint: 8,
    });
    expect(prof).not.toBeNull();
    expect(prof?.mediaBlobId).toBe('demo');
    expect(prof?.durationSec).toBe(8);
    expect(prof?.peaks).toHaveLength(280);
    expect(prof?.energy20Hz).toHaveLength(160);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sin medio ni fuente devuelve null', async () => {
    await expect(getOrExtractAudioProfile({ mediaBlobId: null, source: null })).resolves.toBeNull();
  });

  it('usa la ruta rápida de escritorio (/api/audio-peaks) y cachea en memoria', async () => {
    const peaks = new Array(360).fill(0.5);
    const fetchSpy = vi.fn(async (_url: string) =>
      peaksResponse({ durationSec: 5, peaks, energy20Hz: [10, 20], sampleRateHz: 20 }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const prof = await getOrExtractAudioProfile({ mediaBlobId: 'media-test-1', source: null });
    expect(prof).toMatchObject({
      mediaBlobId: 'media-test-1',
      durationSec: 5,
      sampleRateHz: 20,
    });
    expect(prof?.peaks).toHaveLength(360);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/audio-peaks');

    const again = await getOrExtractAudioProfile({ mediaBlobId: 'media-test-1', source: null });
    expect(again).toBe(prof);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('si el servidor local falla y no hay fuente, devuelve null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => peaksResponse({}, false)),
    );
    await expect(
      getOrExtractAudioProfile({ mediaBlobId: 'media-test-2', source: null }),
    ).resolves.toBeNull();
  });

  it('deduplica peticiones simultáneas del mismo medio', async () => {
    let release: (v: unknown) => void = () => {};
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const peaks = new Array(100).fill(0.25);
    const fetchSpy = vi.fn(async () => {
      await gate;
      return peaksResponse({ durationSec: 3, peaks, energy20Hz: [], sampleRateHz: 20 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const p1 = getOrExtractAudioProfile({ mediaBlobId: 'media-test-3', source: null });
    const p2 = getOrExtractAudioProfile({ mediaBlobId: 'media-test-3', source: null });
    release(undefined);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).not.toBeNull();
    expect(r2).toBe(r1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('una respuesta sin picos no se acepta como perfil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        peaksResponse({ durationSec: 3, peaks: [], energy20Hz: [], sampleRateHz: 20 }),
      ),
    );
    await expect(
      getOrExtractAudioProfile({ mediaBlobId: 'media-test-4', source: null }),
    ).resolves.toBeNull();
  });
});
