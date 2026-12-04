import { useEffect } from 'react';
import {
  checkCloudSyncHealth,
  fetchAccountApproval,
  fetchCloudAppSettings,
  fetchCloudProjects,
  fetchCloudScheduledPosts,
  isSupabaseConfigured,
} from '../lib/supabase';
import { buildConfigFromSettings, useProjectStore } from '../stores/projectStore';
import { useAuthStore } from '../stores/authStore';
import {
  getAllProjects,
  getAllScheduledPosts,
  getAppSettings,
  saveAppSettings,
  saveProject,
  saveScheduledPost,
} from '../utils/db';
import { ensureConnectorToken } from '../utils/windowsConnector';

/**
 * Efectos de arranque del estudio, extraídos de App.tsx para simplificar el
 * componente raíz:
 *  1. Comprueba la aprobación de la cuenta (profiles.approved).
 *  2. Carga el estado inicial de IndexedDB (proyectos, publicaciones y ajustes).
 *  3. Sincroniza metadatos con Supabase (si hay sesión y configuración válida).
 *
 * Lee los stores directamente (Zustand), por lo que no necesita props.
 */
export function useStudioBootstrap(): void {
  const authSession = useAuthStore((s) => s.authSession);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const setApprovalStatus = useAuthStore((s) => s.setApprovalStatus);
  const setCloudSyncStatus = useAuthStore((s) => s.setCloudSyncStatus);
  const setCloudSyncDetail = useAuthStore((s) => s.setCloudSyncDetail);

  const setProjects = useProjectStore((s) => s.setProjects);
  const setScheduledPosts = useProjectStore((s) => s.setScheduledPosts);
  const setAppSettings = useProjectStore((s) => s.setAppSettings);
  const setProjectConfig = useProjectStore((s) => s.setProjectConfig);
  const setActiveProjectId = useProjectStore((s) => s.setActiveProjectId);
  const setActiveClipId = useProjectStore((s) => s.setActiveClipId);

  // Acceso controlado: comprobar si la cuenta está aprobada (profiles.approved)
  useEffect(() => {
    const userId = authSession?.user?.id;
    if (!userId || !isSupabaseConfigured) {
      setApprovalStatus('checking');
      return;
    }

    let canceled = false;
    setApprovalStatus('checking');
    fetchAccountApproval(userId)
      .then((status) => {
        if (!canceled) setApprovalStatus(status);
      })
      .catch(() => {
        if (!canceled) setApprovalStatus('unknown');
      });

    return () => {
      canceled = true;
    };
  }, [authSession?.user?.id, setApprovalStatus]);

  // Load initial IndexedDB state
  useEffect(() => {
    let mounted = true;
    Promise.all([getAllProjects(), getAllScheduledPosts(), getAppSettings()])
      .then(([loadedProjects, loadedPosts, loadedSettings]) => {
        if (!mounted) return;
        const { updatedSettings } = ensureConnectorToken(loadedSettings);
        const effectiveSettings = updatedSettings || loadedSettings;
        if (updatedSettings) {
          saveAppSettings(updatedSettings).catch(() => {});
        }
        setProjects(loadedProjects);
        setScheduledPosts(loadedPosts);
        setAppSettings(effectiveSettings);
        setProjectConfig(buildConfigFromSettings(effectiveSettings));
        if (loadedProjects.length > 0) {
          setActiveProjectId(loadedProjects[0].id);
          setActiveClipId(loadedProjects[0].clips[0]?.id ?? null);
        }
      })
      .catch(() => {
        // Ignore IDB init failures in restricted private browsing
      });

    return () => {
      mounted = false;
    };
    // Los setters de Zustand son referencias estables: esto se ejecuta una sola vez.
  }, [
    setProjects,
    setScheduledPosts,
    setAppSettings,
    setProjectConfig,
    setActiveProjectId,
    setActiveClipId,
  ]);

  // Optional Supabase cloud metadata sync + health check when authenticated
  useEffect(() => {
    const userId = authSession?.user?.id;
    if (!userId || !isSupabaseConfigured) {
      setCloudSyncStatus(isSupabaseConfigured ? 'idle' : 'offline');
      return;
    }

    // Sin aprobación no se sincroniza nada con la nube
    if (approvalStatus === 'pending') {
      setCloudSyncStatus('idle');
      setCloudSyncDetail('');
      return;
    }

    let canceled = false;
    setCloudSyncStatus('syncing');
    Promise.all([
      checkCloudSyncHealth(userId),
      fetchCloudProjects(userId),
      fetchCloudScheduledPosts(userId),
      fetchCloudAppSettings(userId),
    ])
      .then(([health, cloudProjects, cloudPosts, cloudSettings]) => {
        if (canceled) return;
        setCloudSyncStatus(health.status);
        setCloudSyncDetail(health.detail || '');

        if (cloudProjects.length > 0) {
          setProjects((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const cp of cloudProjects) {
              const local = byId.get(cp.id);
              if (
                !local ||
                new Date(cp.updatedAt).getTime() > new Date(local.updatedAt).getTime()
              ) {
                byId.set(cp.id, cp);
                saveProject(cp).catch(() => {});
              }
            }
            return [...byId.values()].sort(
              (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
            );
          });
        }

        if (cloudPosts.length > 0) {
          setScheduledPosts((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const cp of cloudPosts) {
              if (!byId.has(cp.id)) {
                byId.set(cp.id, cp);
                saveScheduledPost(cp).catch(() => {});
              }
            }
            return [...byId.values()].sort(
              (a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime(),
            );
          });
        }

        if (cloudSettings) {
          setAppSettings((prev) => {
            const merged = { ...prev, ...cloudSettings };
            saveAppSettings(merged).catch(() => {});
            setProjectConfig(buildConfigFromSettings(merged));
            return merged;
          });
        }
      })
      .catch(() => {
        if (!canceled) {
          setCloudSyncStatus('error');
          setCloudSyncDetail('No se pudo conectar con Supabase');
        }
      });

    return () => {
      canceled = true;
    };
  }, [
    authSession?.user?.id,
    approvalStatus,
    setCloudSyncStatus,
    setCloudSyncDetail,
    setProjects,
    setScheduledPosts,
    setAppSettings,
    setProjectConfig,
  ]);
}
