import type { NextFunction, Request, Response } from 'express';
import { logger } from './logger.ts';

/**
 * Errores clasificados por tipo. Cada clase lleva el código HTTP que le
 * corresponde y un `code` estable para que el cliente (y los logs)
 * puedan distinguir la causa sin parsear mensajes de texto.
 */
export type AppErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMIT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UPSTREAM'
  | 'MEDIA_PROCESS'
  | 'BINARY_INTEGRITY'
  | 'TIMEOUT'
  | 'INTERNAL';

export class AppError extends Error {
  readonly status: number;
  readonly code: AppErrorCode;
  /** Detalle interno: se registra en el log, no se expone al cliente. */
  readonly cause?: unknown;

  constructor(status: number, code: AppErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.cause = cause;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(400, 'VALIDATION', message, cause);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'No autorizado: falta el token de la API local de ShortStudio.') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(403, 'FORBIDDEN', message, cause);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(404, 'NOT_FOUND', message, cause);
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSec: number;
  constructor(
    retryAfterSec: number,
    message = 'Demasiadas peticiones: espera un momento y reinténtalo.',
  ) {
    super(429, 'RATE_LIMIT', message);
    this.retryAfterSec = retryAfterSec;
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(413, 'PAYLOAD_TOO_LARGE', message, cause);
  }
}

/** Fallo de un servicio externo (YouTube, descargas, red). */
export class UpstreamError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(502, 'UPSTREAM', message, cause);
  }
}

/** Fallo procesando medios (ffmpeg/ffprobe/yt-dlp). */
export class MediaProcessError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(500, 'MEDIA_PROCESS', message, cause);
  }
}

/** Un binario descargado no coincide con su hash SHA-256 esperado. */
export class BinaryIntegrityError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(500, 'BINARY_INTEGRITY', message, cause);
  }
}

export class TimeoutError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(504, 'TIMEOUT', message, cause);
  }
}

export class InternalError extends AppError {
  constructor(message = 'Error interno del servidor.', cause?: unknown) {
    super(500, 'INTERNAL', message, cause);
  }
}

/** Envuelve un handler async para que cualquier rechazo llegue al manejador global. */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next);
  };
}

/**
 * Manejador global de errores. Se registra al final de la cadena de
 * middlewares: clasifica el error, lo registra con pino y responde con
 * el formato JSON habitual de la API ({ error }). Los errores que no
 * son AppError se tratan como internos y no filtran su mensaje si
 * parece contener rutas o datos sensibles… salvo el mensaje, que la API
 * ya exponía antes de esta refactorización y el cliente muestra tal cual.
 */
export function globalErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  const appError =
    err instanceof AppError
      ? err
      : new InternalError(err instanceof Error ? err.message : 'Error interno del servidor.', err);

  const logPayload = {
    err: {
      name: appError.name,
      code: appError.code,
      message: appError.message,
      cause:
        appError.cause instanceof Error
          ? { name: appError.cause.name, message: appError.cause.message }
          : appError.cause,
    },
    method: req.method,
    path: req.path,
    status: appError.status,
  };
  if (appError.status >= 500) {
    logger.error(logPayload, 'Error en la API');
  } else {
    logger.warn(logPayload, 'Petición rechazada');
  }

  if (res.headersSent) return;
  if (appError instanceof RateLimitError) {
    res.setHeader('Retry-After', String(appError.retryAfterSec));
  }
  res.status(appError.status).json({ error: appError.message, code: appError.code });
}
