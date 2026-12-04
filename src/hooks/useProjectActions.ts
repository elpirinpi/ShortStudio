import { useCallback } from 'react';
import type { ClipProject, EditorSettings, SubtitleCue } from '../types/editor';
import {
  createDemoProject,
  extractVideoMetadataAndThumbnail,
  transcribeVideoRange,
  transcriptToSubtitles,
} from '../utils/localAi';
import { deleteProject, getMediaBlob, saveMediaBlob, saveProject } from '../utils/db';
import { deleteCloudProject, upsertCloudProject } from '../lib/supabase';
import { groqConfigFromSettings } from '../utils/groqConfig';
import { getEffectiveOutputDuration } from '../utils/clipTiming';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import { useAuthStore } from '../stores/authStore';

/**
 * Acciones sobre proyectos y clips, extraidas de App.tsx:
 * CRUD de proyectos/clips, navegacion, demo, retranscripcion y re-vinculacion
 * de medios. Lee los stores directamente; no necesita props.
 */
export function useProjectActions() {
  const projects = useProjectStore((s) => s.projects);
  const setProjects = useProjectStore((s) => s.setProjects);
  const projectConfig = useProjectStore((s) => s.projectConfig);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const setActiveProjectId = useProjectStore((s) => s.setActiveProjectId);
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const setActiveClipId = useProjectStore((s) => s.setActiveClipId);
  const activeMediaUrl = useProjectStore((s) => s.activeMediaUrl);
  const setScheduledPosts = useProjectStore((s) => s.setScheduledPosts);
  const setMediaRefreshTick = useProjectStore((s) => s.setMediaRefreshTick);
  const appSettings = useProjectStore((s) => s.appSettings);

  const notify = useUiStore((s) => s.notify);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const retranscribing = useUiStore((s) => s.retranscribing);
  const setRetranscribing = useUiStore((s) => s.setRetranscribing);
  const setRetranscribeStatus = useUiStore((s) => s.setRetranscribeStatus);

  const authSession = useAuthStore((s) => s.authSession);

  const handleDeleteClip = useCallback(
    (projectId: string, clipId: string) => {
      setProjects((prev) =>
        prev.map((proj) => {
          if (proj.id !== projectId) return proj;
          const remainingClips = proj.clips.filter((c) => c.id !== clipId);
          const updated: ClipProject = {
            ...proj,
            updatedAt: new Date().toISOString(),
            clips: remainingClips,
          };
          saveProject(updated).catch(() => {});
          if (authSession?.user?.id) {
            void upsertCloudProject(authSession.user.id, updated);
          }
          if (activeClipId === clipId) {
            setActiveClipId(remainingClips[0]?.id ?? null);
          }
          return updated;
        }),
      );
      setScheduledPosts((prev) => prev.filter((post) => post.clipId !== clipId));
      notify('Clip eliminado');
    },
    [activeClipId, authSession?.user?.id, notify],
  );

  const handleRunDemoProject = useCallback(async () => {
    const demoProj = createDemoProject(projectConfig);
    await saveProject(demoProj).catch(() => {});
    if (authSession?.user?.id) {
      void upsertCloudProject(authSession.user.id, demoProj);
    }
    setProjects((prev) => [demoProj, ...prev]);
    setActiveProjectId(demoProj.id);
    setActiveClipId(demoProj.clips[0]?.id ?? null);
    setActiveView('results');
    notify('Proyecto demo cargado');
  }, [authSession?.user?.id, notify, projectConfig]);

  const handleOpenResults = useCallback((projectId: string) => {
    setActiveProjectId(projectId);
    setActiveView('results');
  }, []);

  const handleRetranscribeProject = useCallback(
    async (projectId: string) => {
      const targetProj = projects.find((p) => p.id === projectId);
      if (!targetProj || targetProj.isDemo || retranscribing) return;

      setRetranscribing(true);
      setRetranscribeStatus('Preparando audio...');
      try {
        const record = targetProj.mediaBlobId ? await getMediaBlob(targetProj.mediaBlobId) : null;
        const source: Blob | string | null =
          record?.blob ||
          record?.url ||
          (targetProj.id === activeProjectId ? activeMediaUrl : null);
        if (!source) {
          notify('No se encontró el archivo de video local para transcribir');
          return;
        }

        const result = await transcribeVideoRange({
          source,
          start: 0,
          end: targetProj.duration,
          language: targetProj.config.language,
          modelId: appSettings.whisperModel,
          groq: groqConfigFromSettings(appSettings),
          wordsPerBlock: 3,
          onProgress: (pct, label) => {
            setRetranscribeStatus(`${pct}% · ${label}`);
          },
        });

        const updatedClips = targetProj.clips.map((clip, idx) => {
          const newSubs = transcriptToSubtitles(result.transcript, clip.start, clip.end, 3);
          const snippet =
            newSubs.length > 0
              ? newSubs.map((s) => s.text.replace(/\*/g, '')).join(' ')
              : result.transcript
                  .filter((seg) => seg.end >= clip.start && seg.start <= clip.end)
                  .map((seg) => seg.text)
                  .join(' ') || clip.transcriptSnippet;

          const isGenericTitle =
            /^Momento Destacado/i.test(clip.title) || /^Clip #/i.test(clip.title);
          const cleanedSnippetWords = snippet.trim().split(/\s+/).filter(Boolean);
          const nextTitle =
            isGenericTitle && cleanedSnippetWords.length >= 2 && !/^Segmento de voz/i.test(snippet)
              ? cleanedSnippetWords.slice(0, 6).join(' ') +
                (cleanedSnippetWords.length > 6 ? '...' : '')
              : clip.title || `Momento Destacado #${idx + 1}`;

          return {
            ...clip,
            title: nextTitle,
            subtitles: newSubs.length > 0 ? newSubs : clip.subtitles,
            transcriptSnippet: snippet,
          };
        });

        const updatedProj: ClipProject = {
          ...targetProj,
          updatedAt: new Date().toISOString(),
          aiEngineUsed: result.engineUsed,
          transcript: result.transcript,
          clips: updatedClips,
        };

        await saveProject(updatedProj).catch(() => {});
        if (authSession?.user?.id) {
          void upsertCloudProject(authSession.user.id, updatedProj);
        }
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
        notify(`Transcripción completada (${result.transcript.length} segmentos)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al transcribir con Whisper local');
      } finally {
        setRetranscribing(false);
        setRetranscribeStatus('');
      }
    },
    [
      activeMediaUrl,
      activeProjectId,
      appSettings.whisperModel,
      authSession?.user?.id,
      notify,
      projects,
      retranscribing,
    ],
  );

  const handleRelinkProjectMedia = useCallback(
    async (projectId: string, file: File) => {
      if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)) {
        notify('Selecciona un archivo de video válido (MP4, MOV o WebM)');
        return;
      }
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;

      try {
        const meta = await extractVideoMetadataAndThumbnail(file);
        const blobId = target.mediaBlobId || `media_${Date.now()}`;
        await saveMediaBlob(blobId, file, file.name);
        const updatedProj: ClipProject = {
          ...target,
          mediaBlobId: blobId,
          mediaName: file.name,
          thumbnailDataUrl: target.thumbnailDataUrl || meta.thumbnailDataUrl,
          updatedAt: new Date().toISOString(),
        };
        await saveProject(updatedProj).catch(() => {});
        if (authSession?.user?.id) {
          void upsertCloudProject(authSession.user.id, updatedProj);
        }
        setProjects((prev) => prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)));
        setMediaRefreshTick((t) => t + 1);
        notify('Video re-vinculado al proyecto');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'No se pudo re-vincular el video seleccionado');
      }
    },
    [authSession?.user?.id, notify, projects],
  );

  const handleOpenEditor = useCallback(
    (projectId: string, clipId?: string) => {
      const proj = projects.find((p) => p.id === projectId);
      setActiveProjectId(projectId);
      setActiveClipId(clipId || proj?.clips[0]?.id || null);
      setActiveView('editor');
    },
    [projects],
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      await deleteProject(projectId).catch(() => {});
      if (authSession?.user?.id) {
        void deleteCloudProject(authSession.user.id, projectId);
      }
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== projectId);
        if (activeProjectId === projectId) {
          setActiveProjectId(remaining[0]?.id ?? null);
          setActiveClipId(remaining[0]?.clips[0]?.id ?? null);
        }
        return remaining;
      });
      setScheduledPosts((prev) => prev.filter((post) => post.projectId !== projectId));
      notify('Proyecto eliminado');
    },
    [activeProjectId, authSession?.user?.id, notify],
  );

  const handleRenameProject = useCallback(
    (projectId: string, title: string) => {
      setProjects((prev) =>
        prev.map((proj) => {
          if (proj.id !== projectId) return proj;
          const updated: ClipProject = {
            ...proj,
            title,
            updatedAt: new Date().toISOString(),
          };
          saveProject(updated).catch(() => {});
          if (authSession?.user?.id) {
            void upsertCloudProject(authSession.user.id, updated);
          }
          return updated;
        }),
      );
      notify('Proyecto renombrado');
    },
    [authSession?.user?.id, notify],
  );

  const handleDuplicateProject = useCallback(
    async (projectId: string) => {
      const orig = projects.find((p) => p.id === projectId);
      if (!orig) return;
      const now = new Date().toISOString();
      const copy: ClipProject = {
        ...orig,
        id: `proj_${Date.now()}`,
        title: `${orig.title} (Copia)`,
        createdAt: now,
        updatedAt: now,
        clips: orig.clips.map((c, idx) => ({
          ...c,
          id: `clip_${Date.now()}_${idx}`,
          editorSettings: { ...c.editorSettings },
          subtitles: c.subtitles.map((s) => ({ ...s })),
        })),
      };
      await saveProject(copy).catch(() => {});
      if (authSession?.user?.id) {
        void upsertCloudProject(authSession.user.id, copy);
      }
      setProjects((prev) => [copy, ...prev]);
      notify('Proyecto duplicado');
    },
    [authSession?.user?.id, notify, projects],
  );

  const handleRenameClip = useCallback(
    (projectId: string, clipId: string, title: string) => {
      setProjects((prev) =>
        prev.map((proj) => {
          if (proj.id !== projectId) return proj;
          const updated: ClipProject = {
            ...proj,
            updatedAt: new Date().toISOString(),
            clips: proj.clips.map((c) => (c.id === clipId ? { ...c, title } : c)),
          };
          saveProject(updated).catch(() => {});
          if (authSession?.user?.id) {
            void upsertCloudProject(authSession.user.id, updated);
          }
          return updated;
        }),
      );
      notify('Nombre del clip actualizado');
    },
    [authSession?.user?.id, notify],
  );

  const handleSaveClipEdits = useCallback(
    (
      projectId: string,
      clipId: string,
      nextSettings: EditorSettings,
      nextSubtitles: SubtitleCue[],
    ) => {
      setProjects((prev) =>
        prev.map((proj) => {
          if (proj.id !== projectId) return proj;
          const updatedProj: ClipProject = {
            ...proj,
            updatedAt: new Date().toISOString(),
            clips: proj.clips.map((c) => {
              if (c.id !== clipId) return c;
              return {
                ...c,
                start: nextSettings.trimStart,
                end: nextSettings.trimEnd,
                duration: Number(
                  Math.max(0.3, getEffectiveOutputDuration(nextSettings)).toFixed(1),
                ),
                editorSettings: nextSettings,
                subtitles: nextSubtitles,
                transcriptSnippet:
                  nextSubtitles.map((s) => s.text.replace(/\*/g, '')).join(' ') ||
                  c.transcriptSnippet,
              };
            }),
          };
          saveProject(updatedProj).catch(() => {});
          if (authSession?.user?.id) {
            void upsertCloudProject(authSession.user.id, updatedProj);
          }
          return updatedProj;
        }),
      );
    },
    [authSession?.user?.id],
  );

  return {
    handleDeleteClip,
    handleRunDemoProject,
    handleOpenResults,
    handleRetranscribeProject,
    handleRelinkProjectMedia,
    handleOpenEditor,
    handleDeleteProject,
    handleRenameProject,
    handleDuplicateProject,
    handleRenameClip,
    handleSaveClipEdits,
  };
}
