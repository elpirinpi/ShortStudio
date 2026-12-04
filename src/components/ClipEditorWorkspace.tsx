import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  AudioProfile,
  ClipProject,
  DEFAULT_SETTINGS,
  DEFAULT_SUBTITLES,
  EditorSettings,
  FaceKeyframe,
  GroqConfig,
  LeftTab,
  SafeZoneMode,
  SubtitleCue,
  TranscriptSegment,
  WhisperModelId,
} from '../types/editor';
import { ExportFormatOption } from './Modals';

export interface ClipEditorHandle {
  triggerExport: () => void;
}

interface ClipEditorWorkspaceProps {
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
    subtitles: SubtitleCue[],
  ) => void;
  onBackToResults: () => void;
  onNotify: (msg: string) => void;
  onExportStateChange: (state: { isExporting: boolean; canExport: boolean }) => void;
}

import type { EditorBag, EditorBagCore } from './editor/editorBag';
import { useEditorPlayback } from './editor/useEditorPlayback';
import { useEditorHistory } from './editor/useEditorHistory';
import { useAudioCleanup } from './editor/useAudioCleanup';
import { useEditorMediaOps } from './editor/useEditorMediaOps';
import { useEditorMediaFiles } from './editor/useEditorMediaFiles';
import { useEditorExport } from './editor/useEditorExport';
import { ClipEditorView } from './editor/ClipEditorView';
export const ClipEditorWorkspace = forwardRef<ClipEditorHandle, ClipEditorWorkspaceProps>(
  function ClipEditorWorkspace(
    {
      activeProject,
      activeClipId,
      mediaUrl,
      whisperModel,
      groq,
      onSelectClip,
      onOpenManualClipModal,
      onRelinkMedia,
      onSaveClipEdits,
      onBackToResults,
      onNotify,
      onExportStateChange,
    },
    ref,
  ) {
    const [activeTab, setActiveTab] = useState<LeftTab>('subs');
    const [safeZone, setSafeZone] = useState<SafeZoneMode>('none');
    const [showFaceGuide, setShowFaceGuide] = useState(true);
    const [settings, setSettings] = useState<EditorSettings>(DEFAULT_SETTINGS);
    const [subtitles, setSubtitles] = useState<SubtitleCue[]>(DEFAULT_SUBTITLES);
    const [selectedSubId, setSelectedSubId] = useState<number | null>(
      DEFAULT_SUBTITLES[0]?.id ?? null,
    );

    const [hasMedia, setHasMedia] = useState(false);
    const [isDemo, setIsDemo] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [loop, setLoop] = useState(true);
    const [duration, setDuration] = useState(12);
    const [currentTime, setCurrentTime] = useState(0);

    const [hasBgm, setHasBgm] = useState(false);
    const [bgmName, setBgmName] = useState('');

    const [trackingFaces, setTrackingFaces] = useState(false);
    const [faceTrackProgress, setFaceTrackProgress] = useState(0);
    const [faceTrackStatus, setFaceTrackStatus] = useState('');

    const [transcribing, setTranscribing] = useState(false);
    const [transcribeProgress, setTranscribeProgress] = useState(0);
    const [transcribeStatus, setTranscribeStatus] = useState('');

    const [isExporting, setIsExporting] = useState(false);
    const [exportOptionsOpen, setExportOptionsOpen] = useState(false);
    const [exportFormat, setExportFormat] = useState<ExportFormatOption>('mp4-h264');
    const [exportProgress, setExportProgress] = useState(0);
    const [exportStatus, setExportStatus] = useState(
      'Preparando renderizado con mezcla de audio...',
    );
    const [scriptModalOpen, setScriptModalOpen] = useState(false);
    const [audioProfile, setAudioProfile] = useState<AudioProfile | null>(null);
    const [waveformLoading, setWaveformLoading] = useState(false);
    const audioProfileRef = useRef<AudioProfile | null>(null);
    audioProfileRef.current = audioProfile;
    // N3: última transcripción con palabras (para detectar muletillas)
    const [cleanupAnalyzing, setCleanupAnalyzing] = useState(false);
    const lastTranscriptRef = useRef<TranscriptSegment[]>([]);

    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const undoStackRef = useRef<Array<{ settings: EditorSettings; subtitles: SubtitleCue[] }>>([]);
    const redoStackRef = useRef<Array<{ settings: EditorSettings; subtitles: SubtitleCue[] }>>([]);
    const lastCommittedRef = useRef<{ settings: EditorSettings; subtitles: SubtitleCue[] } | null>(
      null,
    );
    const isRestoringHistoryRef = useRef(false);
    const historyTimerRef = useRef<number | null>(null);

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const bgmRef = useRef<HTMLAudioElement | null>(null);
    const videoInputRef = useRef<HTMLInputElement | null>(null);
    const relinkInputRef = useRef<HTMLInputElement | null>(null);
    const bgmInputRef = useRef<HTMLInputElement | null>(null);
    const srtInputRef = useRef<HTMLInputElement | null>(null);

    const blurCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const blurCtxRef = useRef<CanvasRenderingContext2D | null>(null);

    const settingsRef = useRef(settings);
    const subtitlesRef = useRef(subtitles);
    const hasMediaRef = useRef(hasMedia);
    const isDemoRef = useRef(isDemo);
    const isPlayingRef = useRef(isPlaying);
    const loopRef = useRef(loop);
    const durationRef = useRef(duration);
    const hasBgmRef = useRef(hasBgm);
    const isExportingRef = useRef(isExporting);
    const demoTimeRef = useRef(0);
    const lastFrameTsRef = useRef(0);
    const standaloneUrlRef = useRef<string | null>(null);
    const standaloneFileRef = useRef<File | null>(null);
    const rawFaceKeyframesRef = useRef<FaceKeyframe[]>([]);
    const bgmUrlRef = useRef<string | null>(null);
    const bgmFileRef = useRef<File | null>(null);

    const audioCtxRef = useRef<AudioContext | null>(null);
    const videoGainRef = useRef<GainNode | null>(null);
    const bgmGainRef = useRef<GainNode | null>(null);
    const speakerGainRef = useRef<GainNode | null>(null);
    const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const exportWatchdogRef = useRef<number | null>(null);
    const exportCanceledRef = useRef(false);
    const exportSignalRef = useRef<{ canceled: boolean }>({ canceled: false });
    const lastDrawnVideoTimeRef = useRef<number>(-1);
    const lastUiTimeUpdateRef = useRef<number>(0);

    const boundProjectSrcRef = useRef<string | null>(null);
    const pendingClipSeekRef = useRef<number | null>(null);
    const resetTrimOnLoadRef = useRef(false);
    const hydratedKeyRef = useRef<string | null>(null);
    const skipNextAutosaveRef = useRef(false);
    const autosaveTimerRef = useRef<number | null>(null);

    settingsRef.current = settings;
    subtitlesRef.current = subtitles;
    hasMediaRef.current = hasMedia;
    isDemoRef.current = isDemo;
    isPlayingRef.current = isPlaying;
    loopRef.current = loop;
    durationRef.current = duration;
    hasBgmRef.current = hasBgm;
    isExportingRef.current = isExporting;

    const currentClip =
      activeProject?.clips.find((c) => c.id === activeClipId) || activeProject?.clips[0] || null;

    useEffect(() => {
      onExportStateChange({ isExporting, canExport: hasMedia || isDemo });
    }, [isExporting, hasMedia, isDemo, onExportStateChange]);

    const bagCore: EditorBagCore = {
      activeProject,
      activeClipId,
      mediaUrl,
      whisperModel,
      groq,
      onSelectClip,
      onOpenManualClipModal,
      onRelinkMedia,
      onSaveClipEdits,
      onBackToResults,
      onNotify,
      onExportStateChange,
      currentClip,
      activeTab,
      audioCtxRef,
      audioDestRef,
      audioProfile,
      audioProfileRef,
      autosaveTimerRef,
      bgmFileRef,
      bgmGainRef,
      bgmInputRef,
      bgmName,
      bgmRef,
      bgmUrlRef,
      blurCanvasRef,
      blurCtxRef,
      boundProjectSrcRef,
      canRedo,
      canUndo,
      canvasRef,
      cleanupAnalyzing,
      currentTime,
      demoTimeRef,
      duration,
      durationRef,
      exportCanceledRef,
      exportFormat,
      exportOptionsOpen,
      exportProgress,
      exportSignalRef,
      exportStatus,
      exportWatchdogRef,
      faceTrackProgress,
      faceTrackStatus,
      hasBgm,
      hasBgmRef,
      hasMedia,
      hasMediaRef,
      historyTimerRef,
      hydratedKeyRef,
      isDemo,
      isDemoRef,
      isExporting,
      isExportingRef,
      isPlaying,
      isPlayingRef,
      isRestoringHistoryRef,
      lastCommittedRef,
      lastDrawnVideoTimeRef,
      lastFrameTsRef,
      lastTranscriptRef,
      lastUiTimeUpdateRef,
      loop,
      loopRef,
      mediaRecorderRef,
      pendingClipSeekRef,
      rawFaceKeyframesRef,
      redoStackRef,
      relinkInputRef,
      resetTrimOnLoadRef,
      safeZone,
      scriptModalOpen,
      selectedSubId,
      setActiveTab,
      setAudioProfile,
      setBgmName,
      setCanRedo,
      setCanUndo,
      setCleanupAnalyzing,
      setCurrentTime,
      setDuration,
      setExportFormat,
      setExportOptionsOpen,
      setExportProgress,
      setExportStatus,
      setFaceTrackProgress,
      setFaceTrackStatus,
      setHasBgm,
      setHasMedia,
      setIsDemo,
      setIsExporting,
      setIsPlaying,
      setLoop,
      setSafeZone,
      setScriptModalOpen,
      setSelectedSubId,
      setSettings,
      setShowFaceGuide,
      setSubtitles,
      setTrackingFaces,
      setTranscribeProgress,
      setTranscribeStatus,
      setTranscribing,
      setWaveformLoading,
      settings,
      settingsRef,
      showFaceGuide,
      skipNextAutosaveRef,
      speakerGainRef,
      srtInputRef,
      standaloneFileRef,
      standaloneUrlRef,
      subtitles,
      subtitlesRef,
      trackingFaces,
      transcribeProgress,
      transcribeStatus,
      transcribing,
      undoStackRef,
      videoGainRef,
      videoInputRef,
      videoRef,
      waveformLoading,
    };
    const playback = useEditorPlayback(bagCore);
    const bag: EditorBag = { ...bagCore, ...playback };
    const history = useEditorHistory(bag);
    const audioCleanup = useAudioCleanup(bag);
    const mediaOps = useEditorMediaOps({
      ...bag,
      recomputeSilencesFromProfile: audioCleanup.recomputeSilencesFromProfile,
    });
    const mediaFiles = useEditorMediaFiles({
      ...bag,
      handleUndo: history.handleUndo,
      handleRedo: history.handleRedo,
      handleSetIn: mediaOps.handleSetIn,
      handleSetOut: mediaOps.handleSetOut,
    });
    const exporter = useEditorExport(bag);

    useEffect(() => {
      return () => {
        if (standaloneUrlRef.current) URL.revokeObjectURL(standaloneUrlRef.current);
        if (bgmUrlRef.current) URL.revokeObjectURL(bgmUrlRef.current);
        if (exportWatchdogRef.current) window.clearInterval(exportWatchdogRef.current);
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
        }
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        triggerExport: exporter.openExportFlow,
      }),
      [exporter.openExportFlow],
    );
    return (
      <ClipEditorView
        {...bag}
        {...history}
        {...audioCleanup}
        {...mediaOps}
        {...mediaFiles}
        {...exporter}
      />
    );
  },
);
