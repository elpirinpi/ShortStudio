import {
  type AppSettings,
  type ClipProject,
  DEFAULT_APP_SETTINGS,
  type ScheduledPost,
} from '../types/editor';
import { supabase } from '../lib/supabase';

export interface StoredMediaBlob {
  id: string;
  blob?: Blob;
  url?: string;
  name: string;
  mimeType: string;
  createdAt: string;
}
type Store = 'projects' | 'mediaBlobs' | 'scheduledPosts' | 'settings';
const stores: Store[] = ['projects', 'mediaBlobs', 'scheduledPosts', 'settings'];

export function libraryName(userId: string): string {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(userId))
    throw new Error('Cuenta no válida');
  return `shortstudio_user_${userId.toLowerCase()}`;
}
let library: Promise<IDBDatabase> | undefined;
// The entry gate reloads the document on identity changes. Never select a
// different library for an operation already in flight in this document.
function database(): Promise<IDBDatabase> {
  if (!library)
    library = (async () => {
      const session = await supabase?.auth.getSession();
      const uid = session?.data.session?.user.id;
      if (!uid) throw new Error('Inicia sesión para abrir la biblioteca');
      const name = libraryName(uid);
      return await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
          for (const store of stores) req.result.createObjectStore(store, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    })().catch((error) => {
      library = undefined;
      throw error;
    });
  return library;
}
async function run<T>(
  name: Store,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const req = fn(tx.objectStore(name));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Fallo de almacenamiento local'));
  });
}
export async function saveMediaBlob(id: string, blob: Blob, name: string): Promise<void> {
  const meta = {
    id,
    name,
    mimeType: blob.type || 'video/mp4',
    createdAt: new Date().toISOString(),
  };
  try {
    await run('mediaBlobs', 'readwrite', (s) => s.put({ ...meta, blob }));
  } catch {
    try {
      if (blob.size > 250 * 1024 * 1024) throw new Error();
      const buffer = await blob.arrayBuffer();
      await run('mediaBlobs', 'readwrite', (s) => s.put({ ...meta, buffer }));
    } catch {
      throw new Error(
        'No se pudo guardar el vídeo en la biblioteca de esta cuenta. Conserva el original y comprueba el espacio libre.',
      );
    }
  }
}
export async function getMediaBlob(id: string): Promise<StoredMediaBlob | null> {
  const row = await run<(StoredMediaBlob & { buffer?: ArrayBuffer }) | undefined>(
    'mediaBlobs',
    'readonly',
    (s) => s.get(id),
  );
  if (!row) return null;
  return {
    id,
    name: row.name,
    mimeType: row.mimeType,
    createdAt: row.createdAt,
    blob: row.blob ?? (row.buffer ? new Blob([row.buffer], { type: row.mimeType }) : undefined),
  };
}
export async function deleteMediaBlob(id: string): Promise<void> {
  await run('mediaBlobs', 'readwrite', (s) => s.delete(id));
}
export async function saveProject(p: ClipProject): Promise<void> {
  await run('projects', 'readwrite', (s) => s.put(p));
}
export async function getAllProjects(): Promise<ClipProject[]> {
  const rows = await run<ClipProject[]>('projects', 'readonly', (s) => s.getAll());
  return rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
export async function getProjectById(id: string): Promise<ClipProject | null> {
  return (await run<ClipProject | undefined>('projects', 'readonly', (s) => s.get(id))) ?? null;
}
export async function deleteProject(id: string): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'mediaBlobs', 'scheduledPosts'], 'readwrite');
    const projects = tx.objectStore('projects');
    const all = projects.getAll();
    all.onsuccess = () => {
      const rows = all.result as ClipProject[];
      const media = rows.find((p) => p.id === id)?.mediaBlobId;
      projects.delete(id);
      if (media && !rows.some((p) => p.id !== id && p.mediaBlobId === media))
        tx.objectStore('mediaBlobs').delete(media);
    };
    const posts = tx.objectStore('scheduledPosts').openCursor();
    posts.onsuccess = () => {
      const c = posts.result;
      if (c) {
        if (c.value.projectId === id) c.delete();
        c.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function saveScheduledPost(p: ScheduledPost): Promise<void> {
  await run('scheduledPosts', 'readwrite', (s) => s.put(p));
}
export async function getAllScheduledPosts(): Promise<ScheduledPost[]> {
  const rows = await run<ScheduledPost[]>('scheduledPosts', 'readonly', (s) => s.getAll());
  return rows.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}
export async function deleteScheduledPost(id: string): Promise<void> {
  await run('scheduledPosts', 'readwrite', (s) => s.delete(id));
}
export async function getAppSettings(): Promise<AppSettings> {
  const row = await run<{ value: AppSettings } | undefined>('settings', 'readonly', (s) =>
    s.get('app_settings'),
  );
  return { ...DEFAULT_APP_SETTINGS, ...row?.value };
}
export async function saveAppSettings(value: AppSettings): Promise<void> {
  await run('settings', 'readwrite', (s) => s.put({ id: 'app_settings', value }));
}
export async function clearAllStudioData(): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['projects', 'scheduledPosts', 'mediaBlobs'], 'readwrite');
    for (const name of ['projects', 'scheduledPosts', 'mediaBlobs']) tx.objectStore(name).clear();
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function getStorageEstimate(): Promise<{ usedMB: number; quotaMB: number } | null> {
  try {
    const est = await navigator.storage.estimate();
    return {
      usedMB: Number(((est.usage ?? 0) / 1048576).toFixed(1)),
      quotaMB: Number(((est.quota ?? 0) / 1048576).toFixed(0)),
    };
  } catch {
    return null;
  }
}
