import { useCallback } from 'react';
import type { ClipProject, EditorSettings } from '../types/editor';
import { getMediaBlob, saveProject } from '../utils/db';
import { getOrExtractAudioProfile } from '../utils/audioProfile';
import { computeSpeechSegmentsFromEnergy, getEffectiveOutputDuration } from '../utils/clipTiming';
import { upsertCloudProject } from '../lib/supabase';
import { useExportStore } from '../stores/exportStore';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import { useAuthStore } from '../stores/authStore';

/**
 * Edicion de clips (corte de silencios), extraida de App.tsx.
 */
export function useClipEditing() {
  const compactingClipId = useExportStore((s) => s.compactingClipId);
  const setCompactingClipId = useExportStore((s) => s.setCompactingClipId);

  const projects = useProjectStore((s) => s.projects);
  const setProjects = useProjectStore((s) => s.setProjects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeMediaUrl = useProjectStore((s) => s.activeMediaUrl);

  const notify = useUiStore((s) => s.notify);
  const authSession = useAuthStore((s) => s.authSession);

  const handleToggleClipSilenceCut = useCallback(
    async (projectId: string, clipId: string) => {
      if (compactingClipId) return;
      const targetProj = projects.find((p) => p.id === projectId);
      const targetClip = targetProj?.clips.find((c) => c.id === clipId);
      if (!targetProj || !targetClip) return;

      if (targetClip.editorSettings.silenceCutEnabled) {
        const nextSettings: EditorSettings = {
          ...targetClip.editorSettings,
          silenceCutEnabled: false,
        };
        const updatedProj: ClipProject = {
          ...targetProj,
          updatedAt: new Date().toISOString(),
          clips: targetProj.clips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  duration: Number(
                    Math.max(0.3, getEffectiveOutputDuration(nextSettings)).toFixed(1),
                  ),
                  editorSettings: nextSettings,
                }
              : c,
          ),
        };
        await saveProject(updatedProj).catch(() => {});
        if (authSession?.user?.id) {
          void upsertCloudProject(authSession.user.id, updatedProj);
        }
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
        notify('Pausas restauradas en el clip');
        return;
      }

      setCompactingClipId(clipId);
      try {
        let segments = targetClip.editorSettings.speechSegments;
        if (!segments || segments.length === 0) {
          const record = targetProj.mediaBlobId ? await getMediaBlob(targetProj.mediaBlobId) : null;
          const source: Blob | string | null =
            record?.blob ||
            record?.url ||
            (targetProj.id === activeProjectId ? activeMediaUrl : null);

          const profile = await getOrExtractAudioProfile({
            mediaBlobId: targetProj.mediaBlobId,
            source,
            durationHint: targetProj.duration,
            isDemo: targetProj.isDemo,
          });
          if (!profile) {
            notify('No se pudo analizar el audio de este clip para recortar silencios');
            return;
          }
          segments = computeSpeechSegmentsFromEnergy(
            profile.energy20Hz,
            profile.sampleRateHz,
            profile.durationSec || targetProj.duration,
            targetClip.editorSettings.trimStart,
            targetClip.editorSettings.trimEnd,
            {
              thresholdDb: targetClip.editorSettings.silenceThresholdDb ?? -34,
              minSilenceSec: targetClip.editorSettings.silenceMinSec ?? 0.45,
              paddingSec: targetClip.editorSettings.silencePaddingSec ?? 0.09,
            },
          );
        }

        const nextSettings: EditorSettings = {
          ...targetClip.editorSettings,
          silenceCutEnabled: true,
          speechSegments: segments,
        };
        const nextDur = Number(Math.max(0.3, getEffectiveOutputDuration(nextSettings)).toFixed(1));
        const updatedProj: ClipProject = {
          ...targetProj,
          updatedAt: new Date().toISOString(),
          clips: targetProj.clips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  duration: nextDur,
                  editorSettings: nextSettings,
                }
              : c,
          ),
        };
        await saveProject(updatedProj).catch(() => {});
        if (authSession?.user?.id) {
          void upsertCloudProject(authSession.user.id, updatedProj);
        }
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));

        const rawOut = Math.max(
          0.3,
          (nextSettings.trimEnd - nextSettings.trimStart) / (nextSettings.speed || 1),
        );
        const saved = Math.max(0, rawOut - nextDur);
        notify(
          saved >= 0.2
            ? `Silencios recortados: -${saved.toFixed(1)}s ahorrados`
            : 'Sin pausas largas detectadas en este rango',
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al detectar silencios');
      } finally {
        setCompactingClipId(null);
      }
    },
    [activeMediaUrl, activeProjectId, authSession?.user?.id, compactingClipId, notify, projects],
  );

  return { handleToggleClipSilenceCut };
}
