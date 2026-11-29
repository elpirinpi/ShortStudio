import { type AppSettings, type ClipProject, DEFAULT_APP_SETTINGS, type ScheduledPost } from '../types/editor';

const DB_NAME = 'kellyclip_studio_v1';
const STORE_PROJECTS = 'projects';
const STORE_MEDIA = 'mediaBlobs';
const STORE_POSTS = 'scheduledPosts';
const STORE_SETTINGS = 'settings';
export interface StoredMediaBlob {
  id: string; blob?: Blob; url?: string; name: string; mimeType: string; createdAt: string;
}
interface RawMediaRecord extends StoredMediaBlob { buffer?: ArrayBuffer }
const memoryMediaStore = new Map<string, StoredMediaBlob>();
const memoryProjectsStore = new Map<string, ClipProject>();
const memoryPostsStore = new Map<string, ScheduledPost>();
let memorySettingsCache: AppSettings | null = null;
function isDesktopEnv() { return typeof window !== 'undefined' && Boolean(window.shortStudioDesktop?.isDesktop); }
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of [STORE_PROJECTS, STORE_MEDIA, STORE_POSTS, STORE_SETTINGS]) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function transact<T>(name: string, mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const req = op(tx.objectStore(name));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Error en IndexedDB'));
    });
  } finally { db.close(); }
}
const mediaUrl = (id: string) => `/api/local-media/${encodeURIComponent(id)}`;
export async function saveMediaBlob(id: string, blob: Blob, name: string): Promise<void> {
  const mimeType = blob.type || 'video/mp4';
  const metadata = { id, name, mimeType, createdAt: new Date().toISOString() };
  const record = { ...metadata, blob };
  if (isDesktopEnv()) {
    try {
      const res = await fetch(mediaUrl(id), { method: 'POST', headers: { 'Content-Type': mimeType, 'X-Media-Name': encodeURIComponent(name) }, body: blob });
      if (res.ok) { memoryMediaStore.set(id, record); return; }
    } catch { /* Try IndexedDB. */ }
  }
  try {
    await transact(STORE_MEDIA, 'readwrite', s => s.put(record));
  } catch {
    try {
      if (blob.size > 250 * 1024 * 1024) throw new Error('Archivo demasiado grande');
      const buffer = await blob.arrayBuffer();
      await transact(STORE_MEDIA, 'readwrite', s => s.put({ ...metadata, buffer }));
    } catch { throw new Error('No se pudo guardar el vídeo. Conserva el original y comprueba el espacio disponible.'); }
  }
  memoryMediaStore.set(id, record);
}
export async function getMediaBlob(id: string): Promise<StoredMediaBlob | null> {
  const cached = memoryMediaStore.get(id);
  if (cached) return cached;
  if (isDesktopEnv()) {
    try {
      const url = mediaUrl(id);
      const head = await fetch(url, { method: 'HEAD' });
      if (head.ok) {
        const name = head.headers.get('x-media-name');
        const entry = { id, url, name: name ? decodeURIComponent(name) : `${id}.mp4`, mimeType: head.headers.get('content-type') || 'video/mp4', createdAt: new Date().toISOString() };
        memoryMediaStore.set(id, entry); return entry;
      }
    } catch { /* Try IndexedDB. */ }
  }
  try {
    const row = await transact<RawMediaRecord | undefined>(STORE_MEDIA, 'readonly', s => s.get(id));
    if (!row) return null;
    const blob = row.blob ?? (row.buffer ? new Blob([row.buffer], { type: row.mimeType }) : null);
    if (!blob) return null;
    const entry = { id, blob, mimeType: row.mimeType, name: row.name, createdAt: row.createdAt };
    memoryMediaStore.set(id, entry); return entry;
  } catch { return null; }
}
export async function deleteMediaBlob(id: string): Promise<void> {
  memoryMediaStore.delete(id);
  if (isDesktopEnv()) await fetch(mediaUrl(id), { method: 'DELETE' }).catch(() => {});
  await transact(STORE_MEDIA, 'readwrite', s => s.delete(id)).catch(() => {});
}
export async function saveProject(project: ClipProject): Promise<void> {
  memoryProjectsStore.set(project.id, project);
  await transact(STORE_PROJECTS, 'readwrite', s => s.put(project));
}
export async function getAllProjects(): Promise<ClipProject[]> {
  const rows = await transact<ClipProject[]>(STORE_PROJECTS, 'readonly', s => s.getAll()).catch(() => []);
  for (const row of rows) if (row?.id) memoryProjectsStore.set(row.id, row);
  return [...memoryProjectsStore.values()].sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
export async function getProjectById(id: string): Promise<ClipProject | null> {
  return memoryProjectsStore.get(id) ?? await transact<ClipProject | undefined>(STORE_PROJECTS, 'readonly', s => s.get(id)).catch(() => null) ?? null;
}
export async function deleteProject(id: string): Promise<void> {
  const existing = await getProjectById(id);
  await transact(STORE_PROJECTS, 'readwrite', s => s.delete(id));
  memoryProjectsStore.delete(id);
  const mediaId = existing?.mediaBlobId;
  if (mediaId) {
    // A failed reference lookup must never be interpreted as zero references.
    const rows = await transact<ClipProject[]>(STORE_PROJECTS, 'readonly', s => s.getAll()).catch(() => null);
    if (rows && !rows.some(p => p.mediaBlobId === mediaId) && ![...memoryProjectsStore.values()].some(p => p.mediaBlobId === mediaId)) await deleteMediaBlob(mediaId);
  }
  for (const post of await getAllScheduledPosts()) if (post.projectId === id) await deleteScheduledPost(post.id);
}
export async function saveScheduledPost(post: ScheduledPost): Promise<void> {
  memoryPostsStore.set(post.id, post);
  await transact(STORE_POSTS, 'readwrite', s => s.put(post));
}
export async function getAllScheduledPosts(): Promise<ScheduledPost[]> {
  const rows = await transact<ScheduledPost[]>(STORE_POSTS, 'readonly', s => s.getAll()).catch(() => []);
  for (const row of rows) if (row?.id) memoryPostsStore.set(row.id, row);
  return [...memoryPostsStore.values()].sort((a,b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}
export async function deleteScheduledPost(id: string): Promise<void> {
  await transact(STORE_POSTS, 'readwrite', s => s.delete(id));
  memoryPostsStore.delete(id);
}
export async function getAppSettings(): Promise<AppSettings> {
  const row = await transact<{value: AppSettings} | undefined>(STORE_SETTINGS, 'readonly', s => s.get('app_settings')).catch(() => null);
  memorySettingsCache = { ...DEFAULT_APP_SETTINGS, ...(row?.value ?? memorySettingsCache) };
  return memorySettingsCache;
}
export async function saveAppSettings(value: AppSettings): Promise<void> {
  memorySettingsCache = value;
  await transact(STORE_SETTINGS, 'readwrite', s => s.put({ id: 'app_settings', value }));
}
export async function clearAllStudioData(): Promise<void> {
  if (isDesktopEnv()) {
    const res = await fetch('/api/local-media', { method: 'DELETE' });
    if (!res.ok) throw new Error('No se pudieron eliminar los medios del disco');
  }
  await Promise.all([STORE_PROJECTS, STORE_MEDIA, STORE_POSTS].map(name => transact(name, 'readwrite', s => s.clear())));
  memoryMediaStore.clear(); memoryProjectsStore.clear(); memoryPostsStore.clear();
}
export async function getStorageEstimate(): Promise<{ usedMB: number; quotaMB: number } | null> {
  try {
    const est = await navigator.storage.estimate();
    return { usedMB: Number(((est.usage || 0) / 1048576).toFixed(1)), quotaMB: Number(((est.quota || 0) / 1048576).toFixed(0)) };
  } catch { return null; }
}
