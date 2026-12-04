import type { Express, Request, Response } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { heavyRateLimiter } from '../middleware/rateLimit.ts';
import { runProcess } from '../lib/processRunner.ts';
import { ensureFfmpeg } from '../lib/runtime.ts';

/** Conversión directa a MP4 universal (H.264 + AAC, 30 fps). */
export function registerTranscodeRoutes(app: Express): void {
  app.post(
    '/api/transcode-mp4',
    express.raw({ type: '*/*', limit: '500mb' }),
    heavyRateLimiter,
    async (req: Request, res: Response) => {
      const buf = req.body as Buffer | undefined;
      if (!buf || !Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'No se recibió contenido de video para transcodificar.' });
        return;
      }

      const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const inPath = path.join(os.tmpdir(), `ss_in_${stamp}.bin`);
      const outPath = path.join(os.tmpdir(), `ss_out_${stamp}.mp4`);

      try {
        await fs.promises.writeFile(inPath, buf);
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
        [inPath, outPath].forEach((p) => {
          try {
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch {
            // ignore cleanup errors
          }
        });
      }
    },
  );
}
