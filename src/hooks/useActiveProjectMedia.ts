import { useEffect, useMemo, useRef } from 'react';
import { getMediaBlob } from '../utils/db';
import { useProjectStore } from '../stores/projectStore';

/**
 * Hidratacion del medio del proyecto activo, extraida de App.tsx:
 * calcula el proyecto activo y resuelve su URL de reproduccion (ObjectURL en
 * Web, URL HTTP Range en escritorio), gestionando la liberacion de ObjectURLs.
 * Devuelve el proyecto activo para el render.
 */
export function useActiveProjectMedia() {
  const projects = useProjectStore((s) => s.projects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const setActiveMediaUrl = useProjectStore((s) => s.setActiveMediaUrl);
  const mediaRefreshTick = useProjectStore((s) => s.mediaRefreshTick);

  const activeMediaUrlRef = useRef<string | null>(null);
  const activeMediaIsObjectUrlRef = useRef<boolean>(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId],
  );

  // Hydrate playback URL for active project's media (ObjectURL on Web, HTTP Range URL on Desktop)
  useEffect(() => {
    let canceled = false;

    const cleanupUrl = () => {
      if (activeMediaUrlRef.current && activeMediaIsObjectUrlRef.current) {
        URL.revokeObjectURL(activeMediaUrlRef.current);
      }
      activeMediaUrlRef.current = null;
      activeMediaIsObjectUrlRef.current = false;
    };

    const blobId = activeProject?.mediaBlobId;
    if (!blobId || activeProject?.isDemo) {
      cleanupUrl();
      setActiveMediaUrl(null);
      return;
    }

    getMediaBlob(blobId)
      .then((record) => {
        if (canceled) return;
        cleanupUrl();
        if (record?.url) {
          activeMediaUrlRef.current = record.url;
          activeMediaIsObjectUrlRef.current = false;
          setActiveMediaUrl(record.url);
        } else if (record?.blob) {
          const url = URL.createObjectURL(record.blob);
          activeMediaUrlRef.current = url;
          activeMediaIsObjectUrlRef.current = true;
          setActiveMediaUrl(url);
        } else {
          setActiveMediaUrl(null);
        }
      })
      .catch(() => {
        if (!canceled) setActiveMediaUrl(null);
      });

    return () => {
      canceled = true;
    };
  }, [activeProject?.id, activeProject?.mediaBlobId, activeProject?.isDemo, mediaRefreshTick]);

  useEffect(() => {
    return () => {
      if (activeMediaUrlRef.current && activeMediaIsObjectUrlRef.current) {
        URL.revokeObjectURL(activeMediaUrlRef.current);
      }
      activeMediaUrlRef.current = null;
      activeMediaIsObjectUrlRef.current = false;
    };
  }, []);

  return { activeProject };
}
