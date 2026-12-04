import { useCallback, useRef } from 'react';
import { exportClipsBatch } from '../utils/offlineExporter';
import { getMediaBlob } from '../utils/db';
import { useExportStore } from '../stores/exportStore';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';

/**
 * Exportacion por lotes, extraida de App.tsx. Lee los stores directamente.
 */
export function useBatchExport() {
  const batchExportProjectId = useExportStore((s) => s.batchExportProjectId);
  const batchExporting = useExportStore((s) => s.batchExporting);
  const setBatchExporting = useExportStore((s) => s.setBatchExporting);
  const setBatchProgress = useExportStore((s) => s.setBatchProgress);
  const setBatchSummary = useExportStore((s) => s.setBatchSummary);
  const setBatchExportProjectId = useExportStore((s) => s.setBatchExportProjectId);

  const projects = useProjectStore((s) => s.projects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeMediaUrl = useProjectStore((s) => s.activeMediaUrl);

  const notify = useUiStore((s) => s.notify);
  const isDesktopApp = Boolean(window.shortStudioDesktop?.isDesktop);
  const batchSignalRef = useRef<{ canceled: boolean }>({ canceled: false });

  const handleOpenBatchExport = useCallback((projectId: string) => {
    setBatchSummary(null);
    setBatchProgress(null);
    setBatchExportProjectId(projectId);
  }, []);

  const handleCancelBatchExport = useCallback(() => {
    batchSignalRef.current.canceled = true;
  }, []);

  const handleStartBatchExport = useCallback(
    async (clipIds: string[], engine: 'ffmpeg-fast' | 'mp4-h264') => {
      const targetProj = projects.find((p) => p.id === batchExportProjectId);
      if (!targetProj || batchExporting) return;

      const selectedClips = targetProj.clips.filter((c) => clipIds.includes(c.id));
      if (selectedClips.length === 0) return;

      batchSignalRef.current = { canceled: false };
      setBatchExporting(true);
      setBatchSummary(null);
      setBatchProgress({
        completed: 0,
        total: selectedClips.length,
        currentIndex: 0,
        currentClipTitle: selectedClips[0].title,
        currentClipPct: 0,
        overallPct: 1,
        statusText: 'Preparando exportación por lotes...',
        savedPaths: [],
        failedClips: [],
      });

      try {
        const record = targetProj.mediaBlobId ? await getMediaBlob(targetProj.mediaBlobId) : null;
        const source: Blob | string | null =
          record?.blob ||
          record?.url ||
          (targetProj.id === activeProjectId ? activeMediaUrl : null);

        const summary = await exportClipsBatch({
          projectTitle: targetProj.title,
          clips: selectedClips,
          source,
          mediaBlobId: targetProj.mediaBlobId,
          isDemo: targetProj.isDemo,
          engine,
          saveToPcFolder: isDesktopApp && engine === 'ffmpeg-fast',
          signal: batchSignalRef.current,
          onProgress: (p) => setBatchProgress(p),
        });

        setBatchSummary(summary);
        if (summary.canceled) {
          notify(`Lote cancelado (${summary.completedCount} exportados)`);
        } else if (summary.failedClips.length > 0) {
          notify(
            `Lote completado con avisos: ${summary.completedCount} OK, ${summary.failedClips.length} con error`,
          );
        } else {
          notify(`Lote completado: ${summary.completedCount} clips MP4 exportados`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error durante la exportación por lotes');
      } finally {
        setBatchExporting(false);
      }
    },
    [
      activeMediaUrl,
      activeProjectId,
      batchExportProjectId,
      batchExporting,
      isDesktopApp,
      notify,
      projects,
    ],
  );

  return { handleOpenBatchExport, handleCancelBatchExport, handleStartBatchExport };
}
