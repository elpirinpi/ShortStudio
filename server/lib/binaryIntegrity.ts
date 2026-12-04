import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BinaryIntegrityError } from './errors.ts';
import { logger } from './logger.ts';

/**
 * Verificación de integridad SHA-256 de los binarios descargados
 * (ffmpeg, ffprobe, yt-dlp, deno) ANTES de ejecutarlos.
 *
 * Modelo de confianza (TOFU reforzado):
 *  1. Si el entorno define un hash esperado
 *     (SHORTSTUDIO_SHA256_FFMPEG, _FFPROBE, _YTDLP o _DENO), ese hash
 *     manda: el binario debe coincidir o no se ejecuta.
 *  2. Si no, se usa el registro local `<binDir>/binarios.sha256.json`:
 *     la primera vez que un binario queda instalado y verificado como
 *     funcional (responde a `-version`), se anota su hash; en arranques
 *     siguientes el binario debe coincidir con el hash anotado. Si no
 *     coincide (fue sustituido o corrompido), se rechaza y el código de
 *     instalación lo borra y lo descarga de nuevo.
 *
 * El hash se calcula en streaming, por fragmentos, para no cargar en
 * memoria binarios de decenas de megas.
 */

export type KnownBinary = 'ffmpeg' | 'ffprobe' | 'yt-dlp' | 'deno';

const ENV_HASH_VARS: Record<KnownBinary, string> = {
  ffmpeg: 'SHORTSTUDIO_SHA256_FFMPEG',
  ffprobe: 'SHORTSTUDIO_SHA256_FFPROBE',
  'yt-dlp': 'SHORTSTUDIO_SHA256_YTDLP',
  deno: 'SHORTSTUDIO_SHA256_DENO',
};

const REGISTRY_FILENAME = 'binarios.sha256.json';

/** Cache en memoria: ruta absoluta → { hash, mtimeMs, size }. */
const hashCache = new Map<string, { hash: string; mtimeMs: number; size: number }>();

/** Calcula el SHA-256 de un archivo en streaming (por fragmentos). */
export async function computeFileSha256(filePath: string): Promise<string> {
  const stat = await fs.promises.stat(filePath);
  const key = path.resolve(filePath);
  const cached = hashCache.get(key);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.hash;
  }
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk as Buffer));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  const digest = hash.digest('hex');
  hashCache.set(key, { hash: digest, mtimeMs: stat.mtimeMs, size: stat.size });
  return digest;
}

function registryPath(binDir: string): string {
  return path.join(binDir, REGISTRY_FILENAME);
}

async function readRegistry(binDir: string): Promise<Record<string, string>> {
  try {
    const raw = await fs.promises.readFile(registryPath(binDir), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // sin registro todavía: se creará al anotar el primer binario
  }
  return {};
}

async function writeRegistry(binDir: string, registry: Record<string, string>): Promise<void> {
  try {
    await fs.promises.mkdir(binDir, { recursive: true });
    await fs.promises.writeFile(
      registryPath(binDir),
      `${JSON.stringify(registry, null, 2)}\n`,
      'utf8',
    );
  } catch (err) {
    logger.warn({ err, binDir }, 'No se pudo guardar el registro de hashes de binarios');
  }
}

function expectedHashFromEnv(name: KnownBinary): string | null {
  const value = process.env[ENV_HASH_VARS[name]];
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(normalized) ? normalized : null;
}

/**
 * Anota el hash del binario recién instalado y verificado como
 * funcional. Si el entorno define un hash esperado y no coincide, el
 * binario se rechaza aquí mismo (no se anota nada).
 */
export async function recordBinaryHash(
  name: KnownBinary,
  filePath: string,
  binDir: string,
): Promise<string> {
  const digest = await computeFileSha256(filePath);
  const expected = expectedHashFromEnv(name);
  if (expected && expected !== digest) {
    throw new BinaryIntegrityError(
      `El hash SHA-256 de ${name} no coincide con el esperado (${ENV_HASH_VARS[name]}). El binario no se ejecutará.`,
    );
  }
  const registry = await readRegistry(binDir);
  registry[name] = digest;
  await writeRegistry(binDir, registry);
  logger.info({ binary: name, sha256: digest }, 'Hash de binario registrado');
  return digest;
}

/**
 * Verifica un binario ANTES de ejecutarlo. Devuelve `true` si puede
 * ejecutarse. Devuelve `false` si hay un hash de referencia y no
 * coincide (el llamante debe borrar el archivo y reinstalarlo). Si aún
 * no hay referencia alguna, se anota el hash actual (TOFU) y se permite.
 */
export async function verifyBinaryIntegrity(
  name: KnownBinary,
  filePath: string,
  binDir: string,
): Promise<boolean> {
  if (!fs.existsSync(filePath)) return false;
  const digest = await computeFileSha256(filePath);

  const expected = expectedHashFromEnv(name);
  if (expected) {
    if (expected !== digest) {
      logger.error(
        { binary: name, expected, actual: digest },
        'Hash de binario no coincide con el esperado del entorno',
      );
      return false;
    }
    return true;
  }

  const registry = await readRegistry(binDir);
  const recorded = registry[name];
  if (!recorded) {
    registry[name] = digest;
    await writeRegistry(binDir, registry);
    logger.info({ binary: name, sha256: digest }, 'Hash de binario anotado (primera vez)');
    return true;
  }
  if (recorded !== digest) {
    logger.error(
      { binary: name, expected: recorded, actual: digest },
      'Hash de binario no coincide con el registrado: posible sustitución o corrupción',
    );
    return false;
  }
  return true;
}

/** Olvida el hash anotado (tras borrar un binario corrupto). */
export async function forgetBinaryHash(name: KnownBinary, binDir: string): Promise<void> {
  const registry = await readRegistry(binDir);
  if (registry[name]) {
    delete registry[name];
    await writeRegistry(binDir, registry);
  }
}
