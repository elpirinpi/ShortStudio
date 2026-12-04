import type { Express, Request, Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureFfmpeg } from '../lib/runtime.ts';
import { runProcess } from '../lib/processRunner.ts';

/**
 * Puente local hacia la API de transcripción de Groq.
 *
 * El cliente envía la ventana de audio en WAV (PCM 16 kHz, ~9,6 MB por
 * 300 s). Subir eso tal cual desde conexiones lentas hacía morir la
 * primera ventana y la app caía a Whisper local sin explicación. Aquí el
 * servidor lo comprime con FFmpeg a FLAC 16 kHz mono (el formato que la
 * documentación de Groq recomienda para comprimir, sin pérdida y varias
 * veces más ligero que el WAV; con Opus y MP3 de respaldo) y lo reenvía
 * a Groq con la clave del propio usuario (cabecera x-groq-key; nunca se
 * guarda ni se registra).
 *
 * Si Groq responde un error, se devuelve su mensaje real para que la app
 * lo enseñe en vez de un genérico «falló».
 */
const GROQ_STT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const ALLOWED_MODELS = new Set(['whisper-large-v3-turbo', 'whisper-large-v3']);

interface UploadFile {
  filePath: string;
  fileName: string;
  contentType: string;
}

async function encodeForUpload(
  ffmpeg: string,
  wavPath: string,
  tmpDir: string,
): Promise<UploadFile> {
  const flacPath = path.join(tmpDir, 'audio.flac');
  try {
    await runProcess(
      ffmpeg,
      ['-v', 'error', '-i', wavPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'flac', flacPath],
      { timeoutMs: 120_000 },
    );
    if (fs.existsSync(flacPath) && fs.statSync(flacPath).size > 0) {
      return { filePath: flacPath, fileName: 'audio.flac', contentType: 'audio/flac' };
    }
  } catch {
    // Sin FLAC en este FFmpeg: se prueba Opus.
  }
  const oggPath = path.join(tmpDir, 'audio.ogg');
  try {
    await runProcess(
      ffmpeg,
      [
        '-v',
        'error',
        '-i',
        wavPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'libopus',
        '-b:a',
        '24k',
        oggPath,
      ],
      { timeoutMs: 120_000 },
    );
    if (fs.existsSync(oggPath) && fs.statSync(oggPath).size > 0) {
      return { filePath: oggPath, fileName: 'audio.ogg', contentType: 'audio/ogg' };
    }
  } catch {
    // Sin libopus en este FFmpeg: se prueba MP3.
  }
  const mp3Path = path.join(tmpDir, 'audio.mp3');
  try {
    await runProcess(
      ffmpeg,
      [
        '-v',
        'error',
        '-i',
        wavPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '32k',
        mp3Path,
      ],
      { timeoutMs: 120_000 },
    );
    if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 0) {
      return { filePath: mp3Path, fileName: 'audio.mp3', contentType: 'audio/mpeg' };
    }
  } catch {
    // Sin codificadores: se envía el WAV original.
  }
  return { filePath: wavPath, fileName: 'audio.wav', contentType: 'audio/wav' };
}

export function registerGroqRoutes(app: Express): void {
  app.post(
    '/api/groq/transcribe',
    express.raw({ type: '*/*', limit: '12mb' }),
    async (req: Request, res: Response) => {
      const apiKey = (req.header('x-groq-key') || '').trim();
      if (!apiKey) {
        res.status(400).json({ error: 'Falta la clave de Groq.' });
        return;
      }
      const model = String(req.query.model || 'whisper-large-v3-turbo');
      if (!ALLOWED_MODELS.has(model)) {
        res.status(400).json({ error: 'Modelo de Groq no admitido.' });
        return;
      }
      const language = String(req.query.language || '');
      const wav = req.body as Buffer;
      if (!Buffer.isBuffer(wav) || wav.length === 0) {
        res.status(400).json({ error: 'No se recibió audio para transcribir.' });
        return;
      }

      const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ss_groq_'));
      try {
        const wavPath = path.join(tmpDir, 'audio.wav');
        await fs.promises.writeFile(wavPath, wav);
        const ffmpeg = await ensureFfmpeg();
        const upload = await encodeForUpload(ffmpeg, wavPath, tmpDir);
        const bytes = await fs.promises.readFile(upload.filePath);

        const form = new FormData();
        form.append('file', new Blob([bytes], { type: upload.contentType }), upload.fileName);
        form.append('model', model);
        form.append('response_format', 'verbose_json');
        form.append('timestamp_granularities[]', 'word');
        form.append('timestamp_granularities[]', 'segment');
        if (language && language !== 'auto') form.append('language', language);

        let groqResp: globalThis.Response;
        try {
          groqResp = await fetch(GROQ_STT_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: form,
            signal: AbortSignal.timeout(240_000),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'error de red';
          res.status(502).json({
            error: `El equipo no pudo contactar con Groq (${msg}). En algunas redes Groq solo responde con VPN.`,
          });
          return;
        }

        const text = await groqResp.text();
        if (!groqResp.ok) {
          let detail = text.slice(0, 300);
          try {
            const parsed = JSON.parse(text) as { error?: { message?: string } };
            if (parsed?.error?.message) detail = parsed.error.message;
          } catch {
            // Se conserva el texto crudo recortado.
          }
          res.status(502).json({
            error: `Groq respondió ${groqResp.status}: ${detail}`,
            groqStatus: groqResp.status,
          });
          return;
        }
        res.type('application/json').send(text);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'error desconocido';
        res.status(500).json({ error: `Fallo preparando la transcripción: ${msg}` });
      } finally {
        fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  );
}
