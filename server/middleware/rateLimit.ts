import type { NextFunction, Request, Response } from 'express';
import { RateLimitError } from '../lib/errors.ts';

/**
 * Rate limiting local, en memoria, por ventana deslizante.
 *
 * El servidor solo escucha en el propio equipo (127.0.0.1), así que esto
 * no defiende de internet: protege la API de ráfagas accidentales o de
 * un cliente en bucle (la propia app, una extensión, un script) que
 * podría lanzar cientos de descargas o exportaciones a la vez y tumbar
 * la máquina. Por eso los límites son generosos para un uso humano y
 * solo cortan el abuso claro.
 *
 * La clave es la IP de origen (en local, casi siempre 127.0.0.1) más,
 * cuando existe, el token de la API recortado, para que dos programas
 * distintos en la misma máquina no compartan cubo.
 */

export interface RateLimitOptions {
  /** Ventana de la ventana deslizante, en ms. */
  windowMs: number;
  /** Máximo de peticiones por clave dentro de la ventana. */
  maxRequests: number;
  /** Nombre del cubo, para los logs y mensajes. */
  name: string;
}

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();
  let lastSweep = Date.now();

  const sweep = (now: number) => {
    if (now - lastSweep < options.windowMs) return;
    lastSweep = now;
    for (const [key, bucket] of buckets) {
      bucket.timestamps = bucket.timestamps.filter((t) => now - t < options.windowMs);
      if (bucket.timestamps.length === 0) buckets.delete(key);
    }
  };

  return (req: Request, _res: Response, next: NextFunction): void => {
    const now = Date.now();
    sweep(now);
    const tokenHeader = req.headers['x-shortstudio-token'];
    const tokenPart = typeof tokenHeader === 'string' ? tokenHeader.slice(0, 8) : 'anon';
    const key = `${options.name}:${req.ip || req.socket.remoteAddress || 'local'}:${tokenPart}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < options.windowMs);
    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
      next(
        new RateLimitError(
          retryAfterSec,
          `Demasiadas peticiones a ${options.name}: espera ${retryAfterSec} s y reinténtalo.`,
        ),
      );
      return;
    }
    bucket.timestamps.push(now);
    next();
  };
}

/** Límite general de la API: 600 peticiones por minuto y cliente. */
export const apiRateLimiter = createRateLimiter({
  name: 'la API',
  windowMs: 60_000,
  maxRequests: 600,
});

/**
 * Límite estricto para operaciones caras (importar/descargar, trabajos
 * de medios, exportación): 30 por minuto. Un humano no llega; un bucle
 * sí, y cada una de estas operaciones lanza procesos pesados.
 */
export const heavyRateLimiter = createRateLimiter({
  name: 'las operaciones pesadas',
  windowMs: 60_000,
  maxRequests: 30,
});
