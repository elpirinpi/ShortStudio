import { useCallback, useRef } from 'react';
import type { YouTubeBlockedInfo } from '../types/editor';
import { extractVideoMetadataAndThumbnail } from '../utils/localAi';
import {
  downloadViaWindowsConnector,
  downloadWindowsConnectorLauncher,
  probeWindowsConnector,
} from '../utils/windowsConnector';
import { saveAppSettings } from '../utils/db';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';

/**
 * Pipeline de importacion de medios, extraido de App.tsx:
 *  - stageVideoBlob / handleSelectFile: prepara el video (metadatos + miniatura).
 *  - importVideoViaBackend: descarga por URL desde el backend local (/api/import-url).
 *  - handleImportUrl / handleCancelImportUrl: flujo de descarga por URL.
 *  - handleDownloadLauncher / handleDownloadBlockedWithConnector: conector de Windows.
 *
 * Lee los stores directamente; solo recibe connectorToken (unico valor que debe
 * compartirse con App para que la sonda y la descarga usen el mismo token).
 */
export function useMediaImport({ connectorToken }: { connectorToken: string }) {
  const appSettings = useProjectStore((s) => s.appSettings);
  const setAppSettings = useProjectStore((s) => s.setAppSettings);
  const setCreateError = useProjectStore((s) => s.setCreateError);
  const setStagedMedia = useProjectStore((s) => s.setStagedMedia);

  const notify = useUiStore((s) => s.notify);
  const setUrlStatusText = useUiStore((s) => s.setUrlStatusText);
  const setUrlProgressPercent = useUiStore((s) => s.setUrlProgressPercent);
  const setYtBlockedInfo = useUiStore((s) => s.setYtBlockedInfo);
  const ytBlockedInfo = useUiStore((s) => s.ytBlockedInfo);
  const setConnectorStatus = useUiStore((s) => s.setConnectorStatus);
  const connectorDownloading = useUiStore((s) => s.connectorDownloading);
  const setConnectorDownloading = useUiStore((s) => s.setConnectorDownloading);
  const setConnectorProgressPercent = useUiStore((s) => s.setConnectorProgressPercent);
  const setConnectorProgressLabel = useUiStore((s) => s.setConnectorProgressLabel);
  const setConnectorModalError = useUiStore((s) => s.setConnectorModalError);
  const setActiveView = useUiStore((s) => s.setActiveView);

  const isDesktopApp = Boolean(window.shortStudioDesktop?.isDesktop);

  const activeImportJobIdRef = useRef<string | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const importCanceledRef = useRef<boolean>(false);

  const stageVideoBlob = useCallback(
    async (blob: Blob, name: string, savedPcPath?: string) => {
      setCreateError('');
      try {
        const meta = await extractVideoMetadataAndThumbnail(blob);
        setStagedMedia({
          file: blob,
          name,
          size: blob.size,
          duration: meta.duration,
          width: meta.width,
          height: meta.height,
          thumbnailDataUrl: meta.thumbnailDataUrl,
          savedPcPath,
        });
        notify(savedPcPath ? `MP4 guardado en PC y listo: ${name}` : `Video listo: ${name}`);
      } catch (err) {
        setCreateError(
          err instanceof Error
            ? err.message
            : 'No se pudo leer el video. Usa formato MP4, MOV o WebM.',
        );
      }
    },
    [notify],
  );

  const handleSelectFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)) {
        setCreateError('Selecciona un archivo de video válido (MP4, MOV o WebM).');
        return;
      }
      stageVideoBlob(file, file.name);
    },
    [stageVideoBlob],
  );

  const importVideoViaBackend = useCallback(
    async (
      url: string,
    ): Promise<{
      ok: boolean;
      canceled?: boolean;
      blocked?: YouTubeBlockedInfo;
      error?: string;
    }> => {
      let maxPercent = 3;
      const pushProgress = (pct: number, label?: string) => {
        maxPercent = Math.max(maxPercent, Math.min(100, Math.round(pct)));
        setUrlProgressPercent(maxPercent);
        if (label) setUrlStatusText(label);
      };

      const controller = new AbortController();
      importAbortRef.current = controller;
      importCanceledRef.current = false;
      activeImportJobIdRef.current = null;

      try {
        const startRes = await fetch('/api/import-url/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, saveToPc: isDesktopApp }),
          signal: controller.signal,
        });

        if (!startRes.ok) {
          const errData = (await startRes.json().catch(() => ({}))) as { error?: string };
          return {
            ok: false,
            error: errData.error || `El servidor respondió con estado ${startRes.status}.`,
          };
        }

        const { jobId } = (await startRes.json().catch(() => ({}))) as { jobId?: string };
        if (!jobId) {
          return { ok: false, error: 'El servidor no devolvió un identificador de descarga.' };
        }
        activeImportJobIdRef.current = jobId;

        // Poll live download progress from yt-dlp / FFmpeg / direct stream
        let transientErrors = 0;
        while (true) {
          if (importCanceledRef.current || controller.signal.aborted) {
            return { ok: false, canceled: true };
          }
          await new Promise((r) => setTimeout(r, 350));
          if (importCanceledRef.current || controller.signal.aborted) {
            return { ok: false, canceled: true };
          }

          const stRes = await fetch(`/api/import-url/${encodeURIComponent(jobId)}/status`, {
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!stRes.ok) {
            transientErrors += 1;
            if (stRes.status === 404 || transientErrors >= 4) {
              const errData = (await stRes.json().catch(() => ({}))) as { error?: string };
              return {
                ok: false,
                error: errData.error || `Error consultando progreso (${stRes.status}).`,
              };
            }
            continue;
          }
          transientErrors = 0;

          const st = (await stRes.json()) as {
            status: 'running' | 'ready' | 'blocked' | 'canceled' | 'error';
            percent?: number;
            label?: string;
            blocked?: Partial<YouTubeBlockedInfo> & { videoId?: string };
            error?: string;
          };

          if (typeof st.percent === 'number') {
            pushProgress(st.percent, st.label);
          } else if (st.label) {
            setUrlStatusText(st.label);
          }

          if (st.status === 'canceled') {
            return { ok: false, canceled: true };
          }

          const blockedVideoId = st.blocked?.videoId;
          if (st.status === 'blocked' && blockedVideoId && st.blocked) {
            const b = st.blocked;
            return {
              ok: false,
              blocked: {
                url,
                videoId: blockedVideoId,
                title: b.title || `YouTube_${blockedVideoId}`,
                author: b.author || 'YouTube',
                thumbnailUrl:
                  b.thumbnailUrl || `https://i.ytimg.com/vi/${blockedVideoId}/hqdefault.jpg`,
                embedUrl:
                  b.embedUrl ||
                  `https://www.youtube.com/embed/${blockedVideoId}?rel=0&playsinline=1`,
                watchUrl: b.watchUrl || `https://www.youtube.com/watch?v=${blockedVideoId}`,
                reason: b.reason || 'YouTube solicitó verificación anti-bot.',
              },
            };
          }

          if (st.status === 'error') {
            return {
              ok: false,
              error: st.error || 'No se pudo importar el video desde esa URL.',
            };
          }

          if (st.status === 'ready') {
            break;
          }
        }

        // Download completed file into browser memory / editor
        pushProgress(Math.max(maxPercent, 96), 'Transfiriendo MP4 al editor...');
        const res = await fetch(`/api/import-url/${encodeURIComponent(jobId)}/file`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          return {
            ok: false,
            error: errData.error || `No se pudo transferir el video (${res.status}).`,
          };
        }

        const totalBytes = Number(res.headers.get('content-length') || 0);
        let blob: Blob;
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let loaded = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (importCanceledRef.current || controller.signal.aborted) {
              return { ok: false, canceled: true };
            }
            if (value) {
              chunks.push(value);
              loaded += value.byteLength;
              if (totalBytes > 0) {
                const transferPct = 96 + Math.round((loaded / totalBytes) * 3);
                pushProgress(
                  Math.min(99, transferPct),
                  `Cargando MP4 en el editor... (${(loaded / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB)`,
                );
              }
            }
          }
          blob = new Blob(chunks as BlobPart[], {
            type: res.headers.get('content-type') || 'video/mp4',
          });
        } else {
          blob = await res.blob();
        }

        if (blob.size === 0) {
          return { ok: false, error: 'El video descargado está vacío.' };
        }

        pushProgress(100, 'Video listo en el editor');
        const headerTitle = res.headers.get('x-video-title');
        const decodedTitle = headerTitle ? decodeURIComponent(headerTitle) : '';
        const headerSavedPc = res.headers.get('x-saved-pc-path');
        const savedPcPath = headerSavedPc ? decodeURIComponent(headerSavedPc) : undefined;
        const rawName = decodedTitle
          ? /\.(mp4|webm|mov|m4v)$/i.test(decodedTitle)
            ? decodedTitle
            : `${decodedTitle}.mp4`
          : url.split('/').pop()?.split('?')[0] || `video_${Date.now()}.mp4`;

        await stageVideoBlob(blob, rawName, savedPcPath);
        return { ok: true };
      } catch (err) {
        if (
          importCanceledRef.current ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return { ok: false, canceled: true };
        }
        throw err;
      } finally {
        activeImportJobIdRef.current = null;
        if (importAbortRef.current === controller) {
          importAbortRef.current = null;
        }
      }
    },
    [isDesktopApp, stageVideoBlob],
  );

  const handleCancelImportUrl = useCallback(() => {
    importCanceledRef.current = true;
    const jobId = activeImportJobIdRef.current;
    if (importAbortRef.current) {
      importAbortRef.current.abort();
      importAbortRef.current = null;
    }
    if (jobId) {
      fetch(`/api/import-url/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }).catch(
        () => {},
      );
      activeImportJobIdRef.current = null;
    }
    setUrlStatusText('');
    setUrlProgressPercent(0);
    setCreateError('');
    notify('Descarga cancelada');
  }, [notify]);

  const handleDownloadLauncher = useCallback(() => {
    let token = appSettings.localConnectorToken;
    if (!token) {
      const next = { ...appSettings, localConnectorToken: connectorToken };
      setAppSettings(next);
      saveAppSettings(next).catch(() => {});
      token = connectorToken;
    }
    downloadWindowsConnectorLauncher(token);
    notify('Lanzador descargado: ábrelo con doble clic en Windows');
  }, [appSettings, connectorToken, notify]);

  const handleImportUrl = useCallback(
    async (url: string): Promise<boolean> => {
      setCreateError('');
      setConnectorModalError('');
      importCanceledRef.current = false;
      setUrlProgressPercent(2);
      setUrlStatusText(
        isDesktopApp
          ? 'Iniciando descarga MP4 1080p en tu PC...'
          : 'Comprobando Conector Local Windows...',
      );

      try {
        if (!isDesktopApp) {
          // 1. In Web mode, prefer local Windows PC connector when running (residential IP, saves MP4 directly)
          const liveStatus = await probeWindowsConnector(connectorToken);
          setConnectorStatus(liveStatus);

          if (liveStatus.connected) {
            setUrlProgressPercent(4);
            setUrlStatusText('Iniciando descarga MP4 1080p en tu PC...');
            const pcRes = await downloadViaWindowsConnector(url, connectorToken, (prog) => {
              setUrlProgressPercent(prog.percent);
              setUrlStatusText(prog.label);
            });
            if (pcRes.ok) {
              await stageVideoBlob(pcRes.blob, pcRes.fileName, pcRes.savedPath);
              return true;
            }
            if (!pcRes.unreachable) {
              setCreateError(pcRes.error);
              return false;
            }
          }
        }

        // 2. Embedded PC backend (in Desktop .exe) or server extractor (in Web)
        setUrlProgressPercent(3);
        setUrlStatusText(
          isDesktopApp
            ? 'Iniciando descarga MP4 1080p con motor integrado...'
            : 'Iniciando descarga desde el servidor...',
        );
        const result = await importVideoViaBackend(url);
        if (result.ok) {
          return true;
        }
        if (result.canceled) {
          return false;
        }
        if (result.blocked) {
          setYtBlockedInfo(result.blocked);
          return false;
        }
        setCreateError(result.error || 'No se pudo importar el video desde esa URL.');
        return false;
      } catch (err) {
        if (
          importCanceledRef.current ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return false;
        }
        setCreateError(
          err instanceof Error
            ? `No se pudo importar desde esa URL (${err.message}).`
            : 'No se pudo importar el video desde la URL.',
        );
        return false;
      } finally {
        setUrlStatusText('');
        setUrlProgressPercent(0);
      }
    },
    [connectorToken, importVideoViaBackend, isDesktopApp, stageVideoBlob],
  );

  const handleDownloadBlockedWithConnector = useCallback(async () => {
    if (!ytBlockedInfo || connectorDownloading) return;
    setConnectorModalError('');
    setConnectorDownloading(true);
    setConnectorProgressPercent(2);
    setConnectorProgressLabel('Iniciando descarga en tu PC...');
    try {
      const pcRes = await downloadViaWindowsConnector(ytBlockedInfo.url, connectorToken, (prog) => {
        setConnectorProgressPercent(prog.percent);
        setConnectorProgressLabel(prog.label);
      });
      if (pcRes.ok) {
        await stageVideoBlob(pcRes.blob, pcRes.fileName, pcRes.savedPath);
        setYtBlockedInfo(null);
        setActiveView('create');
        return;
      }
      setConnectorModalError(pcRes.error);
    } finally {
      setConnectorDownloading(false);
      setConnectorProgressPercent(0);
      setConnectorProgressLabel('');
    }
  }, [connectorDownloading, connectorToken, stageVideoBlob, ytBlockedInfo]);

  return {
    stageVideoBlob,
    handleSelectFile,
    importVideoViaBackend,
    handleCancelImportUrl,
    handleDownloadLauncher,
    handleImportUrl,
    handleDownloadBlockedWithConnector,
  };
}
