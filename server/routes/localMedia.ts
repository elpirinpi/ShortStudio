import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MAX_VIDEO_BYTES, getActiveMediaDir } from '../lib/runtime.ts';

/**
 * Almacenamiento local de medios de escritorio: subida en streaming
 * con tope de tamaño (auditoría A3), lectura con soporte de rangos
 * para el reproductor y borrado.
 */
// Persistent Desktop local media storage (supports >250 MB videos without IDB/RAM bloat)
export const resolveLocalMediaPaths = (rawId: string) => {
  const mediaDir = getActiveMediaDir();
  if (!mediaDir || !/^[a-zA-Z0-9_-]{4,80}$/.test(rawId)) return null;
  const root = path.resolve(mediaDir);
  const binPath = path.resolve(root, `${rawId}.bin`);
  const metaPath = path.resolve(root, `${rawId}.json`);
  if (!binPath.startsWith(root + path.sep) || !metaPath.startsWith(root + path.sep)) {
    return null;
  }
  return { binPath, metaPath };
};

export function registerLocalMediaRoutes(app: Express): void {
  app.post('/api/local-media/:mediaId', async (req: Request, res: Response) => {
    const paths = resolveLocalMediaPaths(String(req.params.mediaId || ''));
    if (!paths) {
      res.status(404).json({ error: 'Almacenamiento local de escritorio no disponible.' });
      return;
    }
    // A3 (auditoría): la subida cuenta los bytes en streaming y se
    // aborta al superar el mismo tope que usan el resto de endpoints;
    // antes se volcaba a disco sin ningún límite y podía llenarlo.
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (declaredLength > MAX_VIDEO_BYTES) {
      res.status(413).json({
        error: `El archivo supera el límite de ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`,
      });
      return;
    }
    const tmpPath = `${paths.binPath}.part`;
    let receivedBytes = 0;
    let limitExceeded = false;
    const countingStream = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_VIDEO_BYTES) {
          limitExceeded = true;
          callback(
            new Error(
              `El archivo supera el límite de ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`,
            ),
          );
          return;
        }
        callback(null, chunk);
      },
    });
    try {
      await pipeline(req, countingStream, fs.createWriteStream(tmpPath));
      if (fs.existsSync(paths.binPath)) {
        await fs.promises.unlink(paths.binPath).catch(() => {});
      }
      await fs.promises.rename(tmpPath, paths.binPath);
      const rawName = String(req.headers['x-media-name'] || '');
      const name = rawName ? decodeURIComponent(rawName) : `${req.params.mediaId}.mp4`;
      const mimeType = String(req.headers['content-type'] || 'video/mp4').split(';')[0];
      await fs.promises.writeFile(
        paths.metaPath,
        JSON.stringify({ name, mimeType, createdAt: new Date().toISOString() }),
        'utf8',
      );
      res.json({ ok: true });
    } catch (err) {
      // El parcial siempre se borra, también cuando se aborta por tamaño.
      await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
      if (limitExceeded) {
        res.status(413).json({
          error: `El archivo supera el límite de ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`,
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error guardando video en disco.',
      });
    }
  });

  app.head('/api/local-media/:mediaId', async (req: Request, res: Response) => {
    const paths = resolveLocalMediaPaths(String(req.params.mediaId || ''));
    if (!paths || !fs.existsSync(paths.binPath)) {
      res.status(404).end();
      return;
    }
    try {
      const stat = await fs.promises.stat(paths.binPath);
      let mimeType = 'video/mp4';
      let name = '';
      if (fs.existsSync(paths.metaPath)) {
        const meta = JSON.parse(await fs.promises.readFile(paths.metaPath, 'utf8')) as {
          mimeType?: string;
          name?: string;
        };
        if (meta.mimeType) mimeType = meta.mimeType;
        if (meta.name) name = meta.name;
      }
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Accept-Ranges', 'bytes');
      if (name) res.setHeader('X-Media-Name', encodeURIComponent(name));
      res.status(200).end();
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/local-media/:mediaId', async (req: Request, res: Response) => {
    const paths = resolveLocalMediaPaths(String(req.params.mediaId || ''));
    if (!paths || !fs.existsSync(paths.binPath)) {
      res.status(404).json({ error: 'Video local no encontrado en disco.' });
      return;
    }
    try {
      const stat = await fs.promises.stat(paths.binPath);
      let mimeType = 'video/mp4';
      if (fs.existsSync(paths.metaPath)) {
        const meta = JSON.parse(await fs.promises.readFile(paths.metaPath, 'utf8')) as {
          mimeType?: string;
        };
        if (meta.mimeType) mimeType = meta.mimeType;
      }

      const range = req.headers.range;
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', mimeType);

      if (range) {
        const match = range.match(/bytes=(\d*)-(\d*)/);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(stat.size - 1, parseInt(match[2], 10)) : stat.size - 1;
          if (start >= stat.size || end < start) {
            res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
            return;
          }
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          await pipeline(fs.createReadStream(paths.binPath, { start, end }), res).catch(() => {});
          return;
        }
      }

      res.setHeader('Content-Length', String(stat.size));
      await pipeline(fs.createReadStream(paths.binPath), res).catch(() => {});
    } catch {
      if (!res.headersSent) res.status(500).end();
    }
  });

  app.delete('/api/local-media/:mediaId', async (req: Request, res: Response) => {
    const paths = resolveLocalMediaPaths(String(req.params.mediaId || ''));
    if (!paths) {
      res.status(404).json({ ok: false });
      return;
    }
    await Promise.all([
      fs.promises.rm(paths.binPath, { force: true }).catch(() => {}),
      fs.promises.rm(paths.metaPath, { force: true }).catch(() => {}),
      fs.promises.rm(`${paths.binPath}.part`, { force: true }).catch(() => {}),
    ]);
    res.json({ ok: true });
  });

  app.delete('/api/local-media', async (_req: Request, res: Response) => {
    const mediaDir = getActiveMediaDir();
    if (!mediaDir) {
      res.json({ ok: false });
      return;
    }
    try {
      const entries = await fs.promises.readdir(mediaDir);
      await Promise.all(
        entries.map((name) =>
          fs.promises
            .rm(path.join(mediaDir, name), { recursive: true, force: true })
            .catch(() => {}),
        ),
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false });
    }
  });
}
