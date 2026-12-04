import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import { ensureFfmpeg } from '../lib/runtime.ts';
import { spawnProcess } from '../lib/processRunner.ts';
import { resolveLocalMediaPaths } from './localMedia.ts';

/**
 * Análisis de onda de audio (picos) ejecutando ffmpeg en streaming:
 * el PCM se procesa por fragmentos según llega, sin cargar el audio
 * completo en memoria.
 */
export const extractAudioPeaksFromFile = async (
  ffmpegBin: string,
  inputPath: string,
  numBins = 360,
): Promise<{
  durationSec: number;
  peaks: number[];
  energy20Hz: number[];
  sampleRateHz: number;
}> => {
  const safeBins = Math.max(40, Math.min(720, Math.round(numBins || 360)));
  const SAMPLE_RATE = 8000;
  const TARGET_HZ = 20;
  const SAMPLES_PER_FRAME = SAMPLE_RATE / TARGET_HZ; // 400 samples = 50ms
  const BYTES_PER_FRAME = SAMPLES_PER_FRAME * 2; // 800 bytes (s16le)

  const energy20Hz: number[] = [];
  const raw50msPeaks: number[] = [];
  let totalSamples = 0;

  await new Promise<void>((resolve, reject) => {
    const proc = spawnProcess(
      ffmpegBin,
      [
        '-v',
        'error',
        '-i',
        inputPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        String(SAMPLE_RATE),
        '-f',
        's16le',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], timeoutMs: 120_000 },
    );

    let pending: Buffer = Buffer.alloc(0);
    let stderrText = '';
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new Error('Tiempo agotado extrayendo perfil de audio.'));
    }, 120_000);

    proc.stdout.on('data', (chunk: Buffer) => {
      pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;
      let offset = 0;
      while (offset + BYTES_PER_FRAME <= pending.length) {
        let sumSq = 0;
        let maxAbs = 0;
        for (let i = 0; i < SAMPLES_PER_FRAME; i++) {
          const sample = pending.readInt16LE(offset + i * 2) / 32768;
          sumSq += sample * sample;
          const abs = Math.abs(sample);
          if (abs > maxAbs) maxAbs = abs;
        }
        const rms = Math.sqrt(sumSq / SAMPLES_PER_FRAME);
        if (energy20Hz.length < 144_000) {
          energy20Hz.push(Math.min(255, Math.round(rms * 255 * 1.45)));
          raw50msPeaks.push(Math.min(1, maxAbs));
        }
        totalSamples += SAMPLES_PER_FRAME;
        offset += BYTES_PER_FRAME;
      }
      if (offset > 0) {
        pending = pending.subarray(offset);
      }
    });

    proc.stderr.on('data', (d: Buffer) => {
      if (stderrText.length < 2000) stderrText += d.toString('utf8');
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (pending.length >= 4) {
        const remSamples = Math.floor(pending.length / 2);
        let sumSq = 0;
        let maxAbs = 0;
        for (let i = 0; i < remSamples; i++) {
          const sample = pending.readInt16LE(i * 2) / 32768;
          sumSq += sample * sample;
          const abs = Math.abs(sample);
          if (abs > maxAbs) maxAbs = abs;
        }
        if (energy20Hz.length < 144_000) {
          energy20Hz.push(Math.min(255, Math.round(Math.sqrt(sumSq / remSamples) * 255 * 1.45)));
          raw50msPeaks.push(Math.min(1, maxAbs));
        }
        totalSamples += remSamples;
      }

      // Videos without audio stream yield empty output; return silent profile gracefully
      if (code !== 0 && totalSamples === 0) {
        resolve();
        return;
      }
      resolve();
    });
  });

  if (raw50msPeaks.length === 0) {
    return { durationSec: 0, peaks: [], energy20Hz: [], sampleRateHz: TARGET_HZ };
  }

  const peaks: number[] = [];
  for (let b = 0; b < safeBins; b++) {
    const s = Math.floor((b / safeBins) * raw50msPeaks.length);
    const e = Math.max(s + 1, Math.floor(((b + 1) / safeBins) * raw50msPeaks.length));
    let pk = 0;
    for (let k = s; k < e; k++) {
      if (raw50msPeaks[k] > pk) pk = raw50msPeaks[k];
    }
    peaks.push(Number(pk.toFixed(3)));
  }

  return {
    durationSec: Number((totalSamples / SAMPLE_RATE).toFixed(2)),
    peaks,
    energy20Hz,
    sampleRateHz: TARGET_HZ,
  };
};

export function registerAudioPeaksRoutes(app: Express): void {
  app.post('/api/audio-peaks', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { mediaId?: string; numBins?: number };
    const mediaId = String(body.mediaId || '').trim();
    const paths = resolveLocalMediaPaths(mediaId);
    if (!paths || !fs.existsSync(paths.binPath)) {
      res.status(404).json({ error: 'Video local no encontrado en disco.' });
      return;
    }

    try {
      const ffmpegBin = await ensureFfmpeg();
      const result = await extractAudioPeaksFromFile(ffmpegBin, paths.binPath, body.numBins);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Error analizando onda de audio: ${err.message}`
            : 'No se pudo analizar la onda de audio.',
      });
    }
  });
}
