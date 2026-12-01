import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupOrphanedTempFiles } from './server/cleanup.ts';
import { globalErrorHandler } from './server/lib/errors.ts';
import { logger } from './server/lib/logger.ts';
import {
  PORT,
  getActiveMediaDir,
  setActiveBinDir,
  setActiveMediaDir,
} from './server/lib/runtime.ts';
import { createApiTokenAuth } from './server/middleware/auth.ts';
import { apiRateLimiter } from './server/middleware/rateLimit.ts';
import { registerAudioPeaksRoutes } from './server/routes/audioPeaks.ts';
import { registerGroqRoutes } from './server/routes/groq.ts';
import { registerImportUrlRoutes } from './server/routes/importUrl.ts';
import { registerLocalMediaRoutes } from './server/routes/localMedia.ts';
import { registerMediaJobRoutes } from './server/routes/mediaJobs.ts';
import { registerTranscodeRoutes } from './server/routes/transcode.ts';

export interface StartServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  binDir?: string;
  mediaDir?: string;
  // C1: token de la API local. Si no se pasa, se usa la variable de
  // entorno SHORTSTUDIO_API_TOKEN o se genera uno aleatorio por proceso.
  apiToken?: string;
}

export async function startServer(options: StartServerOptions = {}) {
  if (options.binDir) {
    setActiveBinDir(options.binDir);
  }
  if (options.mediaDir) {
    setActiveMediaDir(options.mediaDir);
    fs.mkdirSync(options.mediaDir, { recursive: true });
  }

  void cleanupOrphanedTempFiles();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Autenticación por token (C1) y rate limiting local: ver
  // server/middleware/auth.ts y server/middleware/rateLimit.ts.
  const auth = createApiTokenAuth(options.apiToken);
  const apiToken = auth.apiToken;
  app.use(auth.tokenCookieMiddleware);
  app.use('/api', apiRateLimiter);
  app.use('/api', auth.requireApiToken);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      platform: process.platform,
      desktopMediaEnabled: Boolean(getActiveMediaDir()),
      developer: 'Kelly Benjamin De La Cruz',
    });
  });


  registerLocalMediaRoutes(app);
  registerAudioPeaksRoutes(app);
  registerImportUrlRoutes(app);
  registerMediaJobRoutes(app);
  registerTranscodeRoutes(app);
  registerGroqRoutes(app);

  // Manejador global de errores clasificados (server/lib/errors.ts).
  app.use(globalErrorHandler);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir =
      options.distDir ||
      process.env.SHORTSTUDIO_DIST_DIR ||
      path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // C1: por defecto el servidor solo escucha en el propio equipo. Para
  // exponerlo en la red local hay que pedirlo de forma explícita con
  // options.host o con la variable de entorno SHORTSTUDIO_HOST=0.0.0.0
  // (e incluso entonces la API seguirá exigiendo el token).
  const targetHost = options.host || process.env.SHORTSTUDIO_HOST || '127.0.0.1';
  const targetPort = options.port !== undefined ? options.port : PORT;

  return await new Promise<{
    app: ReturnType<typeof express>;
    server: import('node:http').Server;
    port: number;
    apiToken: string;
  }>((resolve, reject) => {
    const server = app.listen(targetPort, targetHost, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;
      logger.info({ host: targetHost, port: actualPort }, 'ShortStudio server listening');
      resolve({ app, server, port: actualPort, apiToken });
    });
    server.once('error', (err) => {
      reject(err);
    });
  });
}

const entryArg = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentFile = fileURLToPath(import.meta.url);
if (entryArg && entryArg === currentFile) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
