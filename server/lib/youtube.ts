import type { Response } from 'express';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Innertube } from 'youtubei.js';
import {
  ANDROID_UA,
  BROWSER_UA,
  IOS_UA,
  IS_WINDOWS,
  MAX_VIDEO_BYTES,
  ensureDenoOnWindows,
  ensureFfmpeg,
  ensureYtDlp,
  fileHasAudioStream,
  resolveFfprobePath,
  verifyFfmpegForMerge,
  type ClientCandidate,
  type YouTubeOEmbed,
} from './runtime.ts';
import { runProcess, spawnProcess } from './processRunner.ts';

/**
 * Descarga e importación desde URL: extracción de ids de YouTube,
 * validación de URL externas (anti-SSRF), descarga con yt-dlp con
 * progreso y cancelación, cliente interno de YouTube y proxy de
 * medios directos.
 */
export function extractYouTubeId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
      const vParam = u.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;

      const parts = u.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v')
      ) {
        const id = parts[1];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^(10\.|127\.|169\.254\.|192\.168\.)/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

export function validateExternalUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; status: number; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, status: 400, error: 'La URL proporcionada no es válida.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, status: 400, error: 'Solo se admiten enlaces http:// o https://.' };
  }
  if (isBlockedHost(parsed.hostname)) {
    return { ok: false, status: 403, error: 'Host no permitido por seguridad.' };
  }
  return { ok: true, url: parsed };
}

export function normalizeDirectVideoUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('dropbox.com')) {
      u.searchParams.set('dl', '1');
      return u.toString();
    }
    if (u.hostname === 'github.com' && u.pathname.includes('/blob/')) {
      return rawUrl
        .replace('https://github.com/', 'https://raw.githubusercontent.com/')
        .replace('/blob/', '/');
    }
  } catch {
    // ignore
  }
  return rawUrl;
}

export async function fetchYouTubeOEmbed(videoId: string): Promise<YouTubeOEmbed> {
  const fallback: YouTubeOEmbed = {
    title: `YouTube_${videoId}`,
    author: 'YouTube',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      title: data.title || fallback.title,
      author: data.author_name || fallback.author,
      thumbnailUrl: data.thumbnail_url || fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

export interface YtDlpResult {
  ok: true;
  filePath: string;
  title: string;
  extractor: string;
  mimeType: string;
  cleanup: () => Promise<void>;
}

export interface YtDlpError {
  ok: false;
  reason: string;
}

function formatBytesPerSec(rawSpeed: string): string {
  const num = Number(rawSpeed);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB/s`;
  if (num >= 1024) return `${(num / 1024).toFixed(0)} KB/s`;
  return `${Math.round(num)} B/s`;
}

export interface YtDlpControl {
  signal?: AbortSignal;
  onSpawn?: (child: ChildProcess) => void;
}

export async function runYtDlpDownload(
  targetUrl: string,
  extraArgs: string[] = [],
  onProgress?: (percent: number, label: string) => void,
  control?: YtDlpControl,
  opts: { disableDeno?: boolean } = {},
): Promise<YtDlpResult | YtDlpError> {
  if (control?.signal?.aborted) {
    return { ok: false, reason: 'Descarga cancelada por el usuario.' };
  }
  onProgress?.(4, 'Preparando motor yt-dlp...');
  const ytDlpBin = await ensureYtDlp();
  if (control?.signal?.aborted) {
    return { ok: false, reason: 'Descarga cancelada por el usuario.' };
  }
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ytdlp_ss_'));

  const cleanup = async () => {
    try {
      await fs.promises.rm(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  };

  try {
    const args: string[] = [
      '--no-warnings',
      '--no-playlist',
      '--force-overwrites',
      '--newline',
      '--progress',
      '--progress-template',
      'download:SS_PROG:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s',
      '--max-filesize',
      '450M',
      '-f',
      'bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=1080]/bv*[height<=1080]+ba/b',
      '--merge-output-format',
      'mp4',
      '-o',
      path.join(workDir, 'clip.%(ext)s'),
      '--print',
      'after_move:%(title)s\t%(extractor_key)s\t%(filepath)s',
      ...extraArgs,
    ];

    let usedDeno = false;
    if (IS_WINDOWS && !opts.disableDeno) {
      onProgress?.(5, 'Verificando runtime Deno (opcional)...');
      let denoExe: string | null = null;
      try {
        denoExe = await ensureDenoOnWindows();
      } catch {
        denoExe = null;
      }
      if (denoExe) {
        args.push('--js-runtimes', `deno:${denoExe}`, '--remote-components', 'ejs:github');
        usedDeno = true;
      }
    } else if (!('electron' in process.versions)) {
      args.push('--js-runtimes', `node:${process.execPath}`);
    }

    onProgress?.(6, 'Verificando FFmpeg (necesario para unir video y audio)...');
    const onFfmpegLabel = (label: string) => onProgress?.(6, label);
    let ffmpegPath = await ensureFfmpeg({ onLabel: onFfmpegLabel });
    let verifiedFfmpeg = await verifyFfmpegForMerge(ffmpegPath);
    if (!verifiedFfmpeg) {
      // Self-healing retry: force a clean automatic reinstall of
      // FFmpeg and check again before giving up on the download.
      onProgress?.(6, 'FFmpeg no respondio: reinstalando automaticamente...');
      ffmpegPath = await ensureFfmpeg({ force: true, onLabel: onFfmpegLabel });
      verifiedFfmpeg = await verifyFfmpegForMerge(ffmpegPath);
    }
    if (!verifiedFfmpeg) {
      await cleanup();
      return {
        ok: false,
        reason:
          'No se pudo instalar FFmpeg automaticamente en tu PC. FFmpeg es necesario para unir el video y el audio, asi que no se entrego una descarga sin audio. Revisa tu conexion a internet e intentalo de nuevo.',
      };
    }
    const mergeFfmpegPath = verifiedFfmpeg.ffmpegPath;
    const ffprobePath = verifiedFfmpeg.ffprobePath;
    if (mergeFfmpegPath !== 'ffmpeg') {
      args.push('--ffmpeg-location', mergeFfmpegPath);
    }
    onProgress?.(7, 'Runtime listo. Conectando con YouTube...');

    args.push('--', targetUrl);
    onProgress?.(8, 'Conectando y obteniendo formatos de video...');

    let highestPct = 8;
    let streamCount = 0;

    const { stdout, stderr, exitCode } = await new Promise<{
      stdout: string;
      stderr: string;
      exitCode: number;
    }>((resolve, reject) => {
      const child = spawnProcess(ytDlpBin, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        // Tope absoluto generoso: el watchdog de inactividad de abajo es
        // el que corta las descargas colgadas en el día a día.
        timeoutMs: 30 * 60_000,
      });
      control?.onSpawn?.(child);

      let stdoutBuf = '';
      let stderrBuf = '';
      let outLineBuf = '';
      let errLineBuf = '';
      let aborted = false;

      // Inactivity watchdog: a healthy download keeps producing
      // progress output, so the timer only fires after 3 minutes of
      // complete silence from yt-dlp (a long FFmpeg merge on a slow
      // disk included), not merely because a download is large/slow.
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      const armWatchdog = () => {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        timeoutTimer = setTimeout(() => {
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          control?.signal?.removeEventListener('abort', onAbort);
          reject(new Error('Tiempo de espera agotado descargando el video.'));
        }, 180_000);
      };

      const onAbort = () => {
        aborted = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        if (timeoutTimer) clearTimeout(timeoutTimer);
        reject(new Error('Descarga cancelada por el usuario.'));
      };
      control?.signal?.addEventListener('abort', onAbort, { once: true });
      armWatchdog();

      const handleLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;

        if (line.includes('[download] Destination:')) {
          streamCount += 1;
          if (streamCount === 1) {
            highestPct = Math.max(highestPct, 10);
            onProgress?.(highestPct, 'Descargando pista de video 1080p...');
          } else {
            highestPct = Math.max(highestPct, 78);
            onProgress?.(highestPct, 'Descargando pista de audio...');
          }
          return;
        }

        if (
          line.includes('[Merger]') ||
          line.includes('Merging formats into') ||
          line.includes('[Fixup')
        ) {
          highestPct = Math.max(highestPct, 94);
          onProgress?.(highestPct, 'Uniendo video y audio MP4 con FFmpeg...');
          return;
        }

        const progIdx = line.indexOf('SS_PROG:');
        if (progIdx !== -1) {
          const payload = line.slice(progIdx + 'SS_PROG:'.length);
          const [rawPct, rawDown, rawTotal, rawEstimate, rawSpeed] = payload.split('|');
          const pctMatch = (rawPct || '').match(/([\d.]+)/);
          let rawPercent = pctMatch ? parseFloat(pctMatch[1]) : NaN;
          if (!Number.isFinite(rawPercent)) {
            const d = Number(rawDown);
            const t = Number(rawTotal) || Number(rawEstimate);
            if (Number.isFinite(d) && Number.isFinite(t) && t > 0) {
              rawPercent = (d / t) * 100;
            }
          }
          if (Number.isFinite(rawPercent)) {
            const clamped = Math.max(0, Math.min(100, rawPercent));
            const mapped =
              streamCount <= 1
                ? Math.round(10 + (clamped / 100) * 68)
                : Math.round(78 + (clamped / 100) * 15);
            highestPct = Math.max(highestPct, Math.min(93, mapped));
            const speedTxt = formatBytesPerSec(rawSpeed || '');
            const phaseLabel = streamCount <= 1 ? 'Descargando video' : 'Descargando audio';
            onProgress?.(
              highestPct,
              `${phaseLabel}... ${Math.round(clamped)}%${speedTxt ? ` (${speedTxt})` : ''}`,
            );
          }
          return;
        }

        const fallbackPct = line.match(/\[download\]\s+([\d.]+)%/);
        if (fallbackPct) {
          const rawPercent = parseFloat(fallbackPct[1]);
          if (Number.isFinite(rawPercent)) {
            const mapped =
              streamCount <= 1
                ? Math.round(10 + (rawPercent / 100) * 68)
                : Math.round(78 + (rawPercent / 100) * 15);
            highestPct = Math.max(highestPct, Math.min(93, mapped));
            onProgress?.(highestPct, `Descargando MP4... ${Math.round(rawPercent)}%`);
          }
        }
      };

      const feedLines = (chunk: Buffer, isErr: boolean) => {
        armWatchdog();
        const text = chunk.toString('utf8');
        if (isErr) {
          stderrBuf += text;
          errLineBuf += text;
          const parts = errLineBuf.split(/\r?\n|\r/);
          errLineBuf = parts.pop() || '';
          for (const p of parts) handleLine(p);
        } else {
          stdoutBuf += text;
          outLineBuf += text;
          const parts = outLineBuf.split(/\r?\n|\r/);
          outLineBuf = parts.pop() || '';
          for (const p of parts) handleLine(p);
        }
      };

      child.stdout?.on('data', (c: Buffer) => feedLines(c, false));
      child.stderr?.on('data', (c: Buffer) => feedLines(c, true));
      child.on('error', (err) => {
        clearTimeout(timeoutTimer);
        control?.signal?.removeEventListener('abort', onAbort);
        if (!aborted) reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timeoutTimer);
        control?.signal?.removeEventListener('abort', onAbort);
        if (aborted) return;
        if (outLineBuf) handleLine(outLineBuf);
        if (errLineBuf) handleLine(errLineBuf);
        resolve({ stdout: stdoutBuf, stderr: stderrBuf, exitCode: code ?? 1 });
      });
    });

    if (exitCode !== 0 && !stdout.trim()) {
      if (usedDeno) {
        // Fallback: reintenta SIN Deno. En Windows 10 el runtime Deno (o el
        // componente EJS remoto) puede fallar; eso no debe impedir la descarga.
        await cleanup();
        onProgress?.(8, 'Reintentando sin Deno (compatibilidad con Windows)...');
        return runYtDlpDownload(targetUrl, extraArgs, onProgress, control, {
          disableDeno: true,
        });
      }
      const cleanReason =
        stderr
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith('ERROR:'))
          .join(' ')
          .replace(/See\s+https?:\/\/\S+.*$/i, '')
          .trim() ||
        stderr.trim() ||
        `yt-dlp terminó con código ${exitCode}.`;
      await cleanup();
      return { ok: false, reason: cleanReason };
    }

    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const lastLine = lines[lines.length - 1] || '';
    const [printedTitle, printedExtractor, printedPath] = lastLine.split('\t');

    // Partial per-format files (clip.f399.mp4, clip.f140.m4a, ...) are
    // the unmerged video/audio tracks: never deliver one of those.
    const isPartialFormatFile = (name: string) => /\.f\d+\./i.test(name);
    let downloadedPath = printedPath ? path.resolve(printedPath) : '';
    if (
      !downloadedPath ||
      !downloadedPath.startsWith(workDir + path.sep) ||
      !fs.existsSync(downloadedPath) ||
      isPartialFormatFile(path.basename(downloadedPath))
    ) {
      const entries = await fs.promises.readdir(workDir);
      const mediaFiles = entries.filter(
        (name) => /\.(mp4|webm|mkv|mov|m4v)$/i.test(name) && !isPartialFormatFile(name),
      );
      // Prefer the merged output file (clip.mp4) over any other candidate.
      const mediaFile =
        mediaFiles.find((name) => name.toLowerCase() === 'clip.mp4') || mediaFiles[0];
      if (!mediaFile) {
        await cleanup();
        return {
          ok: false,
          reason: 'yt-dlp no generó un archivo de video válido.',
        };
      }
      downloadedPath = path.join(workDir, mediaFile);
    }

    const stat = await fs.promises.stat(downloadedPath);
    if (stat.size === 0) {
      await cleanup();
      return { ok: false, reason: 'El archivo descargado está vacío.' };
    }
    if (stat.size > MAX_VIDEO_BYTES) {
      await cleanup();
      return { ok: false, reason: 'El video supera el límite de 450 MB.' };
    }

    // Verify, before reporting success, that the final file really has
    // an audio stream, and treat a non-zero yt-dlp exit code as an error
    // unless that verified final file exists.
    onProgress?.(95, 'Verificando que el video descargado tenga audio...');
    const effectiveFfprobe = ffprobePath ?? (await resolveFfprobePath(mergeFfmpegPath));
    let audioVerified = false;
    if (effectiveFfprobe) {
      audioVerified = await fileHasAudioStream(effectiveFfprobe, downloadedPath);
      if (!audioVerified) {
        await cleanup();
        return {
          ok: false,
          reason:
            'La descarga termino sin pista de audio: el video y el audio no se pudieron unir. No se entrego el video sin audio.',
        };
      }
    } else if (IS_WINDOWS) {
      await cleanup();
      return {
        ok: false,
        reason: 'No se encontro ffprobe junto a FFmpeg para verificar el audio de la descarga.',
      };
    }
    if (exitCode !== 0 && !audioVerified) {
      const cleanReason =
        stderr
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith('ERROR:'))
          .join(' ')
          .replace(/See\s+https?:\/\/\S+.*$/i, '')
          .trim() ||
        stderr.trim() ||
        `yt-dlp terminó con código ${exitCode}.`;
      await cleanup();
      return { ok: false, reason: cleanReason };
    }

    const ext = path.extname(downloadedPath).toLowerCase();
    const mimeType =
      ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';

    onProgress?.(96, 'Video listo, cargando en el editor...');

    return {
      ok: true,
      filePath: downloadedPath,
      title: printedTitle || `Video_${Date.now()}`,
      extractor: (printedExtractor || 'ytdlp').toLowerCase(),
      mimeType,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    const rawMsg = err instanceof Error ? err.message : 'Error ejecutando yt-dlp.';
    return {
      ok: false,
      reason: rawMsg,
    };
  }
}

export async function streamYtDlpResult(
  res: Response,
  result: YtDlpResult,
  sourceLabel?: string,
  savedPcPath?: string,
) {
  try {
    const stat = await fs.promises.stat(result.filePath);
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('X-Video-Title', encodeURIComponent(result.title));
    res.setHeader('X-Video-Source', sourceLabel || `ytdlp-${result.extractor}`);
    if (savedPcPath) {
      res.setHeader('X-Saved-Pc-Path', encodeURIComponent(savedPcPath));
    }
    await pipeline(fs.createReadStream(result.filePath), res);
  } finally {
    await result.cleanup();
  }
}

function getClientUserAgent(client: ClientCandidate): string {
  if (client === 'IOS') return IOS_UA;
  if (client === 'ANDROID' || client === 'ANDROID_VR') return ANDROID_UA;
  return BROWSER_UA;
}

export async function downloadStreamToFile(
  url: string,
  destPath: string,
  userAgent: string,
): Promise<void> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': userAgent,
      Accept: '*/*',
      Referer: 'https://www.youtube.com/',
    },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} al descargar flujo`);
  }
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_VIDEO_BYTES) {
    throw new Error('El video supera el límite de 450 MB.');
  }
  const nodeStream = Readable.fromWeb(
    res.body as unknown as import('node:stream/web').ReadableStream,
  );
  await pipeline(nodeStream, fs.createWriteStream(destPath));
}

export async function handleYouTubeImport(res: Response, rawUrl: string, videoId: string) {
  const oembedPromise = fetchYouTubeOEmbed(videoId);

  // 1. Primary local extractor: yt-dlp (IPv4 + deno JS runtime, zero env vars)
  let ytDlpAttempt = IS_WINDOWS
    ? await runYtDlpDownload(rawUrl, ['-4'])
    : await runYtDlpDownload(rawUrl, [
        '-4',
        '--extractor-args',
        'youtube:player_client=tv_simply,android_vr,ios,web',
      ]);

  if (!ytDlpAttempt.ok && IS_WINDOWS) {
    ytDlpAttempt = await runYtDlpDownload(rawUrl, [
      '-4',
      '--extractor-args',
      'youtube:player_client=tv_simply,android_vr,ios,web',
    ]);
  }

  if (ytDlpAttempt.ok) {
    const oembed = await oembedPromise;
    if (!ytDlpAttempt.title || ytDlpAttempt.title.startsWith('Video_')) {
      ytDlpAttempt.title = oembed.title;
    }
    await streamYtDlpResult(res, ytDlpAttempt, 'ytdlp-youtube');
    return;
  }

  let lastReason = ytDlpAttempt.reason;

  // 2. Secondary fallback via youtubei.js
  const clients: ClientCandidate[] = ['IOS', 'ANDROID_VR', 'ANDROID', 'TV', 'WEB'];
  const oembed = await oembedPromise;

  try {
    const yt = await Innertube.create({ generate_session_locally: true });

    for (const client of clients) {
      try {
        const info = await yt.getBasicInfo(videoId, { client });
        const playStatus = info.playability_status?.status;
        if (playStatus && playStatus !== 'OK') {
          lastReason = info.playability_status?.reason || lastReason;
          continue;
        }

        const muxed = (info.streaming_data?.formats || []).filter(
          (f) => f.has_video && f.has_audio && f.mime_type?.includes('mp4'),
        );
        muxed.sort((a, b) => (b.height || 0) - (a.height || 0));
        const bestMuxed = muxed.find((f) => (f.height || 0) <= 720) || muxed[0];
        const ua = getClientUserAgent(client);

        if (bestMuxed) {
          const streamUrl = await bestMuxed.decipher(yt.session.player);
          if (streamUrl) {
            const upstream = await fetch(streamUrl, {
              headers: {
                'User-Agent': ua,
                Referer: 'https://www.youtube.com/',
              },
              signal: AbortSignal.timeout(60000),
            });
            if (upstream.ok && upstream.body) {
              res.setHeader('Content-Type', 'video/mp4');
              res.setHeader('X-Video-Title', encodeURIComponent(oembed.title));
              res.setHeader('X-Video-Source', `youtube-${client.toLowerCase()}`);
              const len = upstream.headers.get('content-length');
              if (len) res.setHeader('Content-Length', len);

              const nodeStream = Readable.fromWeb(
                upstream.body as unknown as import('node:stream/web').ReadableStream,
              );
              await pipeline(nodeStream, res);
              return;
            }
          }
        }

        const adaptive = info.streaming_data?.adaptive_formats || [];
        const videoFormats = adaptive
          .filter(
            (f) =>
              f.has_video &&
              !f.has_audio &&
              (f.mime_type?.includes('video/mp4') || f.mime_type?.includes('avc1')),
          )
          .sort((a, b) => (b.height || 0) - (a.height || 0));
        const bestVideo = videoFormats.find((f) => (f.height || 0) <= 1080) || videoFormats[0];

        const audioFormats = adaptive
          .filter((f) => f.has_audio && !f.has_video && f.mime_type?.includes('audio/mp4'))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        const bestAudio = audioFormats[0];

        if (bestVideo && bestAudio) {
          const videoUrl = await bestVideo.decipher(yt.session.player);
          const audioUrl = await bestAudio.decipher(yt.session.player);
          if (videoUrl && audioUrl) {
            const stamp = `${videoId}_${Date.now()}`;
            const tmpVideo = path.join(os.tmpdir(), `yt_v_${stamp}.mp4`);
            const tmpAudio = path.join(os.tmpdir(), `yt_a_${stamp}.m4a`);
            const tmpOut = path.join(os.tmpdir(), `yt_out_${stamp}.mp4`);
            try {
              await Promise.all([
                downloadStreamToFile(videoUrl, tmpVideo, ua),
                downloadStreamToFile(audioUrl, tmpAudio, ua),
              ]);
              const ffmpegBin = await ensureFfmpeg();
              await runProcess(ffmpegBin, [
                '-y',
                '-i',
                tmpVideo,
                '-i',
                tmpAudio,
                '-c',
                'copy',
                '-movflags',
                '+faststart',
                tmpOut,
              ]);
              const stat = fs.statSync(tmpOut);
              if (stat.size > MAX_VIDEO_BYTES) {
                throw new Error('El video excede el límite de 450 MB.');
              }
              res.setHeader('Content-Type', 'video/mp4');
              res.setHeader('Content-Length', String(stat.size));
              res.setHeader('X-Video-Title', encodeURIComponent(oembed.title));
              res.setHeader('X-Video-Source', `youtube-${client.toLowerCase()}-mux`);
              await pipeline(fs.createReadStream(tmpOut), res);
              return;
            } finally {
              [tmpVideo, tmpAudio, tmpOut].forEach((p) => {
                try {
                  if (fs.existsSync(p)) fs.unlinkSync(p);
                } catch {
                  // ignore
                }
              });
            }
          }
        }
      } catch (err) {
        if (!lastReason && err instanceof Error) {
          lastReason = err.message;
        }
      }
    }
  } catch {
    // preserve yt-dlp reason
  }

  if (!res.headersSent) {
    res.status(422).json({
      code: 'YOUTUBE_BOT_BLOCK',
      videoId,
      title: oembed.title,
      author: oembed.author,
      thumbnailUrl: oembed.thumbnailUrl,
      embedUrl: `https://www.youtube.com/embed/${videoId}?rel=0&playsinline=1`,
      watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
      reason: lastReason,
    });
  }
}

export async function fetchDirectOrYtDlpProxy(
  res: Response,
  rawUrl: string,
  depth = 0,
): Promise<void> {
  if (depth > 2) {
    res.status(422).json({ error: 'No se encontró un archivo de video reproducible en esa URL.' });
    return;
  }

  const targetUrl = normalizeDirectVideoUrl(rawUrl);
  const check = validateExternalUrl(targetUrl);
  if (!check.ok) {
    res.status(check.status).json({ error: check.error });
    return;
  }
  const parsed = check.url;

  const host = parsed.hostname.toLowerCase();
  const isLikelyDirectMedia = /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(parsed.pathname);

  if (!isLikelyDirectMedia) {
    const ytDlpResult = await runYtDlpDownload(targetUrl);
    if (ytDlpResult.ok) {
      await streamYtDlpResult(res, ytDlpResult);
      return;
    }
  }

  const upstream = await fetch(targetUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'video/mp4,video/webm,video/*;q=0.9,*/*;q=0.8',
      Referer: parsed.origin,
    },
    signal: AbortSignal.timeout(45000),
  });

  if (!upstream.ok || !upstream.body) {
    res.status(422).json({
      error: `El servidor remoto (${host}) respondió con estado ${upstream.status}.`,
    });
    return;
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
      await fetchDirectOrYtDlpProxy(res, resolved, depth + 1);
      return;
    }

    res.status(422).json({
      error:
        'La URL devolvió una página web y yt-dlp no encontró un flujo de video descargable público.',
    });
    return;
  }

  const len = Number(upstream.headers.get('content-length') || 0);
  if (len > MAX_VIDEO_BYTES) {
    res.status(413).json({ error: 'El video supera el límite de 450 MB.' });
    return;
  }

  const mime =
    contentType.startsWith('video/') || contentType.startsWith('application/octet-stream')
      ? contentType.split(';')[0]
      : 'video/mp4';

  const fileName = parsed.pathname.split('/').pop() || `video_${Date.now()}.mp4`;
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Video-Title', encodeURIComponent(fileName));
  res.setHeader('X-Video-Source', 'direct-proxy');
  if (len > 0) res.setHeader('Content-Length', String(len));

  const nodeStream = Readable.fromWeb(
    upstream.body as unknown as import('node:stream/web').ReadableStream,
  );
  await pipeline(nodeStream, res);
}

export function sanitizeDownloadFilename(rawTitle: string): string {
  const cleaned = String(rawTitle || 'ShortStudio_Video')
    // eslint-disable-next-line no-control-regex -- se eliminan caracteres de control a propósito
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return cleaned || `ShortStudio_${Date.now()}`;
}

export async function copyDownloadToPcFolder(
  sourceFilePath: string,
  rawTitle: string,
  mimeType: string,
): Promise<string | undefined> {
  if (!IS_WINDOWS) return undefined;
  try {
    const ext = mimeType.includes('webm')
      ? '.webm'
      : mimeType.includes('quicktime')
        ? '.mov'
        : '.mp4';
    const baseDir = path.join(os.homedir(), 'Downloads', 'ShortStudio');
    await fs.promises.mkdir(baseDir, { recursive: true });
    const safeTitle = sanitizeDownloadFilename(rawTitle);
    const hasExt = /\.(mp4|webm|mov|m4v)$/i.test(safeTitle);
    let destPath = path.join(baseDir, hasExt ? safeTitle : `${safeTitle}${ext}`);
    if (fs.existsSync(destPath)) {
      const stem = hasExt ? safeTitle.replace(/\.[^/.]+$/, '') : safeTitle;
      destPath = path.join(baseDir, `${stem}_${Date.now().toString().slice(-4)}${ext}`);
    }
    await fs.promises.copyFile(sourceFilePath, destPath);
    return destPath;
  } catch {
    return undefined;
  }
}
