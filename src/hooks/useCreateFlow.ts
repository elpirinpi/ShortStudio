import { useCallback } from 'react';
import type { ClipProject } from '../types/editor';
import { analyzeVideoLocally, createManualClip, createManualProjectShell } from '../utils/localAi';
import { getMediaBlob, saveMediaBlob, saveProject } from '../utils/db';
import { upsertCloudProject } from '../lib/supabase';
import { groqConfigFromSettings, groqSettingsIssue } from '../utils/groqConfig';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import { useAuthStore } from '../stores/authStore';

/**
 * Flujo de creacion con IA, extraido de App.tsx:
 *  - handleAnalyze: analiza el video localmente y genera clips.
 *  - handleStartManualClips: prepara un proyecto para edicion manual.
 *  - handleOpenManualClipModal / handleCreateManualClip: creacion manual de clips.
 *
 * Lee los stores directamente; no necesita props.
 */
export function useCreateFlow() {
  const stagedMedia = useProjectStore((s) => s.stagedMedia);
  const setStagedMedia = useProjectStore((s) => s.setStagedMedia);
  const analyzing = useProjectStore((s) => s.analyzing);
  const setAnalyzing = useProjectStore((s) => s.setAnalyzing);
  const setAnalysisProgress = useProjectStore((s) => s.setAnalysisProgress);
  const setAnalysisStep = useProjectStore((s) => s.setAnalysisStep);
  const setCreateError = useProjectStore((s) => s.setCreateError);
  const projectConfig = useProjectStore((s) => s.projectConfig);
  const appSettings = useProjectStore((s) => s.appSettings);
  const projects = useProjectStore((s) => s.projects);
  const setProjects = useProjectStore((s) => s.setProjects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const setActiveProjectId = useProjectStore((s) => s.setActiveProjectId);
  const setActiveClipId = useProjectStore((s) => s.setActiveClipId);
  const activeMediaUrl = useProjectStore((s) => s.activeMediaUrl);

  const manualCreating = useUiStore((s) => s.manualCreating);
  const setManualCreating = useUiStore((s) => s.setManualCreating);
  const setManualProgressPct = useUiStore((s) => s.setManualProgressPct);
  const setManualProgressLabel = useUiStore((s) => s.setManualProgressLabel);
  const setManualModalError = useUiStore((s) => s.setManualModalError);
  const setManualClipProjectId = useUiStore((s) => s.setManualClipProjectId);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const notify = useUiStore((s) => s.notify);

  const authSession = useAuthStore((s) => s.authSession);

  const handleAnalyze = useCallback(async () => {
    if (!stagedMedia || analyzing) return;
    setCreateError('');
    setAnalyzing(true);
    setAnalysisProgress(4);
    setAnalysisStep('Guardando video en almacenamiento local...');

    try {
      const mediaBlobId = `media_${Date.now()}`;
      await saveMediaBlob(mediaBlobId, stagedMedia.file, stagedMedia.name);

      const cleanTitle = stagedMedia.name.replace(/\.[^/.]+$/, '') || 'Nuevo Proyecto';
      const project = await analyzeVideoLocally({
        blob: stagedMedia.file,
        title: cleanTitle,
        mediaBlobId,
        config: projectConfig,
        aiEngine: appSettings.aiEngine,
        whisperModel: appSettings.whisperModel,
        groq: groqConfigFromSettings(appSettings),
        groqIssue: groqSettingsIssue(appSettings),
        onProgress: (pct, stepText) => {
          setAnalysisProgress(pct);
          setAnalysisStep(stepText);
        },
      });

      await saveProject(project);
      if (authSession?.user?.id) {
        void upsertCloudProject(authSession.user.id, project);
      }
      setProjects((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      setActiveClipId(project.clips[0]?.id ?? null);
      setStagedMedia(null);
      setActiveView('results');
      notify(`${project.clips.length} clips generados sin costo`);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Ocurrió un error al analizar el video localmente.',
      );
    } finally {
      setAnalyzing(false);
    }
  }, [
    analyzing,
    appSettings.aiEngine,
    appSettings.whisperModel,
    appSettings.groqEnabled,
    appSettings.groqApiKey,
    appSettings.groqSttModel,
    authSession?.user?.id,
    notify,
    projectConfig,
    stagedMedia,
  ]);

  const handleStartManualClips = useCallback(async () => {
    if (!stagedMedia || analyzing) return;
    setCreateError('');
    setAnalyzing(true);
    setAnalysisProgress(25);
    setAnalysisStep('Guardando video para edición manual...');

    try {
      const mediaBlobId = `media_${Date.now()}`;
      await saveMediaBlob(mediaBlobId, stagedMedia.file, stagedMedia.name);
      setAnalysisProgress(70);
      setAnalysisStep('Preparando proyecto manual...');

      const cleanTitle = stagedMedia.name.replace(/\.[^/.]+$/, '') || 'Proyecto Manual';
      const project = await createManualProjectShell({
        blob: stagedMedia.file,
        title: cleanTitle,
        mediaBlobId,
        config: projectConfig,
      });

      await saveProject(project);
      if (authSession?.user?.id) {
        void upsertCloudProject(authSession.user.id, project);
      }
      setProjects((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      setActiveClipId(null);
      setStagedMedia(null);
      setActiveView('results');
      setManualModalError('');
      setManualClipProjectId(project.id);
      notify('Selecciona los puntos de corte para tu primer clip manual');
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'No se pudo preparar el video para edición manual.',
      );
    } finally {
      setAnalyzing(false);
      setAnalysisProgress(0);
      setAnalysisStep('');
    }
  }, [analyzing, authSession?.user?.id, notify, projectConfig, stagedMedia]);

  const handleOpenManualClipModal = useCallback((projectId: string) => {
    setActiveProjectId(projectId);
    setManualModalError('');
    setManualProgressPct(0);
    setManualProgressLabel('');
    setManualClipProjectId(projectId);
  }, []);

  const handleCreateManualClip = useCallback(
    async (params: {
      projectId: string;
      start: number;
      end: number;
      title: string;
      transcribeAudio: boolean;
      trackFaces: boolean;
      openInEditor: boolean;
    }) => {
      const targetProj = projects.find((p) => p.id === params.projectId);
      if (!targetProj || manualCreating) return;

      setManualModalError('');
      setManualCreating(true);
      setManualProgressPct(5);
      setManualProgressLabel('Preparando clip manual...');

      try {
        const record = targetProj.mediaBlobId ? await getMediaBlob(targetProj.mediaBlobId) : null;
        const source: Blob | string | null =
          record?.blob ||
          record?.url ||
          (targetProj.id === activeProjectId ? activeMediaUrl : null);

        const { clip, addedTranscript } = await createManualClip({
          project: targetProj,
          start: params.start,
          end: params.end,
          title: params.title,
          source,
          whisperModel: appSettings.whisperModel,
          transcribeAudio: params.transcribeAudio,
          trackFaces: params.trackFaces,
          onProgress: (pct, msg) => {
            setManualProgressPct(pct);
            setManualProgressLabel(msg);
          },
        });

        const mergedTranscript =
          addedTranscript.length > 0
            ? [...targetProj.transcript, ...addedTranscript].sort((a, b) => a.start - b.start)
            : targetProj.transcript;

        const updatedProj: ClipProject = {
          ...targetProj,
          updatedAt: new Date().toISOString(),
          transcript: mergedTranscript,
          clips: [...targetProj.clips, clip],
        };

        await saveProject(updatedProj).catch(() => {});
        if (authSession?.user?.id) {
          void upsertCloudProject(authSession.user.id, updatedProj);
        }

        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
        setActiveProjectId(updatedProj.id);
        setActiveClipId(clip.id);
        setManualClipProjectId(null);

        if (params.openInEditor) {
          setActiveView('editor');
        }
        notify(`Clip manual creado (${clip.duration.toFixed(1)}s)`);
      } catch (err) {
        setManualModalError(
          err instanceof Error ? err.message : 'No se pudo crear el clip manual.',
        );
      } finally {
        setManualCreating(false);
        setManualProgressPct(0);
        setManualProgressLabel('');
      }
    },
    [
      activeMediaUrl,
      activeProjectId,
      appSettings.whisperModel,
      authSession?.user?.id,
      manualCreating,
      notify,
      projects,
    ],
  );

  return {
    handleAnalyze,
    handleStartManualClips,
    handleOpenManualClipModal,
    handleCreateManualClip,
  };
}
