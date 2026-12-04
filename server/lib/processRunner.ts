import {
  spawn,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions,
} from 'node:child_process';
import { MediaProcessError, TimeoutError } from './errors.ts';
import { logger } from './logger.ts';

/**
 * Wrapper estricto sobre child_process. TODA ejecución de binarios del
 * servidor (ffmpeg, ffprobe, yt-dlp, deno, tar, powershell…) pasa por
 * aquí. Garantías:
 *
 *  - `shell` está prohibido: si el llamante intenta activarlo, se lanza
 *    un error. Los argumentos viajan siempre como array, nunca como
 *    cadena interpolada, así que ningún dato de usuario puede inyectar
 *    comandos.
 *  - Timeout obligatorio (por defecto 120 s) con escalado
 *    SIGTERM → SIGKILL.
 *  - Límite de salida capturada (por defecto 32 MB entre stdout+stderr):
 *    si el proceso lo supera, se mata para que un binario desbocado no
 *    agote la memoria del servidor.
 *  - Límite de procesos concurrentes lanzados por esta vía (cola FIFO),
 *    para que una ráfaga de peticiones no sature la máquina.
 */

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const KILL_ESCALATION_MS = 3_000;
const MAX_CONCURRENT_PROCESSES = Math.max(1, Number(process.env.SHORTSTUDIO_MAX_PROCESSES || 6));

export interface RunProcessOptions {
  /** Tiempo máximo antes de matar el proceso. Por defecto 120 s. */
  timeoutMs?: number;
  /** Tope de bytes capturados entre stdout y stderr. Por defecto 32 MB. */
  maxOutputBytes?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Datos a escribir en stdin (se cierra tras escribirlos). */
  input?: string | Buffer;
  /** Señal externa de cancelación (p. ej. el usuario canceló el trabajo). */
  signal?: AbortSignal;
}

export interface RunProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export class ProcessRunError extends MediaProcessError {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly outputExceeded: boolean;

  constructor(
    message: string,
    details: {
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut?: boolean;
      outputExceeded?: boolean;
      cause?: unknown;
    },
  ) {
    super(message, details.cause);
    this.exitCode = details.exitCode;
    this.stdout = details.stdout;
    this.stderr = details.stderr;
    this.timedOut = Boolean(details.timedOut);
    this.outputExceeded = Boolean(details.outputExceeded);
  }
}

// --- Cola de concurrencia -------------------------------------------------
let runningCount = 0;
const waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (runningCount < MAX_CONCURRENT_PROCESSES) {
    runningCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      runningCount += 1;
      resolve();
    });
  });
}

function releaseSlot(): void {
  runningCount -= 1;
  const next = waitQueue.shift();
  if (next) next();
}

// --- Validación estricta --------------------------------------------------
function assertSafeInvocation(
  file: string,
  args: readonly string[],
  options?: { shell?: unknown },
): void {
  if (typeof file !== 'string' || file.trim() === '') {
    throw new MediaProcessError('Se intentó ejecutar un binario sin ruta válida.');
  }
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw new MediaProcessError(
      'Los argumentos de un proceso deben ser un array de cadenas (nunca una cadena con el comando completo).',
    );
  }
  if (options && options.shell !== undefined && options.shell !== false) {
    throw new MediaProcessError(
      'Está prohibido ejecutar procesos con shell: usa siempre binario + array de argumentos.',
    );
  }
}

function killWithEscalation(child: ChildProcess): void {
  try {
    child.kill('SIGTERM');
  } catch {
    // el proceso ya terminó
  }
  const escalation = setTimeout(() => {
    try {
      child.kill('SIGKILL');
    } catch {
      // el proceso ya terminó
    }
  }, KILL_ESCALATION_MS);
  escalation.unref?.();
  child.once('close', () => clearTimeout(escalation));
}

/**
 * Lanza un proceso y espera a que termine, capturando su salida con
 * límites. Rechaza con ProcessRunError si el código de salida no es 0
 * (igual que hacía execFile), TimeoutError si supera el timeout.
 */
export async function runProcess(
  file: string,
  args: readonly string[],
  options: RunProcessOptions = {},
): Promise<RunProcessResult> {
  assertSafeInvocation(file, args);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  await acquireSlot();
  try {
    return await new Promise<RunProcessResult>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(
          new ProcessRunError('Proceso cancelado antes de empezar.', {
            exitCode: null,
            stdout: '',
            stderr: '',
          }),
        );
        return;
      }

      const child = spawn(file, [...args], {
        shell: false,
        windowsHide: true,
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let capturedBytes = 0;
      let timedOut = false;
      let outputExceeded = false;
      let settled = false;

      const timer = setTimeout(() => {
        timedOut = true;
        killWithEscalation(child);
      }, timeoutMs);
      timer.unref?.();

      const onAbort = () => killWithEscalation(child);
      options.signal?.addEventListener('abort', onAbort, { once: true });

      const capture = (chunks: Buffer[]) => (chunk: Buffer) => {
        capturedBytes += chunk.length;
        if (capturedBytes > maxOutputBytes) {
          if (!outputExceeded) {
            outputExceeded = true;
            killWithEscalation(child);
          }
          return;
        }
        chunks.push(chunk);
      };
      child.stdout?.on('data', capture(stdoutChunks));
      child.stderr?.on('data', capture(stderrChunks));

      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        reject(
          new ProcessRunError(`No se pudo ejecutar ${file}: ${err.message}`, {
            exitCode: null,
            stdout: Buffer.concat(stdoutChunks).toString('utf8'),
            stderr: Buffer.concat(stderrChunks).toString('utf8'),
            cause: err,
          }),
        );
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8');
        if (timedOut) {
          reject(
            new TimeoutError(
              `${file} superó el tiempo máximo de ${Math.round(timeoutMs / 1000)} s y fue detenido.`,
              new ProcessRunError('timeout', { exitCode: code, stdout, stderr, timedOut: true }),
            ),
          );
          return;
        }
        if (outputExceeded) {
          reject(
            new ProcessRunError(
              `${file} produjo más salida del límite permitido (${maxOutputBytes} bytes) y fue detenido.`,
              { exitCode: code, stdout, stderr, outputExceeded: true },
            ),
          );
          return;
        }
        if (options.signal?.aborted) {
          reject(
            new ProcessRunError('Proceso cancelado por el usuario.', {
              exitCode: code,
              stdout,
              stderr,
            }),
          );
          return;
        }
        if (code !== 0) {
          reject(
            new ProcessRunError(
              `${file} terminó con código ${code}${stderr ? `: ${stderr.slice(-500)}` : ''}`,
              { exitCode: code, stdout, stderr },
            ),
          );
          return;
        }
        resolve({ stdout, stderr, exitCode: code ?? 0 });
      });

      if (options.input !== undefined) {
        child.stdin?.end(options.input);
      } else {
        child.stdin?.end();
      }
    });
  } finally {
    releaseSlot();
  }
}

/**
 * Variante para procesos de larga duración cuya salida se consume en
 * streaming (descargas de yt-dlp con progreso, análisis de audio). El
 * llamante gestiona los eventos del proceso; el wrapper garantiza
 * shell desactivado y aplica el watchdog de tiempo máximo.
 */
export function spawnProcess(
  file: string,
  args: readonly string[],
  options: {
    timeoutMs?: number;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    stdio?: SpawnOptions['stdio'];
  } = {},
): ChildProcessWithoutNullStreams {
  assertSafeInvocation(file, args);
  // Los llamantes de este wrapper siempre consumen stdout/stderr en
  // streaming; el tipo devuelto refleja ese contrato.
  const child = spawn(file, [...args], {
    shell: false,
    windowsHide: true,
    cwd: options.cwd,
    env: options.env,
    stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => {
    logger.warn({ file, timeoutMs }, 'Proceso en streaming detenido por tiempo máximo');
    killWithEscalation(child);
  }, timeoutMs);
  timer.unref?.();
  child.once('close', () => clearTimeout(timer));
  return child;
}
