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

  // Comprobación automática y silenciosa: poco después de abrir, cada 15
  // minutos con la app abierta y al volver a la ventana/pestaña (si pasó
  // más de 5 minutos). Así el aviso de nueva versión aparece solo, sin
  // tener que recargar la app ni buscar a mano.
  useEffect(() => {
    const bridge = window.shortStudioDesktop;
    if (!bridge?.isDesktop) return;
    let mounted = true;
    let lastCheck = 0;
    const silentCheck = () => {
      lastCheck = Date.now();
      void bridge
        .checkForUpdates()
        .then((state) => {
          if (mounted) setDesktopUpdateState(state);
        })
        .catch(() => {});
    };
    const maybeCheck = () => {
      if (Date.now() - lastCheck > 5 * 60 * 1000) silentCheck();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') maybeCheck();
    };
    const startTimer = window.setTimeout(silentCheck, 4_000);
    const interval = window.setInterval(silentCheck, 15 * 60 * 1000);
    window.addEventListener('focus', maybeCheck);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mounted = false;
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', maybeCheck);
      document.removeEventListener('visibilitychange', onVisibility);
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
