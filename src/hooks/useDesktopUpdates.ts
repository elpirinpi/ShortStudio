import { useCallback, useEffect } from 'react';
import { useUiStore } from '../stores/uiStore';

/**
 * Actualizaciones de la app de escritorio (Electron): escucha el estado que
 * publica el proceso principal y expone las acciones de buscar, descargar e
 * instalar la actualización.
 */
export function useDesktopUpdates(notify: (msg: string) => void) {
  const setDesktopUpdateState = useUiStore((s) => s.setDesktopUpdateState);

  useEffect(() => {
    const bridge = window.shortStudioDesktop;
    if (!bridge?.isDesktop) return;
    let mounted = true;
    bridge
      .getUpdateState()
      .then((state) => {
        if (mounted) setDesktopUpdateState(state);
      })
      .catch(() => {});
    const unsubscribe = bridge.onUpdateState((state) => {
      if (mounted) setDesktopUpdateState(state);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [setDesktopUpdateState]);

  const handleCheckForUpdates = useCallback(() => {
    const bridge = window.shortStudioDesktop;
    if (!bridge?.isDesktop) return;
    void bridge.checkForUpdates().then((state) => {
      setDesktopUpdateState(state);
      if (state.status === 'up-to-date') {
        notify(`Ya tienes la última versión (v${state.currentVersion})`);
      } else if (state.status === 'error' && state.error) {
        notify(state.error);
      }
    });
  }, [notify, setDesktopUpdateState]);

  const handleDownloadUpdate = useCallback(() => {
    const bridge = window.shortStudioDesktop;
    if (!bridge?.isDesktop) return;
    void bridge.downloadUpdate();
  }, []);

  const handleInstallUpdate = useCallback(() => {
    const bridge = window.shortStudioDesktop;
    if (!bridge?.isDesktop) return;
    void bridge.installUpdate().then((res) => {
      if (!res.ok && res.error) notify(res.error);
    });
  }, [notify]);

  const handleOpenInstallerFolder = useCallback(() => {
    void window.shortStudioDesktop?.openInstallerFolder?.().then((res) => {
      if (res && !res.ok && res.error) notify(res.error);
    });
  }, [notify]);

  const handleOpenReleasePage = useCallback(() => {
    void window.shortStudioDesktop?.openReleasePage();
  }, []);

  return {
    handleCheckForUpdates,
    handleDownloadUpdate,
    handleInstallUpdate,
    handleOpenInstallerFolder,
    handleOpenReleasePage,
  };
}
