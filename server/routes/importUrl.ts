import type { Express, Request, Response } from 'express';
import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { heavyRateLimiter } from '../middleware/rateLimit.ts';
import {
  copyDownloadToPcFolder,
  extractYouTubeId,
  fetchDirectOrYtDlpProxy,
  fetchYouTubeOEmbed,
  handleYouTubeImport,
  normalizeDirectVideoUrl,
  runYtDlpDownload,
  streamYtDlpResult,
  validateExternalUrl,
  type YtDlpControl,
  type YtDlpResult,
} from '../lib/youtube.ts';
import { BROWSER_UA, IS_WINDOWS, MAX_VIDEO_BYTES, refreshYtDlp } from '../lib/runtime.ts';

/**
 * Importación de video desde URL con trabajos en segundo plano:
 * inicio, estado, cancelación y entrega del archivo resultante.
 * El estado de los trabajos vive dentro del registrador, igual que
 * antes vivía dentro de startServer (uno por instancia del servidor).
 */
export function registerImportUrlRoutes(app: Express): void {
  interface ImportUrlJob {
    id: string;
    status: 'running' | 'ready' | 'blocked' | 'error' | 'canceled';
    percent: number;
    label: string;
    saveToPc: boolean;
    savedPcPath?: string;
    abortController: AbortController;
    activeChild?: ChildProcess | null;
    result?: YtDlpResult;
    blocked?: {
      code: 'YOUTUBE_BOT_BLOCK';
      videoId: string;
      title: string;
      author: string;
      thumbnailUrl: string;
      embedUrl: string;
      watchUrl: string;
      reason: string;
    };
    error?: string;
  }

  const importUrlJobs = new Map<string, ImportUrlJob>();

  const scheduleImportJobCleanup = (jobId: string) => {
    setTimeout(
      () => {
        const existing = importUrlJobs.get(jobId);
        if (existing) {
          if (existing.result) {
            void existing.result.cleanup();
          }
          importUrlJobs.delete(jobId);
        }
      },
      10 * 60 * 1000,
    ).unref();
  };

  const runDirectDownloadToTemp = async (
    targetUrl: string,
    onProgress: (pct: number, label: string) => void,
    control?: YtDlpControl,
    depth = 0,
  ): Promise<{ ok: true; result: YtDlpResult } | { ok: false; error: string }> => {
    if (control?.signal?.aborted) {
      return { ok: false, error: 'Descarga cancelada por el usuario.' };
    }
    if (depth > 2) {
      return { ok: false, error: 'No se encontró un archivo de video reproducible en esa URL.' };
    }
    const normalized = normalizeDirectVideoUrl(targetUrl);
    const check = validateExternalUrl(normalized);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    const parsed = check.url;
    const isLikelyDirectMedia = /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(parsed.pathname);

    if (!isLikelyDirectMedia) {
      const ytDlpResult = await runYtDlpDownload(normalized, [], onProgress, control);
      if (control?.signal?.aborted) {
        if (ytDlpResult.ok) await ytDlpResult.cleanup();
        return { ok: false, error: 'Descarga cancelada por el usuario.' };
      }
      if (ytDlpResult.ok) {
        return { ok: true, result: ytDlpResult };
      }
    }

    onProgress(12, 'Conectando con servidor remoto...');
    const timeoutSig = AbortSignal.timeout(45000);
    const fetchSig = control?.signal ? AbortSignal.any([control.signal, timeoutSig]) : timeoutSig;
    const upstream = await fetch(normalized, {
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'video/mp4,video/webm,video/*;q=0.9,*/*;q=0.8',
        Referer: parsed.origin,
      },
      signal: fetchSig,
    });

    if (!upstream.ok || !upstream.body) {
      return {
        ok: false,
        error: `El servidor remoto (${parsed.hostname}) respondió con estado ${upstream.status}.`,
      };
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
      const html = await upstream.text();
      const ogMatch =
        html.match(
          /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
        ) ||
        html.match(
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/i,
        ) ||
        html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
        html.match(/<source[^>]+src=["']([^"']+)["']/i);
      if (ogMatch && ogMatch[1]) {
        const resolved = new URL(ogMatch[1], parsed.href).toString();
        return runDirectDownloadToTemp(resolved, onProgress, control, depth + 1);
      }
      return {
        ok: false,
        error:
          'La URL devolvió una página web y yt-dlp no encontró un flujo de video descargable público.',
      };
    }

    const totalBytes = Number(upstream.headers.get('content-length') || 0);
    if (totalBytes > MAX_VIDEO_BYTES) {
      return { ok: false, error: 'El video supera el límite de 450 MB.' };
    }

    const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'direct_ss_'));
    const cleanup = async () => {
      await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
    };

    const fileName = parsed.pathname.split('/').pop() || `video_${Date.now()}.mp4`;
    const filePath = path.join(workDir, 'clip.mp4');

    try {
      const reader = upstream.body.getReader();
      const out = fs.createWriteStream(filePath);
      let loaded = 0;

      await new Promise<void>((resolve, reject) => {
        out.on('error', reject);
        (async () => {
          try {
            while (true) {
              if (control?.signal?.aborted) {
                throw new Error('Descarga cancelada por el usuario.');
              }
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0) {
                loaded += value.byteLength;
                if (loaded > MAX_VIDEO_BYTES) {
                  throw new Error('El video supera el límite de 450 MB.');
                }
                if (!out.write(Buffer.from(value))) {
                  await new Promise<void>((r) => out.once('drain', r));
                }
                if (totalBytes > 0) {
                  const pct = Math.min(
                    95,
                    Math.max(12, Math.round(12 + (loaded / totalBytes) * 83)),
                  );
                  onProgress(
                    pct,
                    `Descargando MP4... ${pct}% (${(loaded / (1024 * 1024)).toFixed(1)} MB)`,
                  );
                } else {
                  const pseudo = Math.min(90, 15 + Math.round((loaded / (1024 * 1024)) * 2));
                  onProgress(
                    pseudo,
                    `Descargando MP4... ${(loaded / (1024 * 1024)).toFixed(1)} MB`,
                  );
                }
              }
            }
            out.end(resolve);
          } catch (err) {
            reader.cancel().catch(() => {});
            out.destroy();
            reject(err);
          }
        })();
      });

      const mimeType =
        contentType.startsWith('video/') || contentType.startsWith('application/octet-stream')
          ? contentType.split(';')[0]
          : 'video/mp4';

      onProgress(96, 'Video listo, cargando en el editor...');
      return {
        ok: true,
        result: {
          ok: true,
          filePath,
          title: fileName,
          extractor: 'direct-proxy',
          mimeType,
          cleanup,
        },
      };
    } catch (err) {
      await cleanup();
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Error descargando el archivo remoto.',
      };
    }
  };

  app.post('/api/import-url/start', heavyRateLimiter, (req: Request, res: Response) => {
    const body = (req.body || {}) as { url?: string; saveToPc?: boolean };
    const rawUrl = (body.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Ingresa una URL válida.' });
      return;
    }

    const check = validateExternalUrl(rawUrl);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }

    const jobId = crypto.randomBytes(12).toString('hex');
    const abortController = new AbortController();
    const job: ImportUrlJob = {
      id: jobId,
      status: 'running',
      percent: 2,
      label: 'Iniciando descarga...',
      saveToPc: Boolean(body.saveToPc),
      abortController,
      activeChild: null,
    };
    importUrlJobs.set(jobId, job);
    scheduleImportJobCleanup(jobId);

    const updateJob = (pct: number, label: string) => {
      if (job.status !== 'running') return;
      job.percent = Math.max(job.percent, Math.min(98, Math.round(pct)));
      job.label = label;
    };

    const dlControl: YtDlpControl = {
      signal: abortController.signal,
      onSpawn: (child) => {
        job.activeChild = child;
      },
    };

    const isJobCanceled = () =>
      abortController.signal.aborted || (job.status as string) === 'canceled';

    (async () => {
      try {
        const ytId = extractYouTubeId(rawUrl);
        if (ytId) {
          const oembedPromise = fetchYouTubeOEmbed(ytId);
          let attempt = IS_WINDOWS
            ? await runYtDlpDownload(rawUrl, ['-4'], updateJob, dlControl)
            : await runYtDlpDownload(
                rawUrl,
                ['-4', '--extractor-args', 'youtube:player_client=tv_simply,android_vr,ios,web'],
                updateJob,
                dlControl,
              );

          if (isJobCanceled()) {
            if (attempt.ok) await attempt.cleanup();
            return;
          }

          if (!attempt.ok && IS_WINDOWS) {
            updateJob(10, 'Reintentando con cliente alternativo...');
            attempt = await runYtDlpDownload(
              rawUrl,
              ['-4', '--extractor-args', 'youtube:player_client=tv_simply,android_vr,ios,web'],
              updateJob,
              dlControl,
            );
          }

          if (isJobCanceled()) {
            if (attempt.ok) await attempt.cleanup();
            return;
          }

          if (!attempt.ok) {
            // YouTube bloquea seguido a los yt-dlp desactualizados («confirma
            // que no eres un robot»). Antes de rendirse a la pantalla de
            // respaldo: actualizar el motor a la última versión y reintentar
            // una vez con los clientes por defecto (la receta del Conector).
            updateJob(12, 'Actualizando el motor de descarga y reintentando...');
            try {
              await refreshYtDlp();
            } catch {
              // Si la actualización falla, se sigue al respaldo de siempre.
            }
            if (!isJobCanceled()) {
              attempt = await runYtDlpDownload(rawUrl, ['-4'], updateJob, dlControl);
            }
          }

          if (isJobCanceled()) {
            if (attempt.ok) await attempt.cleanup();
            return;
          }

          const oembed = await oembedPromise;
          if (attempt.ok) {
            if (!attempt.title || attempt.title.startsWith('Video_')) {
              attempt.title = oembed.title;
            }
            if (job.saveToPc) {
              job.savedPcPath = await copyDownloadToPcFolder(
                attempt.filePath,
                attempt.title,
                attempt.mimeType,
              );
            }
            job.result = attempt;
            job.percent = 96;
            job.label = 'Descarga completada, cargando en el editor...';
            job.status = 'ready';
            return;
          }

          job.status = 'blocked';
          job.blocked = {
            code: 'YOUTUBE_BOT_BLOCK',
            videoId: ytId,
            title: oembed.title,
            author: oembed.author,
            thumbnailUrl: oembed.thumbnailUrl,
            embedUrl: `https://www.youtube.com/embed/${ytId}?rel=0&playsinline=1`,
            watchUrl: `https://www.youtube.com/watch?v=${ytId}`,
            reason: attempt.reason,
          };
          return;
        }

        const direct = await runDirectDownloadToTemp(rawUrl, updateJob, dlControl);
        if (isJobCanceled()) {
          if (direct.ok) await direct.result.cleanup();
          return;
        }
        if (direct.ok) {
          if (job.saveToPc) {
            job.savedPcPath = await copyDownloadToPcFolder(
              direct.result.filePath,
              direct.result.title,
              direct.result.mimeType,
            );
          }
          job.result = direct.result;
          job.percent = 96;
          job.label = 'Descarga completada, cargando en el editor...';
          job.status = 'ready';
        } else {
          job.status = 'error';
          job.error = direct.error;
        }
      } catch (err) {
        if (job.status === 'canceled' || abortController.signal.aborted) return;
        job.status = 'error';
        job.error =
          err instanceof Error ? err.message : 'Error interno al importar el video desde la URL.';
      }
    })();

    res.json({ jobId });
  });

  app.post('/api/import-url/:jobId/cancel', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = importUrlJobs.get(jobId);
    if (!job) {
      res.status(404).json({ ok: false });
      return;
    }
    job.status = 'canceled';
    job.label = 'Descarga cancelada';
    job.abortController.abort();
    if (job.activeChild) {
      try {
        job.activeChild.kill('SIGTERM');
      } catch {
        // ignore
      }
      job.activeChild = null;
    }
    if (job.result) {
      void job.result.cleanup();
      job.result = undefined;
    }
    res.json({ ok: true });
  });

  app.get('/api/import-url/:jobId/status', (req: Request, res: Response) => {
    const job = importUrlJobs.get(String(req.params.jobId || ''));
    if (!job) {
      res.status(404).json({ error: 'Trabajo de descarga no encontrado.' });
      return;
    }
    res.json({
      status: job.status,
      percent: job.percent,
      label: job.label,
      savedPcPath: job.savedPcPath,
      blocked: job.blocked,
      error: job.error,
    });
  });

  app.get('/api/import-url/:jobId/file', async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = importUrlJobs.get(jobId);
    if (!job || job.status !== 'ready' || !job.result) {
      res.status(404).json({ error: 'Archivo aún no disponible o expirado.' });
      return;
    }
    const result = job.result;
    const savedPcPath = job.savedPcPath;
    importUrlJobs.delete(jobId);
    await streamYtDlpResult(res, result, `ytdlp-${result.extractor}`, savedPcPath);
  });

  app.post('/api/import-url', heavyRateLimiter, async (req: Request, res: Response) => {
    const body = (req.body || {}) as { url?: string };
    const rawUrl = (body.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Ingresa una URL válida.' });
      return;
    }

    const check = validateExternalUrl(rawUrl);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }

    try {
      const ytId = extractYouTubeId(rawUrl);
      if (ytId) {
        await handleYouTubeImport(res, rawUrl, ytId);
        return;
      }
      await fetchDirectOrYtDlpProxy(res, rawUrl);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          error:
            err instanceof Error ? err.message : 'Error interno al importar el video desde la URL.',
        });
      }
    }
  });
}
