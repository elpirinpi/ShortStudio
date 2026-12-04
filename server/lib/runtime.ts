import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forgetBinaryHash, recordBinaryHash, verifyBinaryIntegrity } from './binaryIntegrity.ts';
import { runProcess } from './processRunner.ts';

/**
 * Runtime local de binarios y descargas: localiza o instala
 * automáticamente yt-dlp, ffmpeg/ffprobe y deno, verifica que
 * responden y (desde la refactorización) comprueba su hash SHA-256
 * antes de ejecutarlos. También guarda el estado compartido del
 * servidor (carpetas activas de binarios y de medios).
 */
export const PORT = Number(process.env.PORT || 3000);
export const MAX_VIDEO_BYTES = 450 * 1024 * 1024; // 450 MB safety cap
// C1 (auditoría): la API local exige un token; la cabecera y la cookie se
// definen en server/middleware/auth.ts (única fuente de verdad).
export const IS_WINDOWS = process.platform === 'win32';
const YTDLP_RELEASE_URL = IS_WINDOWS
  ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
  : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
// FFmpeg Windows builds, tried in order until one downloads and runs.
// The first is the small "essentials" build; the others are full builds
// from GitHub used as automatic fallbacks.
const FFMPEG_WIN_ZIP_URLS = [
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
  'https://github.com/GyanD/codexffmpeg/releases/download/7.1.1/ffmpeg-7.1.1-essentials_build.zip',
];
const DENO_WIN_ZIP_URL =
  'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip';

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';
export const IOS_UA =
  'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)';
export const ANDROID_UA = 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip';

export type ClientCandidate = 'IOS' | 'ANDROID_VR' | 'ANDROID' | 'TV' | 'WEB';

export interface YouTubeOEmbed {
  title: string;
  author: string;
  thumbnailUrl: string;
}

let activeBinDir: string | null = null;
let activeMediaDir: string | null = process.env.SHORTSTUDIO_MEDIA_DIR || null;
let cachedYtDlpPath: string | null = null;
let cachedFfmpegPath: string | null = null;
let cachedDenoPath: string | null = null;
let cachedFfprobePath: string | null = null;
// A failed Deno download is remembered for the process (Deno is
// optional). FFmpeg is mandatory, so it is NOT memoized: every download
// attempt re-checks it, deletes a corrupt copy and reinstalls it
// automatically when needed.
let denoDownloadFailed = false;

export function setActiveBinDir(dir: string): void {
  activeBinDir = dir;
}

export function setActiveMediaDir(dir: string): void {
  activeMediaDir = dir;
}

export function getActiveMediaDir(): string | null {
  return activeMediaDir;
}

export function getActiveBinDir(): string | null {
  return activeBinDir;
}

export function getRuntimeBinDir(): string {
  if (activeBinDir) return activeBinDir;
  if (process.env.SHORTSTUDIO_BIN_DIR) return process.env.SHORTSTUDIO_BIN_DIR;
  if (IS_WINDOWS) {
    return path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'ShortStudioConnector');
  }
  return os.tmpdir();
}

export async function ensureYtDlp(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedYtDlpPath && fs.existsSync(cachedYtDlpPath)) {
    return cachedYtDlpPath;
  }

  const binDir = getRuntimeBinDir();
  const binName = IS_WINDOWS ? 'yt-dlp.exe' : 'yt-dlp';
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;

  const candidates = [
    path.join(binDir, binName),
    ...(resourcesPath ? [path.join(resourcesPath, 'bin', binName)] : []),
    path.resolve(process.cwd(), 'bin', binName),
    ...(IS_WINDOWS
      ? [path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'ShortStudioConnector', 'yt-dlp.exe')]
      : ['/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp']),
    path.join(os.tmpdir(), binName),
  ];

  for (const candidate of forceRefresh ? [] : candidates) {
    if (fs.existsSync(candidate)) {
      // A tiny yt-dlp file is a truncated leftover of an interrupted
      // download (the real binary is ~17 MB): delete it and reinstall
      // instead of failing on every attempt.
      try {
        if (fs.statSync(candidate).size < 1_000_000) {
          await fs.promises.rm(candidate, { force: true });
          continue;
        }
      } catch {
        // if it cannot be inspected, fall through and try to use it
      }
      if (!IS_WINDOWS) {
        try {
          fs.chmodSync(candidate, 0o755);
        } catch {
          // ignore chmod errors on read-only paths
        }
      }
      if (!(await verifyBinaryIntegrity('yt-dlp', candidate, binDir))) {
        await forgetBinaryHash('yt-dlp', binDir);
        try {
          await fs.promises.rm(candidate, { force: true });
        } catch {
          // si no se puede borrar, al menos no se usa
        }
        continue;
      }
      cachedYtDlpPath = candidate;
      return candidate;
    }
  }

  fs.mkdirSync(binDir, { recursive: true });
  const targetBin = path.join(binDir, binName);
  const resp = await fetch(YTDLP_RELEASE_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(120000),
  });
  if (!resp.ok || !resp.body) {
    throw new Error(`No se pudo descargar yt-dlp (HTTP ${resp.status}).`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  await fs.promises.writeFile(targetBin, buf, { mode: 0o755 });
  if (!IS_WINDOWS) {
    fs.chmodSync(targetBin, 0o755);
  }
  await recordBinaryHash('yt-dlp', targetBin, binDir);
  cachedYtDlpPath = targetBin;
  return targetBin;
}

/**
 * Descarga la última versión de yt-dlp y la deja como la activa.
 * YouTube cambia su reproductor seguido y un yt-dlp viejo termina
 * bloqueado («confirma que no eres un robot»); cuando el importador
 * detecta ese bloqueo, llama esto y reintenta con el motor fresco.
 */
export async function refreshYtDlp(): Promise<string> {
  // El reintento tras un bloqueo también le da otra oportunidad a Deno:
  // si su preparación falló antes en esta sesión, que se vuelva a intentar
  // (con la verificación de arranque y la reinstalación automática).
  denoDownloadFailed = false;
  return ensureYtDlp(true);
}

async function extractZipWindows(zipPath: string, destDir: string): Promise<boolean> {
  try {
    await fs.promises.mkdir(destDir, { recursive: true });
  } catch {
    // ignore: the extractors below will surface a real failure
  }
  // First choice: tar.exe (bsdtar), included in Windows 10 1803+ and
  // Windows 11. It extracts ZIP files far faster and more reliably than
  // Expand-Archive from Windows PowerShell 5.1, which was the main cause
  // of the long hang on Windows 10.
  try {
    await runProcess('tar.exe', ['-xf', zipPath, '-C', destDir], { timeoutMs: 180000 });
    return true;
  } catch {
    // fall through to the PowerShell fallback
  }
  try {
    await runProcess(
      'powershell',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
      ],
      { timeoutMs: 180000 },
    );
    return true;
  } catch {
    return false;
  }
}

const KNOWN_BINARIES = ['ffmpeg', 'ffprobe', 'yt-dlp', 'deno'] as const;

function knownBinaryName(bin: string): (typeof KNOWN_BINARIES)[number] | null {
  const base = path
    .basename(bin)
    .toLowerCase()
    .replace(/\.exe$/, '');
  return (KNOWN_BINARIES as readonly string[]).includes(base)
    ? (base as (typeof KNOWN_BINARIES)[number])
    : null;
}

async function verifyBinaryResponds(bin: string): Promise<boolean> {
  // Antes de ejecutar un binario con ruta (los descargados por la app),
  // se comprueba su hash SHA-256 contra el registro local o el hash
  // esperado del entorno. Los nombres del PATH ('ffmpeg') no se tocan.
  const known = knownBinaryName(bin);
  if (known && bin.includes(path.sep)) {
    const integrityOk = await verifyBinaryIntegrity(known, bin, getRuntimeBinDir());
    if (!integrityOk) return false;
  }
  try {
    // 10s: a freshly installed binary can be slow to start the first
    // time while Windows Defender scans it.
    await runProcess(bin, ['-version'], { timeoutMs: 10000 });
    return true;
  } catch {
    return false;
  }
}

export function resolveFfprobePathSync(ffmpegPath?: string | null): string | null {
  if (cachedFfprobePath && fs.existsSync(cachedFfprobePath)) {
    return cachedFfprobePath;
  }
  const binName = IS_WINDOWS ? 'ffprobe.exe' : 'ffprobe';
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;
  const candidates: string[] = [];
  if (ffmpegPath && ffmpegPath.includes(path.sep)) {
    candidates.push(path.join(path.dirname(ffmpegPath), binName));
  }
  candidates.push(path.join(getRuntimeBinDir(), binName));
  if (resourcesPath) candidates.push(path.join(resourcesPath, 'bin', binName));
  candidates.push(path.resolve(process.cwd(), 'bin', binName));
  if (IS_WINDOWS) {
    candidates.push(
      path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'ShortStudioConnector', binName),
    );
  } else {
    candidates.push('/usr/bin/ffprobe', '/usr/local/bin/ffprobe');
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cachedFfprobePath = candidate;
      return candidate;
    }
  }
  return null;
}

export async function resolveFfprobePath(ffmpegPath?: string | null): Promise<string | null> {
  const sync = resolveFfprobePathSync(ffmpegPath);
  if (sync) return sync;
  try {
    if (IS_WINDOWS) {
      const { stdout } = await runProcess('where.exe', ['ffprobe'], { timeoutMs: 4000 });
      const first = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      if (first && fs.existsSync(first)) {
        cachedFfprobePath = first;
        return first;
      }
    } else if (await verifyBinaryResponds('ffprobe')) {
      return 'ffprobe';
    }
  } catch {
    // ffprobe stays unresolved; callers decide how strict to be
  }
  return null;
}

// FFmpeg is mandatory when yt-dlp downloads separate video+audio tracks:
// without it the tracks are never merged. A path is only accepted when
// the binary actually runs: a corrupt ffmpeg.exe that merely exists on
// disk is rejected so the caller can reinstall it automatically.
export async function verifyFfmpegForMerge(
  ffmpegPath: string,
): Promise<{ ffmpegPath: string; ffprobePath: string | null } | null> {
  if (ffmpegPath && ffmpegPath !== 'ffmpeg') {
    if (!fs.existsSync(ffmpegPath)) return null;
    if (!(await verifyBinaryResponds(ffmpegPath))) return null;
    const ffprobePath = await resolveFfprobePath(ffmpegPath);
    return { ffmpegPath, ffprobePath };
  }
  if (await verifyBinaryResponds('ffmpeg')) {
    const ffprobePath = await resolveFfprobePath(null);
    return { ffmpegPath: 'ffmpeg', ffprobePath };
  }
  return null;
}

export async function fileHasAudioStream(ffprobePath: string, filePath: string): Promise<boolean> {
  try {
    const { stdout } = await runProcess(
      ffprobePath,
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'csv=p=0',
        filePath,
      ],
      { timeoutMs: 30000 },
    );
    return stdout.split(/\r?\n/).some((l) => l.trim() === 'audio');
  } catch {
    return false;
  }
}

function resolveFfmpegPathSync(): string | null {
  if (cachedFfmpegPath && fs.existsSync(cachedFfmpegPath)) {
    return cachedFfmpegPath;
  }
  const binDir = getRuntimeBinDir();
  const binName = IS_WINDOWS ? 'ffmpeg.exe' : 'ffmpeg';
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;

  const candidates = [
    path.join(binDir, binName),
    ...(resourcesPath ? [path.join(resourcesPath, 'bin', binName)] : []),
    path.resolve(process.cwd(), 'bin', binName),
    ...(IS_WINDOWS
      ? [path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'ShortStudioConnector', 'ffmpeg.exe')]
      : ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg']),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      cachedFfmpegPath = candidate;
      return candidate;
    }
  }
  return null;
}

export interface EnsureRuntimeOptions {
  force?: boolean;
  onLabel?: (label: string) => void;
}

// Streams a download to disk with progress reporting, an idle timeout
// (reset by every received chunk, so a stalled connection aborts
// instead of hanging forever) and a generous total cap. Returns false
// on any failure and removes the partial file.
export async function downloadToFile(
  url: string,
  destPath: string,
  opts?: {
    idleTimeoutMs?: number;
    totalTimeoutMs?: number;
    onProgress?: (downloaded: number, total: number | null) => void;
  },
): Promise<boolean> {
  const idleTimeoutMs = opts?.idleTimeoutMs ?? 90_000;
  const totalTimeoutMs = opts?.totalTimeoutMs ?? 600_000;
  const controller = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const totalTimer = setTimeout(() => controller.abort(), totalTimeoutMs);
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(), idleTimeoutMs);
  };
  try {
    armIdle();
    const resp = await fetch(url, { redirect: 'follow', signal: controller.signal });
    if (!resp.ok || !resp.body) return false;
    const totalHeader = Number(resp.headers.get('content-length'));
    const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null;
    const ws = fs.createWriteStream(destPath);
    let writeError: Error | null = null;
    ws.on('error', (e) => {
      writeError = e;
    });
    let downloaded = 0;
    let lastReportedPct = -1;
    for await (const chunk of resp.body as unknown as AsyncIterable<Uint8Array>) {
      armIdle();
      const buf = Buffer.from(chunk);
      downloaded += buf.byteLength;
      if (writeError) throw writeError;
      if (!ws.write(buf)) {
        await new Promise<void>((resolve, reject) => {
          ws.once('drain', resolve);
          ws.once('error', reject);
        });
      }
      if (opts?.onProgress) {
        const pct = total ? Math.floor((downloaded / total) * 100) : null;
        if (pct === null || pct >= lastReportedPct + 2 || downloaded === total) {
          if (pct !== null) lastReportedPct = pct;
          opts.onProgress(downloaded, total);
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.end(() => resolve());
    });
    if (writeError) throw writeError;
    return downloaded > 0;
  } catch {
    try {
      await fs.promises.rm(destPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
    return false;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    clearTimeout(totalTimer);
  }
}

export async function ensureFfmpeg(opts?: EnsureRuntimeOptions): Promise<string> {
  if (!IS_WINDOWS) {
    return 'ffmpeg';
  }
  const binDir = getRuntimeBinDir();
  const targetExe = path.join(binDir, 'ffmpeg.exe');

  if (!opts?.force) {
    // Accept an existing ffmpeg.exe only if it actually runs. A corrupt
    // or partial leftover (for example from an interrupted install by
    // an older version) is deleted and reinstalled automatically
    // instead of being trusted forever.
    for (let attempt = 0; attempt < 6; attempt++) {
      const existing = resolveFfmpegPathSync();
      if (!existing) break;
      if (await verifyBinaryResponds(existing)) {
        cachedFfmpegPath = existing;
        return existing;
      }
      try {
        await fs.promises.rm(existing, { force: true });
      } catch {
        break;
      }
      if (cachedFfmpegPath === existing) cachedFfmpegPath = null;
    }
    try {
      const { stdout } = await runProcess('where.exe', ['ffmpeg'], { timeoutMs: 4000 });
      const first = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean);
      if (first && fs.existsSync(first) && (await verifyBinaryResponds(first))) {
        cachedFfmpegPath = first;
        return first;
      }
    } catch {
      // fall through to the automatic install below
    }
  }

  // Automatic install: try each mirror until one produces an
  // ffmpeg.exe (plus ffprobe.exe) that actually runs. Progress is
  // reported the whole time, so the UI never sits silently on
  // "Verificando FFmpeg..." while tens of MB are downloaded.
  fs.mkdirSync(binDir, { recursive: true });
  const findExe = (dir: string, name: string): string | null => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const found = findExe(full, name);
        if (found) return found;
      } else if (entry.name.toLowerCase() === name) {
        return full;
      }
    }
    return null;
  };

  for (const url of FFMPEG_WIN_ZIP_URLS) {
    const tmpZip = path.join(os.tmpdir(), `ss_ffmpeg_${Date.now()}.zip`);
    const tmpExtract = path.join(os.tmpdir(), `ss_ffmpeg_ex_${Date.now()}`);
    try {
      opts?.onLabel?.('FFmpeg no esta listo: descargandolo automaticamente...');
      const okDownload = await downloadToFile(url, tmpZip, {
        idleTimeoutMs: 90_000,
        totalTimeoutMs: 600_000,
        onProgress: (downloaded, total) => {
          if (total) {
            const pct = Math.min(99, Math.floor((downloaded / total) * 100));
            opts?.onLabel?.(`Descargando FFmpeg automaticamente... ${pct}%`);
          } else {
            opts?.onLabel?.(
              `Descargando FFmpeg automaticamente... ${Math.round(downloaded / (1024 * 1024))} MB`,
            );
          }
        },
      });
      if (!okDownload) continue;
      opts?.onLabel?.('Instalando FFmpeg...');
      const extractedZip = await extractZipWindows(tmpZip, tmpExtract);
      if (!extractedZip) continue;
      const found = findExe(tmpExtract, 'ffmpeg.exe');
      if (!found) continue;
      await fs.promises.copyFile(found, targetExe);
      // The FFmpeg builds ship ffprobe.exe next to ffmpeg.exe: keep it
      // too, it is needed to verify the merged file really has audio.
      const siblingFfprobe = path.join(path.dirname(found), 'ffprobe.exe');
      if (fs.existsSync(siblingFfprobe)) {
        const targetFfprobe = path.join(binDir, 'ffprobe.exe');
        try {
          await fs.promises.copyFile(siblingFfprobe, targetFfprobe);
          cachedFfprobePath = targetFfprobe;
        } catch {
          // ffprobe can still be resolved later from other locations
        }
      }
      if (await verifyBinaryResponds(targetExe)) {
        cachedFfmpegPath = targetExe;
        await recordBinaryHash('ffmpeg', targetExe, binDir).catch(() => {});
        if (cachedFfprobePath) {
          await recordBinaryHash('ffprobe', cachedFfprobePath, binDir).catch(() => {});
        }
        opts?.onLabel?.('FFmpeg instalado y verificado.');
        return targetExe;
      }
      try {
        await fs.promises.rm(targetExe, { force: true });
      } catch {
        // ignore: the next mirror overwrites it anyway
      }
    } catch {
      // try the next mirror
    } finally {
      fs.promises.rm(tmpZip, { force: true }).catch(() => {});
      fs.promises.rm(tmpExtract, { recursive: true, force: true }).catch(() => {});
    }
  }

  return 'ffmpeg';
}

/** Comprueba que un deno.exe realmente arranca (no basta con que exista). */
async function verifyDenoRuns(denoExe: string): Promise<boolean> {
  // Windows Defender puede tardar en "soltar" un .exe recién descargado; se
  // reintenta una vez antes de darlo por roto.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await runProcess(denoExe, ['--version'], { timeoutMs: 30000 });
      return true;
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  return false;
}

export async function ensureDenoOnWindows(): Promise<string | null> {
  if (!IS_WINDOWS) return null;
  if (cachedDenoPath && fs.existsSync(cachedDenoPath)) return cachedDenoPath;

  const binDir = getRuntimeBinDir();
  const candidates = [
    path.join(binDir, 'deno.exe'),
    path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'ShortStudioConnector', 'deno.exe'),
    // Instalaciones de Deno del usuario (instalador oficial o winget), para no
    // re-descargar si ya lo tiene: el runtime Deno es clave para YouTube.
    path.join(process.env.USERPROFILE || os.homedir(), '.deno', 'bin', 'deno.exe'),
    path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'deno', 'bin', 'deno.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      // Un deno mal descomprimido (la descompresión es el paso frágil en
      // Windows 10) existe pero no arranca: verificarlo siempre y, si no
      // responde, borrarlo para reinstalarlo limpio más abajo.
      if (await verifyDenoRuns(c)) {
        cachedDenoPath = c;
        return c;
      }
      try {
        await fs.promises.rm(c, { force: true });
      } catch {
        // si no se puede borrar, al menos no se usa
      }
    }
  }

  if (denoDownloadFailed) {
    // Deno is optional: a failed preparation is remembered for this
    // process instead of being retried on every download attempt.
    // (refreshYtDlp limpia esta marca para darle otra oportunidad.)
    return null;
  }

  // Descargar y descomprimir; si el resultado no arranca, reintentos limpios
  // antes de darlo por perdido. En Windows 10 las dos causas típicas son una
  // descarga lenta (timeout) o Defender escaneando el .exe recién bajado; por
  // eso usamos timeouts amplios y comprobamos el tamaño.
  const targetDeno = path.join(binDir, 'deno.exe');
  for (let attempt = 0; attempt < 3; attempt++) {
    fs.mkdirSync(binDir, { recursive: true });
    const tmpZip = path.join(os.tmpdir(), `ss_deno_${Date.now()}.zip`);
    try {
      const resp = await fetch(DENO_WIN_ZIP_URL, {
        redirect: 'follow',
        signal: AbortSignal.timeout(180000),
      });
      if (!resp.ok || !resp.body) {
        continue;
      }
      await fs.promises.writeFile(tmpZip, Buffer.from(await resp.arrayBuffer()));
      const zipStat = await fs.promises.stat(tmpZip).catch(() => null);
      // El .zip de Deno ronda los 40 MB; si bajó truncado, no perder tiempo.
      if (!zipStat || zipStat.size < 5_000_000) {
        continue;
      }
      const extractedDenoZip = await extractZipWindows(tmpZip, binDir);
      if (!extractedDenoZip || !fs.existsSync(targetDeno)) {
        continue;
      }
      const denoStat = await fs.promises.stat(targetDeno).catch(() => null);
      if (!denoStat || denoStat.size < 1_000_000) {
        continue;
      }
      if (await verifyDenoRuns(targetDeno)) {
        await recordBinaryHash('deno', targetDeno, binDir).catch(() => {});
        cachedDenoPath = targetDeno;
        return targetDeno;
      }
      try {
        await fs.promises.rm(targetDeno, { force: true });
      } catch {
        // ignore: el siguiente intento parte de cero
      }
    } catch {
      // optional: se reintenta y luego se da por perdido
    } finally {
      fs.promises.rm(tmpZip, { force: true }).catch(() => {});
    }
  }
  denoDownloadFailed = true;
  return null;
}
