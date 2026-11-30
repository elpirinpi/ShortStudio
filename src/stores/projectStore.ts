import { create } from 'zustand';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type ClipProject,
  type ProjectConfig,
  type ScheduledPost,
} from '../types/editor';
import type { StagedMediaInfo } from '../components/CreatePage';
import { resolveSetStateAction, type SetStateAction } from './storeUtils';

/** Configuración de proyecto derivada de los ajustes globales de la app. */
export function buildConfigFromSettings(s: AppSettings): ProjectConfig {
  return {
    ratio: s.defaultRatio,
    framing: s.defaultFraming,
    targetDuration: 'auto',
    language: s.defaultLanguage,
    subtitlePreset: s.defaultPreset,
    generateProgressBar: true,
    autoFaceTrack: true,
    clipCount: 5,
    focusStartSec: null,
    focusEndSec: null,
    focusKeywords: '',
  };
}

/**
 * Store de proyecto: lista de proyectos, proyecto/clip activos, ajustes de
 * la app, medio preparado para analizar y progreso del análisis con IA.
 */
interface ProjectStore {
  projects: ClipProject[];
  scheduledPosts: ScheduledPost[];
  appSettings: AppSettings;
  projectConfig: ProjectConfig;
  activeProjectId: string | null;
  activeClipId: string | null;
  activeMediaUrl: string | null;
  mediaRefreshTick: number;
  stagedMedia: StagedMediaInfo | null;
  analyzing: boolean;
  analysisProgress: number;
  analysisStep: string;
  createError: string;
  setProjects: (action: SetStateAction<ClipProject[]>) => void;
  setScheduledPosts: (action: SetStateAction<ScheduledPost[]>) => void;
  setAppSettings: (action: SetStateAction<AppSettings>) => void;
  setProjectConfig: (action: SetStateAction<ProjectConfig>) => void;
  setActiveProjectId: (action: SetStateAction<string | null>) => void;
  setActiveClipId: (action: SetStateAction<string | null>) => void;
  setActiveMediaUrl: (action: SetStateAction<string | null>) => void;
  setMediaRefreshTick: (action: SetStateAction<number>) => void;
  setStagedMedia: (action: SetStateAction<StagedMediaInfo | null>) => void;
  setAnalyzing: (action: SetStateAction<boolean>) => void;
  setAnalysisProgress: (action: SetStateAction<number>) => void;
  setAnalysisStep: (action: SetStateAction<string>) => void;
  setCreateError: (action: SetStateAction<string>) => void;
}

export const useProjectStore = create<ProjectStore>((set) => ({
  projects: [],
  scheduledPosts: [],
  appSettings: DEFAULT_APP_SETTINGS,
  projectConfig: buildConfigFromSettings(DEFAULT_APP_SETTINGS),
  activeProjectId: null,
  activeClipId: null,
  activeMediaUrl: null,
  mediaRefreshTick: 0,
  stagedMedia: null,
  analyzing: false,
  analysisProgress: 0,
  analysisStep: '',
  createError: '',
  setProjects: (action) =>
    set((s) => ({ projects: resolveSetStateAction(s.projects, action) })),
  setScheduledPosts: (action) =>
    set((s) => ({ scheduledPosts: resolveSetStateAction(s.scheduledPosts, action) })),
  setAppSettings: (action) =>
    set((s) => ({ appSettings: resolveSetStateAction(s.appSettings, action) })),
  setProjectConfig: (action) =>
    set((s) => ({ projectConfig: resolveSetStateAction(s.projectConfig, action) })),
  setActiveProjectId: (action) =>
    set((s) => ({ activeProjectId: resolveSetStateAction(s.activeProjectId, action) })),
  setActiveClipId: (action) =>
    set((s) => ({ activeClipId: resolveSetStateAction(s.activeClipId, action) })),
  setActiveMediaUrl: (action) =>
    set((s) => ({ activeMediaUrl: resolveSetStateAction(s.activeMediaUrl, action) })),
  setMediaRefreshTick: (action) =>
    set((s) => ({ mediaRefreshTick: resolveSetStateAction(s.mediaRefreshTick, action) })),
  setStagedMedia: (action) =>
    set((s) => ({ stagedMedia: resolveSetStateAction(s.stagedMedia, action) })),
  setAnalyzing: (action) =>
    set((s) => ({ analyzing: resolveSetStateAction(s.analyzing, action) })),
  setAnalysisProgress: (action) =>
    set((s) => ({ analysisProgress: resolveSetStateAction(s.analysisProgress, action) })),
  setAnalysisStep: (action) =>
    set((s) => ({ analysisStep: resolveSetStateAction(s.analysisStep, action) })),
  setCreateError: (action) =>
    set((s) => ({ createError: resolveSetStateAction(s.createError, action) })),
}));
