import pino from 'pino';

/**
 * Registro estructurado del servidor (pino). Nivel configurable con
 * SHORTSTUDIO_LOG_LEVEL (debug|info|warn|error); por defecto `info`,
 * para no inundar la consola de la app de escritorio.
 *
 * No se configuran «transports» de pino a propósito: el servidor se
 * empaqueta con esbuild para Electron y los transports (worker threads
 * con rutas a archivos) no sobreviven al empaquetado. La salida es JSON
 * a stdout, lista para ser capturada por cualquier agregador.
 */
export const logger = pino({
  level: process.env.SHORTSTUDIO_LOG_LEVEL || 'info',
  base: { app: 'shortstudio-server' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    // El token de la API y las cookies de YouTube nunca van a los logs.
    paths: [
      'req.headers["x-shortstudio-token"]',
      'req.headers.cookie',
      'headers["x-shortstudio-token"]',
      'headers.cookie',
      'youtubeCookie',
      'apiToken',
    ],
    censor: '[oculto]',
  },
});

export type Logger = typeof logger;

/** Logger hijo con contexto (p. ej. el id de un trabajo de importación). */
export function childLogger(bindings: Record<string, unknown>): Logger {
  return logger.child(bindings);
}
