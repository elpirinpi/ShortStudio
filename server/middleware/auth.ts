import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../lib/errors.ts';

/**
 * Autenticación por token de la API local (auditoría C1).
 *
 *  - Se genera un token aleatorio por proceso (o lo fija quien arranca
 *    el servidor con options.apiToken / SHORTSTUDIO_API_TOKEN).
 *  - El frontend lo sirve ESTE mismo servidor (mismo origen), así que
 *    el token se entrega al navegador como cookie HttpOnly al cargar la
 *    página y el navegador lo reenvía automáticamente en cada petición
 *    /api/*, incluidos los <video src="/api/local-media/..."> que no
 *    pueden enviar cabeceras personalizadas.
 *  - Los clientes que no son navegador envían el token en la cabecera
 *    X-ShortStudio-Token, como ya hace el conector de Windows.
 *  - La comparación es en tiempo constante (timingSafeEqual).
 */

export const API_TOKEN_HEADER = 'x-shortstudio-token';
export const API_TOKEN_COOKIE = 'shortstudio_api_token';

export interface ApiTokenAuth {
  apiToken: string;
  /** Fija/renueva la cookie con el token en respuestas que no son de la API. */
  tokenCookieMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  /** Exige token válido en /api/* (salvo el health check). */
  requireApiToken: (req: Request, res: Response, next: NextFunction) => void;
  hasValidApiToken: (candidate: string | undefined) => boolean;
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function createApiTokenAuth(configuredToken?: string): ApiTokenAuth {
  const apiToken =
    configuredToken ||
    process.env.SHORTSTUDIO_API_TOKEN ||
    crypto.randomBytes(32).toString('hex');
  const apiTokenBuffer = Buffer.from(apiToken, 'utf8');

  const hasValidApiToken = (candidate: string | undefined): boolean => {
    if (!candidate) return false;
    const buf = Buffer.from(candidate, 'utf8');
    return buf.length === apiTokenBuffer.length && crypto.timingSafeEqual(buf, apiTokenBuffer);
  };

  // Entrega del token: las respuestas que no son de la API (la página y
  // sus recursos) fijan o renuevan la cookie con el token vigente, para
  // que un reinicio del servidor no deje al navegador con un token viejo.
  const tokenCookieMiddleware = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.path.startsWith('/api')) {
      res.setHeader(
        'Set-Cookie',
        `${API_TOKEN_COOKIE}=${encodeURIComponent(apiToken)}; HttpOnly; SameSite=Strict; Path=/`
      );
    }
    next();
  };

  // Validación: todas las rutas /api/* exigen el token, salvo el health
  // check, que no expone datos ni permite ninguna acción.
  const requireApiToken = (req: Request, res: Response, next: NextFunction): void => {
    if (req.path === '/health' && req.method === 'GET') {
      next();
      return;
    }
    const headerValue = req.headers[API_TOKEN_HEADER];
    const candidate =
      (Array.isArray(headerValue) ? headerValue[0] : headerValue) ||
      readCookie(req, API_TOKEN_COOKIE);
    if (hasValidApiToken(candidate)) {
      next();
      return;
    }
    next(new UnauthorizedError());
  };

  return { apiToken, tokenCookieMiddleware, requireApiToken, hasValidApiToken };
}
