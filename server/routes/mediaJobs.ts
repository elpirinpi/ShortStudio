import type { Express, Request, Response } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { buildAssSubtitles, type AssBuilderSettings, type AssSubtitleCue } from '../assBuilder.ts';
import {
  buildAudioCleanupFilters,
  normalizeAudioCleanupOptions,
  parseFfmpegDuration,
  parseLoudnormMeasured,
  parseSilenceDetectOutput,
} from '../audioCleanup.ts';
import {
  buildDuckingFilter,
  buildEmphasisZoomFilter,
  buildSfxSourceFilters,
  finishDuckingActive,
  finishSfxActive,
  finishZoomActive,
  highlightKeywordsInCues,
  normalizeFinishClipOptions,
} from '../finishClip.ts';
import { heavyRateLimiter } from '../middleware/rateLimit.ts';
import { ProcessRunError, runProcess } from '../lib/processRunner.ts';
import { MAX_VIDEO_BYTES, ensureFfmpeg } from '../lib/runtime.ts';
import { sanitizeDownloadFilename } from '../lib/youtube.ts';
import { extractAudioPeaksFromFile } from './audioPeaks.ts';
import { resolveLocalMediaPaths } from './localMedia.ts';

/**
 * Trabajos de medios por trozos: la app sube el video en partes y el
 * servidor lo mezcla, lo transcodifica, extrae PCM/picos, analiza la
 * limpieza de audio y exporta el MP4 final con ffmpeg.
 */
export function registerMediaJobRoutes(app: Express): void {
  app.use('/api/media-job', heavyRateLimiter);
  const mediaJobsRoot = path.resolve(os.tmpdir(), 'ss_media_jobs');
  fs.mkdirSync(mediaJobsRoot, { recursive: true });

  const resolveSafeJobDir = (rawJobId: string): string | null => {
    if (!/^[a-f0-9]{24}$/.test(rawJobId)) return null;
    const resolved = path.resolve(mediaJobsRoot, rawJobId);
    if (!resolved.startsWith(mediaJobsRoot + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  };

  const cleanupJobDir = async (dirPath: string) => {
    try {
      await fs.promises.rm(dirPath, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  };

  app.post('/api/media-job/init', async (_req: Request, res: Response) => {
    try {
      const jobId = crypto.randomBytes(12).toString('hex');
      const jobDir = path.resolve(mediaJobsRoot, jobId);
      await fs.promises.mkdir(jobDir, { recursive: true });
      setTimeout(
        () => {
          void cleanupJobDir(jobDir);
        },
        15 * 60 * 1000,
      ).unref();
      res.json({ jobId });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'No se pudo iniciar la sesión de exportación.',
      });
    }
  });

  app.post(
    '/api/media-job/:jobId/append',
    express.raw({ type: '*/*', limit: '20mb' }),
    async (req: Request, res: Response) => {
      const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
      if (!jobDir) {
        res.status(404).json({ error: 'Sesión de exportación inválida o expirada.' });
        return;
      }

      const part =
        req.query.part === 'audio' ? 'audio' : req.query.part === 'video' ? 'video' : null;
      if (!part) {
        res.status(400).json({ error: 'Parámetro part inválido.' });
        return;
      }

      const buf = req.body as Buffer | undefined;
      if (!buf || !Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'Fragmento vacío.' });
        return;
      }

      const targetFile = path.resolve(jobDir, `${part}.bin`);
      if (!targetFile.startsWith(jobDir + path.sep)) {
        res.status(400).json({ error: 'Ruta inválida.' });
        return;
      }

      try {
        let currentBytes = 0;
        for (const name of ['video.bin', 'audio.bin']) {
          const p = path.resolve(jobDir, name);
          if (fs.existsSync(p)) {
            currentBytes += fs.statSync(p).size;
          }
        }
        if (currentBytes + buf.length > MAX_VIDEO_BYTES) {
          res.status(413).json({ error: 'El archivo excede el límite de 450 MB.' });
          return;
        }
        await fs.promises.appendFile(targetFile, buf);
        res.json({ ok: true, bytes: buf.length });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Error escribiendo fragmento.',
        });
      }
    },
  );

  app.post('/api/media-job/:jobId/mux', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de exportación inválida o expirada.' });
      return;
    }

    const videoPath = path.resolve(jobDir, 'video.bin');
    const audioPath = path.resolve(jobDir, 'audio.bin');
    const outPath = path.resolve(jobDir, 'out.mp4');

    try {
      if (!fs.existsSync(videoPath) || !fs.existsSync(audioPath)) {
        res.status(400).json({ error: 'Faltan pistas de video o audio para unir.' });
        return;
      }

      const ffmpegBin = await ensureFfmpeg();
      await runProcess(
        ffmpegBin,
        [
          '-y',
          '-i',
          videoPath,
          '-i',
          audioPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-shortest',
          '-movflags',
          '+faststart',
          outPath,
        ],
        { timeoutMs: 120_000 },
      );

      const stat = await fs.promises.stat(outPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      await pipeline(fs.createReadStream(outPath), res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Error uniendo audio y video MP4: ${err.message}`
              : 'No se pudo unir el audio y video MP4.',
        });
      }
    } finally {
      await cleanupJobDir(jobDir);
    }
  });

  app.post('/api/media-job/:jobId/transcode', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de exportación inválida o expirada.' });
      return;
    }

    const inPath = path.resolve(jobDir, 'video.bin');
    const outPath = path.resolve(jobDir, 'out.mp4');

    try {
      if (!fs.existsSync(inPath)) {
        res.status(400).json({ error: 'No se recibió video para transcodificar.' });
        return;
      }

      const ffmpegBin = await ensureFfmpeg();
      await runProcess(
        ffmpegBin,
        [
          '-y',
          '-fflags',
          '+genpts',
          '-i',
          inPath,
          '-r',
          '30',
          '-vsync',
          'cfr',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          '-af',
          'aresample=async=1:first_pts=0',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          outPath,
        ],
        { timeoutMs: 180_000 },
      );

      const stat = await fs.promises.stat(outPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      await pipeline(fs.createReadStream(outPath), res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Error convirtiendo a MP4 universal: ${err.message}`
              : 'No se pudo convertir el video a MP4.',
        });
      }
    } finally {
      await cleanupJobDir(jobDir);
    }
  });

  app.post('/api/media-job/:jobId/extract-pcm', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de audio inválida o expirada.' });
      return;
    }

    const inPath = path.resolve(jobDir, 'video.bin');
    const pcmPath = path.resolve(jobDir, 'audio16k.pcm');

    try {
      if (!fs.existsSync(inPath)) {
        res.status(400).json({ error: 'No se recibió archivo de video.' });
        return;
      }

      const body = (req.body || {}) as { start?: number; end?: number };
      const ffmpegBin = await ensureFfmpeg();
      const args: string[] = ['-y'];

      if (typeof body.start === 'number' && Number.isFinite(body.start) && body.start > 0) {
        args.push('-ss', String(body.start));
      }
      if (
        typeof body.end === 'number' &&
        Number.isFinite(body.end) &&
        body.end > (body.start || 0)
      ) {
        args.push('-t', String(body.end - (body.start || 0)));
      }

      args.push('-i', inPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', pcmPath);
      await runProcess(ffmpegBin, args, { timeoutMs: 120_000 });

      const stat = await fs.promises.stat(pcmPath);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(stat.size));
      await pipeline(fs.createReadStream(pcmPath), res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Error extrayendo audio PCM: ${err.message}`
              : 'No se pudo extraer la pista de audio.',
        });
      }
    } finally {
      await cleanupJobDir(jobDir);
    }
  });

  app.post('/api/media-job/:jobId/audio-peaks', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de audio inválida o expirada.' });
      return;
    }

    const inPath = path.resolve(jobDir, 'video.bin');
    try {
      if (!fs.existsSync(inPath)) {
        res.status(400).json({ error: 'No se recibió archivo de video.' });
        return;
      }
      const body = (req.body || {}) as { numBins?: number };
      const ffmpegBin = await ensureFfmpeg();
      const result = await extractAudioPeaksFromFile(ffmpegBin, inPath, body.numBins);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Error extrayendo onda de audio: ${err.message}`
            : 'No se pudo analizar la onda de audio.',
      });
    } finally {
      await cleanupJobDir(jobDir);
    }
  });

  // N3 — Análisis de limpieza de audio: silencios (silencedetect) y medición
  // de volumen (loudnorm, primera pasada) sobre el medio subido al trabajo.
  // No modifica el medio: solo devuelve datos para que el editor proponga
  // cortes y ajustes reversibles.
  app.post('/api/media-job/:jobId/audio-cleanup-analyze', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de audio inválida o expirada.' });
      return;
    }

    const inPath = path.resolve(jobDir, 'video.bin');
    try {
      if (!fs.existsSync(inPath)) {
        res.status(400).json({ error: 'No se recibió archivo de video.' });
        return;
      }
      const body = (req.body || {}) as { thresholdDb?: number; minSilenceSec?: number };
      const thresholdDb = Math.max(
        -45,
        Math.min(-22, Number.isFinite(Number(body.thresholdDb)) ? Number(body.thresholdDb) : -34),
      );
      const minSilenceSec = Math.max(
        0.25,
        Math.min(
          1.2,
          Number.isFinite(Number(body.minSilenceSec)) ? Number(body.minSilenceSec) : 0.45,
        ),
      );

      const ffmpegBin = await ensureFfmpeg();

      const silenceRun = await runProcess(
        ffmpegBin,
        [
          '-i',
          inPath,
          '-vn',
          '-af',
          `silencedetect=noise=${thresholdDb}dB:d=${minSilenceSec}`,
          '-f',
          'null',
          '-',
        ],
        { timeoutMs: 300_000, maxOutputBytes: 64 * 1024 * 1024 },
      ).catch((err: { stderr?: string }) => ({ stderr: err?.stderr || '' }));
      const silenceStderr = String(silenceRun.stderr || '');
      const silences = parseSilenceDetectOutput(silenceStderr);
      const durationSec = parseFfmpegDuration(silenceStderr);

      const loudnormRun = await runProcess(
        ffmpegBin,
        [
          '-i',
          inPath,
          '-vn',
          '-af',
          'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json',
          '-f',
          'null',
          '-',
        ],
        { timeoutMs: 300_000, maxOutputBytes: 64 * 1024 * 1024 },
      ).catch((err: { stderr?: string }) => ({ stderr: err?.stderr || '' }));
      const loudnorm = parseLoudnormMeasured(String(loudnormRun.stderr || ''));

      res.json({ durationSec, silences, loudnorm });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Error analizando el audio: ${err.message}`
            : 'No se pudo analizar el audio.',
      });
    } finally {
      await cleanupJobDir(jobDir);
    }
  });

  app.post('/api/media-job/:jobId/export-ffmpeg', async (req: Request, res: Response) => {
    const jobDir = resolveSafeJobDir(String(req.params.jobId || ''));
    if (!jobDir) {
      res.status(404).json({ error: 'Sesión de exportación inválida o expirada.' });
      return;
    }

    const uploadedVideoPath = path.resolve(jobDir, 'video.bin');
    const bgmPath = path.resolve(jobDir, 'audio.bin');
    const subsPath = path.resolve(jobDir, 'subs.ass');
    const outPath = path.resolve(jobDir, 'out.mp4');

    try {
      const body = (req.body || {}) as {
        mediaId?: string;
        saveToBatchFolder?: { projectTitle?: string; fileName?: string };
        settings?: Partial<AssBuilderSettings> & {
          ratio?: '9:16' | '1:1' | '16:9';
          fitMode?: 'cover' | 'blur' | 'fit';
          zoom?: number;
          bright?: number;
          contrast?: number;
          sat?: number;
          volVideo?: number;
          volBgm?: number;
          progressBar?: boolean;
          progressPos?: 'top' | 'bottom';
          progressColor?: string;
          silenceCutEnabled?: boolean;
          speechSegments?: Array<{ start: number; end: number }>;
          audioCleanupEnabled?: boolean;
          audioNormalizeEnabled?: boolean;
          audioDenoiseEnabled?: boolean;
          audioDenoiseStrength?: number;
          loudnormMeasured?: {
            inputI: number;
            inputTp: number;
            inputLra: number;
            inputThresh: number;
            targetOffset: number;
          } | null;
          // N4 — «Terminar mi clip» (acabado opcional al exportar)
          finishClipEnabled?: boolean;
          finishZoomEnabled?: boolean;
          finishZoomIntensity?: number;
          finishZoomMoments?: Array<{ start: number; end: number }>;
          finishKeywordsEnabled?: boolean;
          finishKeywords?: string;
          finishDuckingEnabled?: boolean;
          finishDuckingAmount?: number;
          finishSfxEnabled?: boolean;
          finishSfxVolume?: number;
          finishSfxTimes?: number[];
          transitionIn?: 'none' | 'fade' | 'zoom-punch' | 'slide-up';
          hookEnabled?: boolean;
          hookText?: string;
          hookStyle?: 'white-box' | 'dark-neon' | 'red-hook' | 'minimal-clean';
          hookBgColor?: string;
          hookTextColor?: string;
          hookY?: number;
          hookDurationSec?: number;
        };
        subtitles?: AssSubtitleCue[];
      };

      let sourceVideoPath = uploadedVideoPath;
      if (!fs.existsSync(sourceVideoPath) && body.mediaId) {
        const localPaths = resolveLocalMediaPaths(String(body.mediaId));
        if (localPaths && fs.existsSync(localPaths.binPath)) {
          sourceVideoPath = localPaths.binPath;
        }
      }

      if (!fs.existsSync(sourceVideoPath)) {
        res.status(400).json({ error: 'Falta el video fuente para exportar.' });
        return;
      }

      const s = body.settings || {};
      const ratio = s.ratio || '9:16';
      const W = ratio === '1:1' ? 1080 : ratio === '16:9' ? 1920 : 1080;
      const H = ratio === '9:16' ? 1920 : 1080;
      const trimStart = Math.max(0, Number(s.trimStart || 0));
      const trimEnd = Math.max(trimStart + 0.1, Number(s.trimEnd || trimStart + 10));
      const speed = Math.max(0.25, Math.min(4, Number(s.speed || 1)));
      const fitMode = s.fitMode || 'cover';
      const volVideo = Math.max(0, Math.min(200, Number(s.volVideo ?? 100)));
      const volBgm = Math.max(0, Math.min(200, Number(s.volBgm ?? 35)));
      const hasBgmFile = fs.existsSync(bgmPath) && fs.statSync(bgmPath).size > 0 && volBgm > 0;

      // N4 — «Terminar mi clip»: opciones normalizadas. Si la usuaria no lo
      // activó, enabled=false y no se aplica ningún efecto de acabado.
      const finishOpts = normalizeFinishClipOptions({
        enabled: Boolean(s.finishClipEnabled),
        zoomEnabled: s.finishZoomEnabled !== false,
        zoomIntensity: Number(s.finishZoomIntensity ?? 115),
        zoomMoments: Array.isArray(s.finishZoomMoments) ? s.finishZoomMoments : [],
        duckingEnabled: s.finishDuckingEnabled !== false,
        duckingAmount: Number(s.finishDuckingAmount ?? 60),
        sfxEnabled: Boolean(s.finishSfxEnabled),
        sfxVolume: Number(s.finishSfxVolume ?? 35),
        sfxTimes: Array.isArray(s.finishSfxTimes) ? s.finishSfxTimes : [],
        keywordHighlightEnabled: s.finishKeywordsEnabled !== false,
        keywords: typeof s.finishKeywords === 'string' ? [s.finishKeywords] : [],
      });

      // Resolve jump-cut speech segments safely
      let segments: Array<{ start: number; end: number }> = [{ start: trimStart, end: trimEnd }];
      if (s.silenceCutEnabled && Array.isArray(s.speechSegments) && s.speechSegments.length > 0) {
        const valid = s.speechSegments
          .map((seg) => ({
            start: Math.max(trimStart, Number(seg.start)),
            end: Math.min(trimEnd, Number(seg.end)),
          }))
          .filter(
            (seg) =>
              Number.isFinite(seg.start) && Number.isFinite(seg.end) && seg.end - seg.start >= 0.08,
          )
          .sort((a, b) => a.start - b.start);
        if (valid.length > 0) {
          while (valid.length > 42) {
            let minGapIdx = 0;
            let minGap = Infinity;
            for (let i = 0; i < valid.length - 1; i++) {
              const gap = valid[i + 1].start - valid[i].end;
              if (gap < minGap) {
                minGap = gap;
                minGapIdx = i;
              }
            }
            valid[minGapIdx].end = valid[minGapIdx + 1].end;
            valid.splice(minGapIdx + 1, 1);
          }
          segments = valid;
        }
      }

      const srcDur = Math.max(
        0.1,
        segments.reduce((acc, seg) => acc + Math.max(0, seg.end - seg.start), 0),
      );
      const outDur = srcDur / speed;

      const ffmpegBin = await ensureFfmpeg();

      // Quick probe to see if source video contains an audio stream.
      // ffmpeg -i sin salida siempre termina con código distinto de 0;
      // la información va en stderr, que el wrapper conserva en el error.
      const hasVideoAudio = await runProcess(ffmpegBin, ['-i', sourceVideoPath], {
        timeoutMs: 10_000,
      })
        .then(({ stderr }) => /Stream\s+#0:\d+.*Audio:/i.test(stderr || ''))
        .catch((err: unknown) =>
          /Stream\s+#0:\d+.*Audio:/i.test(err instanceof ProcessRunError ? err.stderr || '' : ''),
        );

      const rawCues = Array.isArray(body.subtitles) ? body.subtitles : [];
      // N4 — Resaltado de palabras clave en los subtítulos (sintaxis *...*
      // que ya entiende el constructor ASS), solo si la usuaria lo activó.
      const cues =
        finishOpts.enabled && finishOpts.keywordHighlightEnabled && finishOpts.keywords.length > 0
          ? highlightKeywordsInCues(rawCues, finishOpts.keywords)
          : rawCues;
      const hasHook = Boolean(s.hookEnabled && s.hookText?.trim());
      const hasAssOverlay = cues.length > 0 || hasHook;

      if (hasAssOverlay) {
        const assContent = buildAssSubtitles(cues, {
          width: W,
          height: H,
          trimStart,
          trimEnd,
          speed,
          speechSegments: segments,
          subUpper: Boolean(s.subUpper ?? true),
          subSize: Number(s.subSize ?? 68),
          subY: Number(s.subY ?? 68),
          subStroke: Number(s.subStroke ?? 13),
          subShadow: Number(s.subShadow ?? 18),
          subColor: String(s.subColor || '#ffffff'),
          subHighlight: String(s.subHighlight || '#facc15'),
          subStrokeColor: String(s.subStrokeColor || '#000000'),
          subBgColor: String(s.subBgColor || '#0f172a'),
          subBgMode: s.subBgMode || 'none',
          hook: hasHook
            ? {
                enabled: true,
                text: String(s.hookText || ''),
                style: s.hookStyle || 'white-box',
                bgColor: String(s.hookBgColor || '#ffffff'),
                textColor: String(s.hookTextColor || '#0f172a'),
                yPct: Number(s.hookY ?? 14),
                durationSec: Number(s.hookDurationSec ?? 3.5),
              }
            : undefined,
        });
        await fs.promises.writeFile(subsPath, assContent, 'utf8');
      }

      // Fast keyframe pre-seek when cutting from deep inside long Desktop videos
      const firstStart = segments[0].start;
      const lastEnd = segments[segments.length - 1].end;
      const preSeek = firstStart > 3 ? Math.max(0, Number((firstStart - 0.5).toFixed(3))) : 0;
      const relSegments = segments.map((seg) => ({
        start: Math.max(0, seg.start - preSeek),
        end: Math.max(0.05, seg.end - preSeek),
      }));

      const filters: string[] = [];

      if (relSegments.length === 1) {
        let vChain = `[0:v]trim=start=${relSegments[0].start.toFixed(3)}:end=${relSegments[0].end.toFixed(3)},setpts=PTS-STARTPTS`;
        if (Math.abs(speed - 1) > 0.005) {
          vChain += `,setpts=PTS/${speed.toFixed(4)}`;
        }
        filters.push(`${vChain}[vtrim]`);
      } else {
        const k = relSegments.length;
        const splitLabels = relSegments.map((_, idx) => `[vs${idx}]`);
        filters.push(`[0:v]split=${k}${splitLabels.join('')}`);
        const sliceLabels: string[] = [];
        for (let idx = 0; idx < k; idx++) {
          const seg = relSegments[idx];
          filters.push(
            `[vs${idx}]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS[vc${idx}]`,
          );
          sliceLabels.push(`[vc${idx}]`);
        }
        const speedSuffix = Math.abs(speed - 1) > 0.005 ? `,setpts=PTS/${speed.toFixed(4)}` : '';
        filters.push(`${sliceLabels.join('')}concat=n=${k}:v=1:a=0${speedSuffix}[vtrim]`);
      }

      if (fitMode === 'fit') {
        filters.push(
          `[vtrim]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black[vframe]`,
        );
      } else if (fitMode === 'blur') {
        filters.push('[vtrim]split=2[vbg][vfg]');
        filters.push(
          `[vbg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:5[vbgb]`,
        );
        filters.push(`[vfg]scale=${W}:${H}:force_original_aspect_ratio=decrease[vfgs]`);
        filters.push('[vbgb][vfgs]overlay=(W-w)/2:(H-h)/2[vframe]');
      } else {
        const zoomFactor = Math.max(1, Math.min(2.5, Number(s.zoom || 100) / 100));
        if (zoomFactor > 1.02) {
          const zW = Math.round(W * zoomFactor);
          const zH = Math.round(H * zoomFactor);
          filters.push(
            `[vtrim]scale=${zW}:${zH}:force_original_aspect_ratio=increase,crop=${W}:${H}:(iw-${W})/2:(ih-${H})/2[vframe]`,
          );
        } else {
          filters.push(
            `[vtrim]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}[vframe]`,
          );
        }
      }

      let curVLabel = 'vframe';
      const bright = Number(s.bright ?? 100);
      const contrast = Number(s.contrast ?? 100);
      const sat = Number(s.sat ?? 100);
      if (bright !== 100 || contrast !== 100 || sat !== 100) {
        const eqB = ((bright - 100) / 200).toFixed(3);
        const eqC = Math.max(0.2, contrast / 100).toFixed(3);
        const eqS = Math.max(0, sat / 100).toFixed(3);
        filters.push(`[${curVLabel}]eq=brightness=${eqB}:contrast=${eqC}:saturation=${eqS}[veq]`);
        curVLabel = 'veq';
      }

      // Entry transition (TikTok / Reels style)
      const transitionIn = s.transitionIn || 'none';
      if (transitionIn === 'fade') {
        filters.push(`[${curVLabel}]fade=t=in:st=0:d=0.45[vtrans]`);
        curVLabel = 'vtrans';
      } else if (transitionIn === 'zoom-punch') {
        filters.push(
          `[${curVLabel}]crop=w='iw/(1+0.15*(1-min(1,t/0.42)))':h='ih/(1+0.15*(1-min(1,t/0.42)))':x='(iw-out_w)/2':y='(ih-out_h)/2',scale=${W}:${H}[vtrans]`,
        );
        curVLabel = 'vtrans';
      } else if (transitionIn === 'slide-up') {
        filters.push(`color=c=black:s=${W}x${H}:r=30:d=${outDur.toFixed(3)}[bgslide]`);
        filters.push(
          `[bgslide][${curVLabel}]overlay=y='if(lt(t,0.40),pow(1-t/0.40,2)*(H*0.20),0)':eof_action=pass[vtrans]`,
        );
        curVLabel = 'vtrans';
      }

      // N4 — Zoom suave de énfasis en los momentos calculados por el
      // editor. Va antes de los subtítulos para que el texto no se mueva.
      if (finishZoomActive(finishOpts)) {
        filters.push(buildEmphasisZoomFilter(finishOpts, W, H, curVLabel, 'vzoom'));
        curVLabel = 'vzoom';
      }

      if (hasAssOverlay) {
        filters.push(`[${curVLabel}]ass=subs.ass[vsub]`);
        curVLabel = 'vsub';
      }

      if (s.progressBar) {
        const cleanHex = String(s.progressColor || '#f43f5e')
          .replace('#', '')
          .replace(/[^a-fA-F0-9]/g, '')
          .padEnd(6, '0')
          .slice(0, 6);
        const barY = s.progressPos === 'bottom' ? H - 8 : 0;
        filters.push(`[${curVLabel}]setsar=1[vmain]`);
        filters.push(`color=c=0x${cleanHex}:s=${W}x8:r=30:d=${outDur.toFixed(3)}[pbar]`);
        filters.push(
          `[vmain][pbar]overlay=x='-W+(t/${outDur.toFixed(3)})*W':y=${barY}:shortest=1,format=yuv420p[vout]`,
        );
      } else {
        filters.push(`[${curVLabel}]setsar=1,format=yuv420p[vout]`);
      }

      const buildAtempoFilters = (spd: number): string[] => {
        const parts: string[] = [];
        let rem = spd;
        while (rem > 2.0) {
          parts.push('atempo=2.0');
          rem /= 2.0;
        }
        while (rem < 0.5) {
          parts.push('atempo=0.5');
          rem /= 0.5;
        }
        if (Math.abs(rem - 1) > 0.005) {
          parts.push(`atempo=${rem.toFixed(4)}`);
        }
        return parts;
      };

      const useVideoAudio = hasVideoAudio && volVideo > 0;
      if (useVideoAudio) {
        const tempoChain = buildAtempoFilters(speed);
        const volStr = `volume=${(volVideo / 100).toFixed(2)}`;
        // N3 — Limpieza de audio: afftdn + loudnorm solo si la usuaria lo
        // activó en el editor; se aplica sobre la voz ya recortada y no
        // toca la música de fondo.
        const cleanupFilters = buildAudioCleanupFilters(
          normalizeAudioCleanupOptions({
            enabled: Boolean(s.audioCleanupEnabled),
            normalize: s.audioNormalizeEnabled !== false,
            denoise: Boolean(s.audioDenoiseEnabled),
            denoiseStrength: Number(s.audioDenoiseStrength ?? 40),
            measured: s.loudnormMeasured ?? null,
          }),
        );
        if (relSegments.length === 1) {
          const aOps = [
            `atrim=start=${relSegments[0].start.toFixed(3)}:end=${relSegments[0].end.toFixed(3)}`,
            'asetpts=PTS-STARTPTS',
            ...tempoChain,
            volStr,
            ...cleanupFilters,
          ];
          filters.push(`[0:a]${aOps.join(',')}[va]`);
        } else {
          const k = relSegments.length;
          const splitLabels = relSegments.map((_, idx) => `[as${idx}]`);
          filters.push(`[0:a]asplit=${k}${splitLabels.join('')}`);
          const sliceLabels: string[] = [];
          for (let idx = 0; idx < k; idx++) {
            const seg = relSegments[idx];
            filters.push(
              `[as${idx}]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS[ac${idx}]`,
            );
            sliceLabels.push(`[ac${idx}]`);
          }
          const postOps = [...tempoChain, volStr, ...cleanupFilters].join(',');
          filters.push(`${sliceLabels.join('')}concat=n=${k}:v=0:a=1,${postOps}[va]`);
        }
      }

      if (hasBgmFile) {
        filters.push(
          `[1:a]aloop=loop=-1:size=2000000000,atrim=0:${outDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${(volBgm / 100).toFixed(2)}[ba]`,
        );
      }

      // Mezcla principal hacia [amain]; la salida final [aout] se cierra
      // más abajo (efecto de sonido N4 y re-muestreo común).
      // N4 — Ducking: la música cargada por la usuaria baja sola cuando
      // hay voz, usando la voz como señal de control (sidechaincompress).
      const duckingOn = finishDuckingActive(finishOpts) && useVideoAudio && hasBgmFile;
      if (useVideoAudio && hasBgmFile && duckingOn) {
        filters.push('[va]asplit=2[vaMix][vaKey]');
        filters.push(buildDuckingFilter(finishOpts, 'ba', 'vaKey', 'baDuck'));
        filters.push('[vaMix][baDuck]amix=inputs=2:duration=shortest:normalize=0[amain]');
      } else if (useVideoAudio && hasBgmFile) {
        filters.push('[va][ba]amix=inputs=2:duration=shortest:normalize=0[amain]');
      } else if (useVideoAudio) {
        filters.push('[va]anull[amain]');
      } else if (hasBgmFile) {
        filters.push('[ba]anull[amain]');
      } else {
        filters.push(`anullsrc=r=48000:cl=stereo:d=${outDur.toFixed(3)}[amain]`);
      }

      // N4 — Efecto de sonido sutil en los cambios de escena (cortes entre
      // bloques de voz), sintetizado por FFmpeg y solo si se activó.
      if (finishSfxActive(finishOpts)) {
        const sfx = buildSfxSourceFilters(finishOpts);
        filters.push(...sfx.filters);
        filters.push(
          `[amain]${sfx.labels.join('')}amix=inputs=${sfx.labels.length + 1}:duration=first:normalize=0[amixout]`,
        );
        filters.push('[amixout]aresample=async=1:first_pts=0[aout]');
      } else {
        filters.push('[amain]aresample=async=1:first_pts=0[aout]');
      }

      const ffmpegArgs: string[] = ['-y'];
      if (preSeek > 0) {
        ffmpegArgs.push('-ss', preSeek.toFixed(3), '-to', (lastEnd + 0.5).toFixed(3));
      }
      ffmpegArgs.push('-i', sourceVideoPath);
      if (hasBgmFile) {
        ffmpegArgs.push('-i', 'audio.bin');
      }
      ffmpegArgs.push(
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-r',
        '30',
        '-vsync',
        'cfr',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        'out.mp4',
      );

      await runProcess(ffmpegBin, ffmpegArgs, { cwd: jobDir, timeoutMs: 300_000 });

      const stat = await fs.promises.stat(outPath);

      if (body.saveToBatchFolder?.fileName) {
        const projFolder = sanitizeDownloadFilename(
          body.saveToBatchFolder.projectTitle || 'ShortStudio_Lote',
        ).replace(/\.[^/.]+$/, '');
        const baseFile = sanitizeDownloadFilename(
          body.saveToBatchFolder.fileName.replace(/\.mp4$/i, ''),
        );
        const batchDir = path.join(os.homedir(), 'Downloads', 'ShortStudio', 'Lotes', projFolder);
        await fs.promises.mkdir(batchDir, { recursive: true });
        let destPath = path.join(batchDir, `${baseFile}.mp4`);
        if (fs.existsSync(destPath)) {
          destPath = path.join(batchDir, `${baseFile}_${Date.now().toString().slice(-4)}.mp4`);
        }
        await fs.promises.copyFile(outPath, destPath);
        res.json({ ok: true, savedPath: destPath, size: stat.size });
        return;
      }

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      await pipeline(fs.createReadStream(outPath), res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Error en renderizado FFmpeg rápido: ${err.message}`
              : 'No se pudo completar el renderizado FFmpeg.',
        });
      }
    } finally {
      await cleanupJobDir(jobDir);
    }
  });
}
