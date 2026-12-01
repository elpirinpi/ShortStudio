export type FitMode = 'cover' | 'blur' | 'fit';
export type TargetRatio = '9:16' | '1:1' | '16:9';
export type SafeZoneMode = 'none' | 'tiktok' | 'shorts' | 'grid';
export type SubMode = 'karaoke' | 'reveal' | 'bounce' | 'classic';
export type SubBgMode = 'none' | 'word-pill' | 'line-box' | 'glass-card';
export type ProgressPos = 'top' | 'bottom';
export type WatermarkPos = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type LeftTab = 'format' | 'subs' | 'color';
export type HookStyle = 'white-box' | 'dark-neon' | 'red-hook' | 'minimal-clean';
export type TransitionInType = 'none' | 'fade' | 'zoom-punch' | 'slide-up';

export interface SpeechSegment {
  start: number;
  end: number;
}

/** Marca sugerida de muletilla (N3): corte reversible desde los ajustes. */
export interface FillerMark {
  start: number;
  end: number;
  text: string;
  enabled: boolean;
}

/** Medición loudnorm de la primera pasada (N3), para nivelar en dos pasadas. */
export interface LoudnormMeasuredState {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  targetOffset: number;
}

export interface AudioProfile {
  mediaBlobId: string;
  durationSec: number;
  peaks: number[];
  energy20Hz: number[];
  sampleRateHz: number;
}

export type AppView =
  | 'create'
  | 'projects'
  | 'results'
  | 'editor'
  | 'scheduler'
  | 'settings';

export type SubtitlePresetId =
  | 'hormozi'
  | 'mrbeast'
  | 'capcut'
  | 'tiktok'
  | 'glass'
  | 'minimal';

export type TargetDuration = 'auto' | '<30s' | '30-60s';
export type AiEngineMode = 'whisper-local' | 'acoustic-fast';
export type WhisperModelId = 'Xenova/whisper-tiny' | 'Xenova/whisper-base';

export interface FaceKeyframe {
  time: number;
  x: number; // normalized center X (0..1) in source video
  y: number; // normalized center Y (0..1) in source video
  w: number; // normalized box width (0..1)
  h: number; // normalized box height (0..1)
  confidence: number;
}

export interface SubtitleCue {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface EditorSettings {
  ratio: TargetRatio;
  fitMode: FitMode;
  zoom: number;
  panX: number;
  panY: number;
  rounded: boolean;

  faceTracking: boolean;
  faceSmoothing: number;
  faceHeadroom: number;
  faceKeyframes: FaceKeyframe[];
  faceEngineUsed?: string;

  trimStart: number;
  trimEnd: number;
  speed: number;

  silenceCutEnabled?: boolean;
  silenceThresholdDb?: number;
  silenceMinSec?: number;
  silencePaddingSec?: number;
  speechSegments?: SpeechSegment[];

  // N3 — Limpieza automática de audio en un clic (todo reversible)
  audioCleanupEnabled?: boolean;
  audioNormalizeEnabled?: boolean;
  audioDenoiseEnabled?: boolean;
  audioDenoiseStrength?: number;
  loudnormMeasured?: LoudnormMeasuredState | null;
  fillerCutEnabled?: boolean;
  fillerWords?: string;
  fillerMarks?: FillerMark[];
  fillerBaseSegments?: SpeechSegment[];

  // N4 — «Terminar mi clip»: acabado automático OPCIONAL al exportar (FFmpeg
  // del servidor). Todo desactivado por defecto y reversible: solo se aplica
  // si la usuaria activa el interruptor general y cada efecto por separado.
  finishClipEnabled?: boolean;
  finishZoomEnabled?: boolean;
  /** Intensidad del zoom de énfasis, 100..140 (%). */
  finishZoomIntensity?: number;
  finishKeywordsEnabled?: boolean;
  /** Palabras clave a resaltar en subtítulos y a usar como énfasis (texto libre). */
  finishKeywords?: string;
  finishDuckingEnabled?: boolean;
  /** Cuánto baja la música de fondo cuando hay voz, 0..100. */
  finishDuckingAmount?: number;
  finishSfxEnabled?: boolean;
  /** Volumen del efecto sutil en cambios de escena, 0..100. */
  finishSfxVolume?: number;
  /** Calculados al exportar (tiempos de salida); no se editan a mano. */
  finishZoomMoments?: Array<{ start: number; end: number }>;
  finishSfxTimes?: number[];

  transitionIn?: TransitionInType;

  hookEnabled?: boolean;
  hookText?: string;
  hookStyle?: HookStyle;
  hookBgColor?: string;
  hookTextColor?: string;
  hookY?: number;
  hookDurationSec?: number;

  progressBar: boolean;
  progressPos: ProgressPos;
  progressColor: string;

  subMode: SubMode;
  subBgMode: SubBgMode;
  subPop: boolean;
  subUpper: boolean;
  subFont: string;
  subSize: number;
  subY: number;
  subStroke: number;
  subShadow: number;
  subMaxWidth: number;
  subColor: string;
  subHighlight: string;
  subStrokeColor: string;
  subBgColor: string;

  bright: number;
  contrast: number;
  sat: number;
  volVideo: number;
  volBgm: number;

  watermarkEnabled?: boolean;
  watermarkText?: string;
  watermarkPos?: WatermarkPos;
  watermarkOpacity?: number;
}

export interface SignalBreakdown {
  vocalEnergy: number;
  pacing: number;
  hookStrength: number;
  visualDynamics: number;
}

export interface TranscriptWord {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
}

export interface GeneratedClip {
  id: string;
  title: string;
  start: number;
  end: number;
  duration: number;
  score: number;
  viralReason: string;
  keywords: string[];
  signalBreakdown: SignalBreakdown;
  subtitles: SubtitleCue[];
  editorSettings: EditorSettings;
  transcriptSnippet: string;
}

export interface ProjectConfig {
  ratio: TargetRatio;
  framing: FitMode;
  targetDuration: TargetDuration;
  language: string;
  subtitlePreset: SubtitlePresetId;
  generateProgressBar: boolean;
  autoFaceTrack: boolean;
  /** Cuántos shorts genera el análisis automático (1–20; por defecto 5). */
  clipCount: number;
  /**
   * Tramo de mayor impacto marcado por el usuario, en segundos desde el
   * inicio del vídeo. Si está definido, los clips de ese tramo se eligen
   * primero. `null` = sin tramo marcado (la app elige por puntuación).
   */
  focusStartSec: number | null;
  focusEndSec: number | null;
  /**
   * Momentos que el usuario pide con sus palabras (ej. «las peleas, los
   * goles»). Los tramos cuya transcripción coincide se eligen primero.
   * Cadena vacía = sin petición (la app elige por puntuación).
   */
  focusKeywords: string;
}

export interface ClipProject {
  id: string;
  title: string;
  status: 'completed' | 'draft' | 'error';
  createdAt: string;
  updatedAt: string;
  mediaBlobId: string | null;
  mediaName: string;
  isDemo: boolean;
  duration: number;
  width: number;
  height: number;
  thumbnailDataUrl: string | null;
  config: ProjectConfig;
  transcript: TranscriptSegment[];
  clips: GeneratedClip[];
  aiEngineUsed: string;
}

export type SocialPlatform = 'youtube_shorts' | 'tiktok' | 'instagram_reels';

export interface ScheduledPost {
  id: string;
  projectId: string;
  clipId: string;
  projectTitle: string;
  clipTitle: string;
  platform: SocialPlatform;
  scheduledAt: string;
  caption: string;
  hashtags: string;
  visibility: 'public' | 'unlisted' | 'private';
  status: 'scheduled' | 'ready' | 'published';
}

export interface YouTubeBlockedInfo {
  url: string;
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  embedUrl: string;
  watchUrl: string;
  reason: string;
}

export type GroqSttModelId = 'whisper-large-v3-turbo' | 'whisper-large-v3';

/** Configuración efectiva de Groq cuando la opción está activa y hay clave. */
export interface GroqConfig {
  apiKey: string;
  sttModel: GroqSttModelId;
}

export interface AppSettings {
  aiEngine: AiEngineMode;
  whisperModel: WhisperModelId;
  defaultLanguage: string;
  defaultRatio: TargetRatio;
  defaultFraming: FitMode;
  defaultPreset: SubtitlePresetId;
  youtubeCookie?: string;
  localConnectorToken?: string;
  /** IA en la nube de Groq (transcripción rápida + momentos con IA). Opcional. */
  groqEnabled?: boolean;
  /** Clave de Groq: vive SOLO en este equipo, nunca se sincroniza a la nube. */
  groqApiKey?: string;
  groqSttModel?: GroqSttModelId;
}

export const DEFAULT_SUBTITLES: SubtitleCue[] = [
  { id: 1, start: 0.2, end: 2.3, text: 'LOS PRIMEROS *3 SEGUNDOS*' },
  { id: 2, start: 2.4, end: 4.8, text: 'DECIDEN SI TU *VIDEO*' },
  { id: 3, start: 4.9, end: 7.4, text: 'SE HACE *VIRAL*' },
  { id: 4, start: 7.5, end: 11.4, text: 'EDITA COMO UN *PRO* EN 9:16' },
];

export const DEFAULT_SETTINGS: EditorSettings = {
  ratio: '9:16',
  fitMode: 'cover',
  zoom: 100,
  panX: 0,
  panY: 0,
  rounded: true,

  faceTracking: false,
  faceSmoothing: 72,
  faceHeadroom: 36,
  faceKeyframes: [],

  trimStart: 0,
  trimEnd: 12,
  speed: 1,

  silenceCutEnabled: false,
  silenceThresholdDb: -34,
  silenceMinSec: 0.45,
  silencePaddingSec: 0.09,
  speechSegments: [],

  audioCleanupEnabled: false,
  audioNormalizeEnabled: true,
  audioDenoiseEnabled: true,
  audioDenoiseStrength: 40,
  loudnormMeasured: null,
  fillerCutEnabled: false,
  fillerWords: 'eh, mmm, em, este, o sea, es decir',
  fillerMarks: [],
  fillerBaseSegments: [],

  finishClipEnabled: false,
  finishZoomEnabled: true,
  finishZoomIntensity: 115,
  finishKeywordsEnabled: true,
  finishKeywords: '',
  finishDuckingEnabled: true,
  finishDuckingAmount: 60,
  finishSfxEnabled: false,
  finishSfxVolume: 35,

  transitionIn: 'none',

  hookEnabled: false,
  hookText: '',
  hookStyle: 'white-box',
  hookBgColor: '#ffffff',
  hookTextColor: '#0f172a',
  hookY: 14,
  hookDurationSec: 3.5,

  progressBar: true,
  progressPos: 'top',
  progressColor: '#f43f5e',

  subMode: 'karaoke',
  subBgMode: 'none',
  subPop: true,
  subUpper: true,
  subFont: "'Montserrat', Impact, sans-serif",
  subSize: 68,
  subY: 68,
  subStroke: 13,
  subShadow: 18,
  subMaxWidth: 860,
  subColor: '#ffffff',
  subHighlight: '#facc15',
  subStrokeColor: '#000000',
  subBgColor: '#0f172a',

  bright: 100,
  contrast: 100,
  sat: 100,
  volVideo: 100,
  volBgm: 35,

  watermarkEnabled: false,
  watermarkText: '@tu_canal',
  watermarkPos: 'top-right',
  watermarkOpacity: 75,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  aiEngine: 'whisper-local',
  whisperModel: 'Xenova/whisper-tiny',
  defaultLanguage: 'es',
  defaultRatio: '9:16',
  defaultFraming: 'cover',
  defaultPreset: 'hormozi',
  youtubeCookie: '',
  groqEnabled: false,
  groqApiKey: '',
  groqSttModel: 'whisper-large-v3-turbo',
};

export function getPresetPatch(preset: SubtitlePresetId): Partial<EditorSettings> {
  switch (preset) {
    case 'hormozi':
      return {
        subMode: 'karaoke',
        subBgMode: 'none',
        subPop: true,
        subUpper: true,
        subFont: "'Montserrat', Impact, sans-serif",
        subSize: 68,
        subStroke: 13,
        subShadow: 18,
        subMaxWidth: 860,
        subColor: '#ffffff',
        subHighlight: '#facc15',
        subStrokeColor: '#000000',
      };
    case 'mrbeast':
      return {
        subMode: 'bounce',
        subBgMode: 'none',
        subPop: true,
        subUpper: true,
        subFont: "'Anton', Impact, sans-serif",
        subSize: 78,
        subStroke: 16,
        subShadow: 22,
        subMaxWidth: 840,
        subColor: '#ffffff',
        subHighlight: '#22d3ee',
        subStrokeColor: '#000000',
      };
    case 'capcut':
      return {
        subMode: 'reveal',
        subBgMode: 'word-pill',
        subPop: true,
        subUpper: true,
        subFont: "'Montserrat', Impact, sans-serif",
        subSize: 64,
        subStroke: 10,
        subShadow: 14,
        subMaxWidth: 840,
        subColor: '#ffffff',
        subHighlight: '#f43f5e',
        subStrokeColor: '#000000',
      };
    case 'tiktok':
      return {
        subMode: 'classic',
        subBgMode: 'line-box',
        subPop: false,
        subUpper: false,
        subFont: "'Poppins', sans-serif",
        subSize: 50,
        subStroke: 0,
        subShadow: 0,
        subMaxWidth: 820,
        subColor: '#0f172a',
        subHighlight: '#e11d48',
        subBgColor: '#ffffff',
      };
    case 'glass':
      return {
        subMode: 'karaoke',
        subBgMode: 'glass-card',
        subPop: true,
        subUpper: false,
        subFont: "'Plus Jakarta Sans', sans-serif",
        subSize: 52,
        subStroke: 0,
        subShadow: 6,
        subMaxWidth: 860,
        subColor: '#f8fafc',
        subHighlight: '#38bdf8',
        subBgColor: '#0f172a',
      };
    case 'minimal':
      return {
        subMode: 'classic',
        subBgMode: 'none',
        subPop: false,
        subUpper: false,
        subFont: "'Poppins', sans-serif",
        subSize: 48,
        subStroke: 6,
        subShadow: 12,
        subMaxWidth: 880,
        subColor: '#f8fafc',
        subHighlight: '#facc15',
        subStrokeColor: '#0f172a',
      };
  }
}

export function getCanvasDimensions(ratio: TargetRatio): { width: number; height: number } {
  if (ratio === '1:1') return { width: 1080, height: 1080 };
  if (ratio === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}
