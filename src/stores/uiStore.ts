import { create } from 'zustand';
import type { AppView, YouTubeBlockedInfo } from '../types/editor';
import type { DesktopUpdateState } from '../types/desktop';
import type { ConnectorStatus } from '../utils/windowsConnector';
import { resolveSetStateAction, type SetStateAction } from './storeUtils';

export interface SchedulerTarget {
  projectId: string;
  clipId: string;
}

let toastTimer: number | null = null;

/**
 * Store de interfaz: vista activa, avisos (toast), modales, estado del
 * conector local y de la importación por URL, y actualizaciones de la app
 * de escritorio.
 */
interface UiStore {
  activeView: AppView;
  toastMsg: string | null;
  recordModalOpen: boolean;
  manualClipProjectId: string | null;
  manualCreating: boolean;
  manualProgressPct: number;
  manualProgressLabel: string;
  manualModalError: string;
  schedulerTarget: SchedulerTarget | null;
  ytBlockedInfo: YouTubeBlockedInfo | null;
  desktopUpdateState: DesktopUpdateState | null;
  retranscribing: boolean;
  retranscribeStatus: string;
  connectorStatus: ConnectorStatus;
  connectorDownloading: boolean;
  connectorProgressPercent: number;
  connectorProgressLabel: string;
  connectorModalError: string;
  urlStatusText: string;
  urlProgressPercent: number;
  setActiveView: (action: SetStateAction<AppView>) => void;
  setToastMsg: (action: SetStateAction<string | null>) => void;
  notify: (msg: string) => void;
  setRecordModalOpen: (action: SetStateAction<boolean>) => void;
  setManualClipProjectId: (action: SetStateAction<string | null>) => void;
  setManualCreating: (action: SetStateAction<boolean>) => void;
  setManualProgressPct: (action: SetStateAction<number>) => void;
  setManualProgressLabel: (action: SetStateAction<string>) => void;
  setManualModalError: (action: SetStateAction<string>) => void;
  setSchedulerTarget: (action: SetStateAction<SchedulerTarget | null>) => void;
  setYtBlockedInfo: (action: SetStateAction<YouTubeBlockedInfo | null>) => void;
  setDesktopUpdateState: (action: SetStateAction<DesktopUpdateState | null>) => void;
  setRetranscribing: (action: SetStateAction<boolean>) => void;
  setRetranscribeStatus: (action: SetStateAction<string>) => void;
  setConnectorStatus: (action: SetStateAction<ConnectorStatus>) => void;
  setConnectorDownloading: (action: SetStateAction<boolean>) => void;
  setConnectorProgressPercent: (action: SetStateAction<number>) => void;
  setConnectorProgressLabel: (action: SetStateAction<string>) => void;
  setConnectorModalError: (action: SetStateAction<string>) => void;
  setUrlStatusText: (action: SetStateAction<string>) => void;
  setUrlProgressPercent: (action: SetStateAction<number>) => void;
}

export const useUiStore = create<UiStore>((set) => ({
  activeView: 'create',
  toastMsg: null,
  recordModalOpen: false,
  manualClipProjectId: null,
  manualCreating: false,
  manualProgressPct: 0,
  manualProgressLabel: '',
  manualModalError: '',
  schedulerTarget: null,
  ytBlockedInfo: null,
  desktopUpdateState: null,
  retranscribing: false,
  retranscribeStatus: '',
  connectorStatus: { connected: false },
  connectorDownloading: false,
  connectorProgressPercent: 0,
  connectorProgressLabel: '',
  connectorModalError: '',
  urlStatusText: '',
  urlProgressPercent: 0,
  setActiveView: (action) =>
    set((s) => ({ activeView: resolveSetStateAction(s.activeView, action) })),
  setToastMsg: (action) =>
    set((s) => ({ toastMsg: resolveSetStateAction(s.toastMsg, action) })),
  notify: (msg) => {
    set({ toastMsg: msg });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toastMsg: null }), 2800);
  },
  setRecordModalOpen: (action) =>
    set((s) => ({ recordModalOpen: resolveSetStateAction(s.recordModalOpen, action) })),
  setManualClipProjectId: (action) =>
    set((s) => ({ manualClipProjectId: resolveSetStateAction(s.manualClipProjectId, action) })),
  setManualCreating: (action) =>
    set((s) => ({ manualCreating: resolveSetStateAction(s.manualCreating, action) })),
  setManualProgressPct: (action) =>
    set((s) => ({ manualProgressPct: resolveSetStateAction(s.manualProgressPct, action) })),
  setManualProgressLabel: (action) =>
    set((s) => ({ manualProgressLabel: resolveSetStateAction(s.manualProgressLabel, action) })),
  setManualModalError: (action) =>
    set((s) => ({ manualModalError: resolveSetStateAction(s.manualModalError, action) })),
  setSchedulerTarget: (action) =>
    set((s) => ({ schedulerTarget: resolveSetStateAction(s.schedulerTarget, action) })),
  setYtBlockedInfo: (action) =>
    set((s) => ({ ytBlockedInfo: resolveSetStateAction(s.ytBlockedInfo, action) })),
  setDesktopUpdateState: (action) =>
    set((s) => ({ desktopUpdateState: resolveSetStateAction(s.desktopUpdateState, action) })),
  setRetranscribing: (action) =>
    set((s) => ({ retranscribing: resolveSetStateAction(s.retranscribing, action) })),
  setRetranscribeStatus: (action) =>
    set((s) => ({ retranscribeStatus: resolveSetStateAction(s.retranscribeStatus, action) })),
  setConnectorStatus: (action) =>
    set((s) => ({ connectorStatus: resolveSetStateAction(s.connectorStatus, action) })),
  setConnectorDownloading: (action) =>
    set((s) => ({ connectorDownloading: resolveSetStateAction(s.connectorDownloading, action) })),
  setConnectorProgressPercent: (action) =>
    set((s) => ({
      connectorProgressPercent: resolveSetStateAction(s.connectorProgressPercent, action),
    })),
  setConnectorProgressLabel: (action) =>
    set((s) => ({
      connectorProgressLabel: resolveSetStateAction(s.connectorProgressLabel, action),
    })),
  setConnectorModalError: (action) =>
    set((s) => ({ connectorModalError: resolveSetStateAction(s.connectorModalError, action) })),
  setUrlStatusText: (action) =>
    set((s) => ({ urlStatusText: resolveSetStateAction(s.urlStatusText, action) })),
  setUrlProgressPercent: (action) =>
    set((s) => ({ urlProgressPercent: resolveSetStateAction(s.urlProgressPercent, action) })),
}));
