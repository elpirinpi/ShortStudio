import type { Dispatch, RefObject, SetStateAction } from 'react';
import type {
  AudioProfile,
  ClipProject,
  EditorSettings,
  FaceKeyframe,
  GroqConfig,
  LeftTab,
  SafeZoneMode,
  SubtitleCue,
  TranscriptSegment,
  WhisperModelId,
} from '../../types/editor';
import type { ExportFormatOption } from '../Modals';

export type EditorClip = ClipProject['clips'][number];

export interface HistorySnapshot {
  settings: EditorSettings;
  subtitles: SubtitleCue[];
}

/** API de reproducción que expone `useEditorPlayback` al resto de hooks. */
export interface EditorPlaybackApi {
  drawCurrentFrame: (explicitTime?: number) => void;
  applyAudioVolumes: (volVideo: number, volBgm: number, bgmActive: boolean) => void;
  initAudio: () => void;
  getCurrentPlayTime: () => number;
  seekTo: (time: number) => void;
  togglePlay: (forceState?: boolean) => void;
}

/**
 * Bolsa compartida del editor de clips: props del workspace, estado local,
 * setters y refs. Los hooks del editor (`useEditorPlayback`,
 * `useEditorHistory`, `useAudioCleanup`, `useEditorMediaOps`,
 * `useEditorMediaFiles`, `useEditorExport`) reciben esta bolsa y la vista
 * (`ClipEditorView`) la recibe como props junto con los manejadores.
 */
export interface EditorBag extends EditorPlaybackApi {
  // Props del workspace
  activeProject: ClipProject | null;
  activeClipId: string | null;
  mediaUrl: string | null;
  whisperModel: WhisperModelId;
  groq: GroqConfig | null;
  onSelectClip: (clipId: string) => void;
  onOpenManualClipModal?: (projectId: string) => void;
  onRelinkMedia?: (projectId: string, file: File) => void;
  onSaveClipEdits: (
    projectId: string,
    clipId: string,
    settings: EditorSettings,
    subtitles: SubtitleCue[]
  ) => void;
  onBackToResults: () => void;
  onNotify: (msg: string) => void;
  onExportStateChange: (state: { isExporting: boolean; canExport: boolean }) => void;
  currentClip: EditorClip | null;

  // Estado
  activeTab: LeftTab;
  setActiveTab: Dispatch<SetStateAction<LeftTab>>;
  safeZone: SafeZoneMode;
  setSafeZone: Dispatch<SetStateAction<SafeZoneMode>>;
  showFaceGuide: boolean;
  setShowFaceGuide: Dispatch<SetStateAction<boolean>>;
  settings: EditorSettings;
  setSettings: Dispatch<SetStateAction<EditorSettings>>;
  subtitles: SubtitleCue[];
  setSubtitles: Dispatch<SetStateAction<SubtitleCue[]>>;
  selectedSubId: number | null;
  setSelectedSubId: Dispatch<SetStateAction<number | null>>;
  hasMedia: boolean;
  setHasMedia: Dispatch<SetStateAction<boolean>>;
  isDemo: boolean;
  setIsDemo: Dispatch<SetStateAction<boolean>>;
  isPlaying: boolean;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  loop: boolean;
  setLoop: Dispatch<SetStateAction<boolean>>;
  duration: number;
  setDuration: Dispatch<SetStateAction<number>>;
  currentTime: number;
  setCurrentTime: Dispatch<SetStateAction<number>>;
  hasBgm: boolean;
  setHasBgm: Dispatch<SetStateAction<boolean>>;
  bgmName: string;
  setBgmName: Dispatch<SetStateAction<string>>;
  trackingFaces: boolean;
  setTrackingFaces: Dispatch<SetStateAction<boolean>>;
  faceTrackProgress: number;
  setFaceTrackProgress: Dispatch<SetStateAction<number>>;
  faceTrackStatus: string;
  setFaceTrackStatus: Dispatch<SetStateAction<string>>;
  transcribing: boolean;
  setTranscribing: Dispatch<SetStateAction<boolean>>;
  transcribeProgress: number;
  setTranscribeProgress: Dispatch<SetStateAction<number>>;
  transcribeStatus: string;
  setTranscribeStatus: Dispatch<SetStateAction<string>>;
  isExporting: boolean;
  setIsExporting: Dispatch<SetStateAction<boolean>>;
  exportOptionsOpen: boolean;
  setExportOptionsOpen: Dispatch<SetStateAction<boolean>>;
  exportFormat: ExportFormatOption;
  setExportFormat: Dispatch<SetStateAction<ExportFormatOption>>;
  exportProgress: number;
  setExportProgress: Dispatch<SetStateAction<number>>;
  exportStatus: string;
  setExportStatus: Dispatch<SetStateAction<string>>;
  scriptModalOpen: boolean;
  setScriptModalOpen: Dispatch<SetStateAction<boolean>>;
  audioProfile: AudioProfile | null;
  setAudioProfile: Dispatch<SetStateAction<AudioProfile | null>>;
  waveformLoading: boolean;
  setWaveformLoading: Dispatch<SetStateAction<boolean>>;
  cleanupAnalyzing: boolean;
  setCleanupAnalyzing: Dispatch<SetStateAction<boolean>>;
  canUndo: boolean;
  setCanUndo: Dispatch<SetStateAction<boolean>>;
  canRedo: boolean;
  setCanRedo: Dispatch<SetStateAction<boolean>>;

  // Refs
  audioProfileRef: RefObject<AudioProfile | null>;
  lastTranscriptRef: RefObject<TranscriptSegment[]>;
  undoStackRef: RefObject<HistorySnapshot[]>;
  redoStackRef: RefObject<HistorySnapshot[]>;
  lastCommittedRef: RefObject<HistorySnapshot | null>;
  isRestoringHistoryRef: RefObject<boolean>;
  historyTimerRef: RefObject<number | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  bgmRef: RefObject<HTMLAudioElement | null>;
  videoInputRef: RefObject<HTMLInputElement | null>;
  relinkInputRef: RefObject<HTMLInputElement | null>;
  bgmInputRef: RefObject<HTMLInputElement | null>;
  srtInputRef: RefObject<HTMLInputElement | null>;
  blurCanvasRef: RefObject<HTMLCanvasElement | null>;
  blurCtxRef: RefObject<CanvasRenderingContext2D | null>;
  settingsRef: RefObject<EditorSettings>;
  subtitlesRef: RefObject<SubtitleCue[]>;
  hasMediaRef: RefObject<boolean>;
  isDemoRef: RefObject<boolean>;
  isPlayingRef: RefObject<boolean>;
  loopRef: RefObject<boolean>;
  durationRef: RefObject<number>;
  hasBgmRef: RefObject<boolean>;
  isExportingRef: RefObject<boolean>;
  demoTimeRef: RefObject<number>;
  lastFrameTsRef: RefObject<number>;
  standaloneUrlRef: RefObject<string | null>;
  standaloneFileRef: RefObject<File | null>;
  rawFaceKeyframesRef: RefObject<FaceKeyframe[]>;
  bgmUrlRef: RefObject<string | null>;
  bgmFileRef: RefObject<File | null>;
  audioCtxRef: RefObject<AudioContext | null>;
  videoGainRef: RefObject<GainNode | null>;
  bgmGainRef: RefObject<GainNode | null>;
  speakerGainRef: RefObject<GainNode | null>;
  audioDestRef: RefObject<MediaStreamAudioDestinationNode | null>;
  mediaRecorderRef: RefObject<MediaRecorder | null>;
  exportWatchdogRef: RefObject<number | null>;
  exportCanceledRef: RefObject<boolean>;
  exportSignalRef: RefObject<{ canceled: boolean }>;
  lastDrawnVideoTimeRef: RefObject<number>;
  lastUiTimeUpdateRef: RefObject<number>;
  activeProjectIdRef: RefObject<string | null>;
  currentClipIdRef: RefObject<string | null>;
  onSaveClipEditsRef: RefObject<
    (
      projectId: string,
      clipId: string,
      settings: EditorSettings,
      subtitles: SubtitleCue[]
    ) => void
  >;
  boundProjectSrcRef: RefObject<string | null>;
  pendingClipSeekRef: RefObject<number | null>;
  resetTrimOnLoadRef: RefObject<boolean>;
  hydratedKeyRef: RefObject<string | null>;
  skipNextAutosaveRef: RefObject<boolean>;
  autosaveTimerRef: RefObject<number | null>;
}

/** Bolsa previa a la reproducción: lo que recibe `useEditorPlayback`. */
export type EditorBagCore = Omit<
  EditorBag,
  | 'drawCurrentFrame'
  | 'applyAudioVolumes'
  | 'initAudio'
  | 'getCurrentPlayTime'
  | 'seekTo'
  | 'togglePlay'
  | 'activeProjectIdRef'
  | 'currentClipIdRef'
  | 'onSaveClipEditsRef'
>;
