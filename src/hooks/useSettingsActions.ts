import { useCallback } from 'react';
import type { AiEngineMode, AppSettings, ProjectConfig } from '../types/editor';
import { clearAllStudioData, saveAppSettings } from '../utils/db';
import { upsertCloudAppSettings } from '../lib/supabase';
import { saveBlobToPcDownloads } from '../utils/windowsConnector';
import { buildConfigFromSettings, useProjectStore } from '../stores/projectStore';
import { useUiStore } from '../stores/uiStore';
import { useAuthStore } from '../stores/authStore';

/**
 * Ajustes del estudio, extraidos de App.tsx: preferencias de proyecto, motor de
 * IA, guardado de ajustes y limpieza de datos locales. Lee los stores directos.
 */
export function useSettingsActions() {
  const stagedMedia = useProjectStore((s) => s.stagedMedia);
  const setProjectConfig = useProjectStore((s) => s.setProjectConfig);
  const setAppSettings = useProjectStore((s) => s.setAppSettings);
  const setProjects = useProjectStore((s) => s.setProjects);
  const setScheduledPosts = useProjectStore((s) => s.setScheduledPosts);
  const setActiveProjectId = useProjectStore((s) => s.setActiveProjectId);
  const setActiveClipId = useProjectStore((s) => s.setActiveClipId);
  const setStagedMedia = useProjectStore((s) => s.setStagedMedia);

  const notify = useUiStore((s) => s.notify);
  const setActiveView = useUiStore((s) => s.setActiveView);

  const authSession = useAuthStore((s) => s.authSession);

  const handleSaveStagedToPc = useCallback(() => {
    if (!stagedMedia) return;
    saveBlobToPcDownloads(stagedMedia.file, stagedMedia.name);
    notify('Descargando copia MP4 a tu PC');
  }, [notify, stagedMedia]);

  const handleUpdateConfig = useCallback(
    <K extends keyof ProjectConfig>(key: K, value: ProjectConfig[K]) => {
      setProjectConfig((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const handleChangeAiEngine = useCallback((engine: AiEngineMode) => {
    setAppSettings((prev) => {
      const next = { ...prev, aiEngine: engine };
      saveAppSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleUpdateAppSettings = useCallback(
    (next: AppSettings) => {
      setAppSettings(next);
      setProjectConfig(buildConfigFromSettings(next));
      saveAppSettings(next).catch(() => {});
      if (authSession?.user?.id) {
        void upsertCloudAppSettings(authSession.user.id, next);
      }
      notify('Ajustes guardados localmente');
    },
    [authSession?.user?.id, notify],
  );

  const handleClearAllData = useCallback(async () => {
    await clearAllStudioData().catch(() => {});
    setProjects([]);
    setScheduledPosts([]);
    setActiveProjectId(null);
    setActiveClipId(null);
    setStagedMedia(null);
    setActiveView('create');
    notify('Todos los proyectos locales han sido eliminados');
  }, [notify]);

  return {
    handleSaveStagedToPc,
    handleUpdateConfig,
    handleChangeAiEngine,
    handleUpdateAppSettings,
    handleClearAllData,
  };
}
