import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  ExternalLink,
  FileVideo,
  FolderDown,
  Link2,
  LoaderCircle,
  Minus,
  Play,
  Plus,
  Scissors,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  AiEngineMode,
  AppSettings,
  FitMode,
  ProjectConfig,
  SubtitlePresetId,
  TargetDuration,
  TargetRatio,
} from '../types/editor';
import { formatTime } from '../utils/srt';
import { ConnectorStatus, isRunningInIframe } from '../utils/windowsConnector';
import { WizardSteps } from './WizardSteps';

/** Segundos → texto para los campos de impacto: «12» o «12:30». */
export function formatMinuteInput(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || sec < 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${m}`;
}

/**
 * Texto de impacto → segundos. Acepta minutos («12», «12.5») o «min:seg»
 * («12:30»). Vacío o no válido devuelve null (sin tramo marcado).
 */
export function parseMinuteInput(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const parts = t.split(':');
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isNaN(m) || Number.isNaN(s) || m < 0 || s < 0 || s >= 60) return null;
    return m * 60 + s;
  }
  if (parts.length > 2) return null;
  const mins = Number(t.replace(',', '.'));
  if (Number.isNaN(mins) || mins < 0) return null;
  return Math.round(mins * 60);
}

export interface StagedMediaInfo {
  file: File | Blob;
  name: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  thumbnailDataUrl: string | null;
  savedPcPath?: string;
}

interface CreatePageProps {
  stagedMedia: StagedMediaInfo | null;
  config: ProjectConfig;
  appSettings: AppSettings;
  analyzing: boolean;
  analysisProgress: number;
  analysisStep: string;
  errorMsg: string;
  connectorStatus: ConnectorStatus;
  urlStatusText?: string;
  urlProgressPercent?: number;
  onSelectFile: (file: File) => void;
  onOpenRecorder: () => void;
  onImportUrl: (url: string) => Promise<boolean>;
  onCancelImportUrl?: () => void;
  onDownloadConnectorLauncher: () => void;
  onSaveStagedToPc: () => void;
  onUpdateConfig: <K extends keyof ProjectConfig>(key: K, value: ProjectConfig[K]) => void;
  onChangeAiEngine: (engine: AiEngineMode) => void;
  onAnalyze: () => void;
  onStartManualClips: () => void;
  onRunDemoProject: () => void;
}

export function CreatePage({
  stagedMedia,
  config,
  appSettings,
  analyzing,
  analysisProgress,
  analysisStep,
  errorMsg,
  connectorStatus,
  urlStatusText,
  urlProgressPercent = 0,
  onSelectFile,
  onOpenRecorder,
  onImportUrl,
  onCancelImportUrl,
  onDownloadConnectorLauncher,
  onSaveStagedToPc,
  onUpdateConfig,
  onChangeAiEngine,
  onAnalyze,
  onStartManualClips,
  onRunDemoProject,
}: CreatePageProps) {
  const [dragging, setDragging] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [focusStartText, setFocusStartText] = useState(() =>
    formatMinuteInput(config.focusStartSec),
  );
  const [focusEndText, setFocusEndText] = useState(() => formatMinuteInput(config.focusEndSec));
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isDesktopApp = Boolean(window.shortStudioDesktop?.isDesktop);

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || urlLoading) return;
    setUrlLoading(true);
    try {
      const ok = await onImportUrl(urlInput.trim());
      if (ok) setUrlInput('');
    } finally {
      setUrlLoading(false);
    }
  };

  const clipCount = Math.min(20, Math.max(1, config.clipCount ?? 5));

  const progressBlock = analyzing ? (
    <div className="bg-[#12151c] border border-blue-500/30 rounded-2xl p-5 space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-2 font-medium text-white">
          <LoaderCircle className="w-3.5 h-3.5 text-blue-400 animate-spin" />
          <span>{analysisStep}</span>
        </span>
        <span className="font-mono-tabular text-blue-400 font-semibold">{analysisProgress}%</span>
      </div>
      <div className="h-1.5 bg-[#0b0d12] rounded-full overflow-hidden">
        <div
          className="h-full bg-blue-500 transition-[width] duration-200"
          style={{ width: `${analysisProgress}%` }}
        />
      </div>
    </div>
  ) : null;

  const errorBlock = errorMsg ? (
    <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
      <span>{errorMsg}</span>
    </div>
  ) : null;

  return (
    <main className="flex-1 overflow-y-auto bg-[#0b0d12] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="space-y-4">
          <WizardSteps current={step} />
          <div className="flex justify-center">
            <button
              type="button"
              disabled={analyzing}
              onClick={onRunDemoProject}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-medium text-slate-400 bg-[#12151c] border border-white/[0.07] hover:text-slate-100 hover:bg-[#1d222e] disabled:opacity-45 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Play className="w-3 h-3 text-blue-400" />
              <span>Probar proyecto demo</span>
            </button>
          </div>
        </div>

        {step === 1 && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-white">Sube tu vídeo</h1>
              <p className="text-sm text-slate-400">
                El análisis y la edición corren en tu equipo, sin costo.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onSelectFile(file);
                e.target.value = '';
              }}
            />

            {/* Drop Zone (Cobalt Pro 2.0) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) onSelectFile(file);
              }}
              className={`rounded-2xl border border-dashed p-5 sm:p-6 transition-colors ${
                dragging
                  ? 'border-blue-500 bg-blue-500/10'
                  : 'border-white/[0.12] bg-[#12151c] hover:border-white/[0.2]'
              }`}
            >
              <div className="flex flex-col sm:flex-row items-center gap-5">
                <div className="relative w-32 sm:w-36 shrink-0 aspect-[9/16] rounded-xl bg-gradient-to-b from-[#1b2230] to-[#0d1017] border border-white/[0.06] flex items-center justify-center shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
                  <span className="absolute top-2 left-2 text-[9px] font-bold text-blue-100 bg-blue-500/50 border border-blue-400/50 px-1.5 py-0.5 rounded">
                    9:16
                  </span>
                  <Upload className="w-7 h-7 text-blue-400" />
                </div>
                <div className="flex-1 text-center sm:text-left space-y-2">
                  <p className="text-base font-semibold text-white">Suelta el vídeo aquí</p>
                  <p className="text-xs text-slate-400">
                    Compatible con MP4, MOV y WebM. El archivo se guarda localmente en IndexedDB.
                  </p>
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 cursor-pointer transition-colors"
                    >
                      <FileVideo className="w-4 h-4" />
                      <span>Elegir archivo</span>
                    </button>
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={onOpenRecorder}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-200 bg-[#181c25] hover:bg-[#202633] disabled:opacity-45 cursor-pointer transition-colors"
                    >
                      <Video className="w-4 h-4 text-rose-400" />
                      <span>Grabar cámara / pantalla</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Direct / YouTube URL Import */}
            <form
              onSubmit={handleUrlSubmit}
              className="bg-[#12151c] border border-white/[0.06] rounded-3xl p-5 flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-200">
                  Descargar desde YouTube, TikTok, Instagram, Vimeo o MP4 directo
                </label>
                {isDesktopApp ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Motor PC integrado</span>
                  </span>
                ) : connectorStatus.connected ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Conector PC activo</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-3">
                    {isRunningInIframe() && typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Abrir en pestaña directa</span>
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={analyzing || urlLoading}
                      onClick={onDownloadConnectorLauncher}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-400 hover:text-blue-300 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      <span>Conector Windows (1 clic)</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex gap-2.5">
                <div className="relative flex-1">
                  <Link2 className="w-3.5 h-3.5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={urlInput}
                    disabled={analyzing || urlLoading}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://youtube.com/watch?v=... | https://tiktok.com/... | video.mp4"
                    className="w-full bg-[#0b0d12] border border-white/[0.06] rounded-xl pl-9 pr-3.5 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!urlInput.trim() || analyzing || urlLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium text-slate-100 bg-[#181c25] hover:bg-[#202633] disabled:opacity-45 cursor-pointer whitespace-nowrap transition-colors"
                >
                  {urlLoading && (
                    <LoaderCircle className="w-3.5 h-3.5 animate-spin text-blue-400" />
                  )}
                  <span>
                    {urlLoading
                      ? `Descargando ${Math.max(0, Math.min(100, Math.round(urlProgressPercent)))}%`
                      : 'Descargar MP4'}
                  </span>
                </button>
              </div>

              {urlLoading ? (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-300 truncate">
                      {urlStatusText || 'Descargando MP4...'}
                    </span>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono-tabular font-semibold text-blue-400">
                        {Math.max(0, Math.min(100, Math.round(urlProgressPercent)))}%
                      </span>
                      {onCancelImportUrl && (
                        <button
                          type="button"
                          onClick={onCancelImportUrl}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancelar</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 bg-[#0b0d12] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-[width] duration-200"
                      style={{
                        width: `${Math.max(2, Math.min(100, Math.round(urlProgressPercent)))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {isDesktopApp
                    ? 'Motor PC integrado: los enlaces se descargan en 1080p MP4, se guardan automáticamente en Descargas\\ShortStudio y entran directo al editor.'
                    : connectorStatus.connected
                      ? 'Conector Windows activo: los enlaces se descargan en 1080p MP4 directo a Descargas\\ShortStudio y entran al editor sin cookies.'
                      : 'Usa el Conector Windows (1 clic) para descargar enlaces de YouTube directamente a tu carpeta Descargas en MP4 sin cookies ni capturas.'}
                </p>
              )}
            </form>

            {/* Staged Media Card */}
            {stagedMedia && (
              <div className="bg-[#12151c] border border-white/[0.06] rounded-3xl p-5 flex flex-wrap items-center gap-4">
                <div className="w-24 h-16 rounded-xl bg-[#0b0d12] overflow-hidden shrink-0 flex items-center justify-center">
                  {stagedMedia.thumbnailDataUrl ? (
                    <img
                      src={stagedMedia.thumbnailDataUrl}
                      alt={stagedMedia.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileVideo className="w-6 h-6 text-slate-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-semibold text-white truncate">{stagedMedia.name}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-slate-400">
                    <span>
                      {stagedMedia.width}×{stagedMedia.height}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTime(stagedMedia.duration)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{(stagedMedia.size / (1024 * 1024)).toFixed(1)} MB</span>
                  </div>
                  {stagedMedia.savedPcPath && (
                    <p className="text-[11px] text-emerald-400 truncate">
                      Guardado en PC · {stagedMedia.savedPcPath}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={onSaveStagedToPc}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 bg-[#181c25] hover:bg-[#202633] disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <FolderDown className="w-3.5 h-3.5 text-blue-400" />
                  <span>Guardar MP4 en PC</span>
                </button>
              </div>
            )}

            {progressBlock}
            {errorBlock}

            {stagedMedia && (
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => setStep(2)}
                  className="w-full inline-flex items-center justify-center gap-2 py-4 px-4 rounded-2xl text-base font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span>Continuar</span>
                  <ArrowRight className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={onStartManualClips}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-medium text-slate-400 hover:text-slate-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5 text-blue-400" />
                  <span>Prefiero crear los clips manualmente</span>
                </button>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="max-w-3xl mx-auto space-y-6">
            {stagedMedia && (
              <div className="flex items-center gap-3 bg-[#12151c] border border-white/[0.06] rounded-2xl px-4 py-3">
                <div className="w-14 h-10 rounded-lg bg-[#0b0d12] overflow-hidden shrink-0 flex items-center justify-center">
                  {stagedMedia.thumbnailDataUrl ? (
                    <img
                      src={stagedMedia.thumbnailDataUrl}
                      alt={stagedMedia.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileVideo className="w-5 h-5 text-slate-500" />
                  )}
                </div>
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-white">
                  {stagedMedia.name}
                  <span className="text-slate-500 font-normal">
                    {' '}
                    · {formatTime(stagedMedia.duration)}
                  </span>
                </p>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => setStep(1)}
                  className="text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  Cambiar vídeo
                </button>
              </div>
            )}

            {/* Lo esencial, siempre visible */}
            <div className="bg-[#12151c] border border-white/[0.06] rounded-3xl p-6 sm:p-7 space-y-6">
              <label className="flex flex-col gap-2.5">
                <span className="text-xl font-bold tracking-tight text-white">
                  ¿Qué momentos quieres?
                </span>
                <input
                  type="text"
                  placeholder="Ej.: las peleas, los goles, cuando habla de precios"
                  value={config.focusKeywords ?? ''}
                  disabled={analyzing}
                  onChange={(e) => onUpdateConfig('focusKeywords', e.target.value)}
                  className="w-full bg-[#0b0d12] border border-white/[0.08] rounded-2xl px-4 py-3.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500/70"
                />
                <span className="text-xs leading-relaxed text-slate-500">
                  Opcional. Escribe palabras o temas y la app buscará esos momentos en lo que se
                  dice en el vídeo, y los elegirá primero. Si lo dejas vacío, la app elige los
                  mejores momentos por su cuenta.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-6">
                <span className="text-sm font-medium text-slate-200">Cantidad de shorts</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Menos shorts"
                    disabled={analyzing || clipCount <= 1}
                    onClick={() => onUpdateConfig('clipCount', Math.max(1, clipCount - 1))}
                    className="w-11 h-11 rounded-xl border border-white/[0.12] flex items-center justify-center text-slate-200 hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-10 text-center text-2xl font-bold font-mono-tabular text-white">
                    {clipCount}
                  </span>
                  <button
                    type="button"
                    aria-label="Más shorts"
                    disabled={analyzing || clipCount >= 20}
                    onClick={() => onUpdateConfig('clipCount', Math.min(20, clipCount + 1))}
                    className="w-11 h-11 rounded-xl border border-white/[0.12] flex items-center justify-center text-slate-200 hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Opciones avanzadas (plegadas) */}
              <div className="border-t border-white/[0.06] pt-2">
                <button
                  type="button"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="w-full flex items-center justify-between py-3 text-sm font-medium text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  <span>Opciones avanzadas</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {advancedOpen && (
                  <div className="space-y-7 pt-2 pb-2">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-xs font-semibold text-slate-200">
                          Motor de IA Local (Gratis)
                        </h2>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                          <Cpu className="w-3 h-3" />
                          <span>0 USD</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                        <button
                          type="button"
                          disabled={analyzing}
                          onClick={() => onChangeAiEngine('whisper-local')}
                          className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            appSettings.aiEngine === 'whisper-local'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          Whisper Local + Señales
                        </button>
                        <button
                          type="button"
                          disabled={analyzing}
                          onClick={() => onChangeAiEngine('acoustic-fast')}
                          className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            appSettings.aiEngine === 'acoustic-fast'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          Señales Acústicas (Rápido)
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h2 className="text-xs font-semibold text-slate-200">
                        Perfiles Comerciales (1 clic)
                      </h2>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          {
                            label: 'Podcast / Entrevista',
                            ratio: '9:16' as TargetRatio,
                            framing: 'cover' as FitMode,
                            preset: 'hormozi' as SubtitlePresetId,
                            face: true,
                          },
                          {
                            label: 'Hook Viral Rápido',
                            ratio: '9:16' as TargetRatio,
                            framing: 'cover' as FitMode,
                            preset: 'mrbeast' as SubtitlePresetId,
                            face: true,
                          },
                          {
                            label: 'Tutorial / Pantalla',
                            ratio: '9:16' as TargetRatio,
                            framing: 'blur' as FitMode,
                            preset: 'capcut' as SubtitlePresetId,
                            face: false,
                          },
                          {
                            label: 'Marca Personal / Ads',
                            ratio: '1:1' as TargetRatio,
                            framing: 'cover' as FitMode,
                            preset: 'glass' as SubtitlePresetId,
                            face: true,
                          },
                        ].map((tpl) => (
                          <button
                            key={tpl.label}
                            type="button"
                            disabled={analyzing}
                            onClick={() => {
                              onUpdateConfig('ratio', tpl.ratio);
                              onUpdateConfig('framing', tpl.framing);
                              onUpdateConfig('subtitlePreset', tpl.preset);
                              onUpdateConfig('autoFaceTrack', tpl.face);
                            }}
                            className="py-2 px-3 rounded-xl text-left text-[11px] font-medium bg-[#0b0d12]/80 text-slate-300 hover:bg-[#191f2c] hover:text-white transition-colors cursor-pointer truncate"
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      <h2 className="text-xs font-semibold text-slate-200">Formato y Encuadre</h2>
                      <div className="grid grid-cols-3 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                        {(
                          [
                            { id: '9:16', label: '9:16 Short' },
                            { id: '1:1', label: '1:1 Feed' },
                            { id: '16:9', label: '16:9 Horiz.' },
                          ] as Array<{ id: TargetRatio; label: string }>
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            disabled={analyzing}
                            onClick={() => onUpdateConfig('ratio', item.id)}
                            className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              config.ratio === item.id
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-slate-100'
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-3 gap-1 bg-[#0b0d12] p-1 rounded-xl">
                        {(
                          [
                            { id: 'cover', label: 'Llenar' },
                            { id: 'blur', label: 'Fondo Blur' },
                            { id: 'fit', label: 'Cine' },
                          ] as Array<{ id: FitMode; label: string }>
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            disabled={analyzing}
                            onClick={() => onUpdateConfig('framing', f.id)}
                            className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              config.framing === f.id
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-slate-100'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      <h2 className="text-xs font-semibold text-slate-200">Clips y Subtítulos</h2>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1.5">
                          <span className="text-[11px] text-slate-400">Duración objetivo</span>
                          <select
                            value={config.targetDuration}
                            disabled={analyzing}
                            onChange={(e) =>
                              onUpdateConfig('targetDuration', e.target.value as TargetDuration)
                            }
                            className="bg-[#0b0d12] border border-white/[0.06] rounded-xl px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                          >
                            <option value="auto">Automático</option>
                            <option value="<30s">Menos de 30s</option>
                            <option value="30-60s">30s a 60s</option>
                          </select>
                        </label>

                        <label className="flex flex-col gap-1.5">
                          <span className="text-[11px] text-slate-400">Idioma del audio</span>
                          <select
                            value={config.language}
                            disabled={analyzing}
                            onChange={(e) => onUpdateConfig('language', e.target.value)}
                            className="bg-[#0b0d12] border border-white/[0.06] rounded-xl px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                          >
                            <option value="es">Español</option>
                            <option value="en">Inglés</option>
                            <option value="pt">Portugués</option>
                            <option value="auto">Detectar automático</option>
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] text-slate-400">
                          Momentos de mayor impacto (opcional)
                        </span>
                        <div className="grid grid-cols-2 gap-3">
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="Desde · ej. 12:30"
                            value={focusStartText}
                            disabled={analyzing}
                            onChange={(e) => {
                              setFocusStartText(e.target.value);
                              onUpdateConfig('focusStartSec', parseMinuteInput(e.target.value));
                            }}
                            className="bg-[#0b0d12] border border-white/[0.06] rounded-xl px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="Hasta · ej. 15:00"
                            value={focusEndText}
                            disabled={analyzing}
                            onChange={(e) => {
                              setFocusEndText(e.target.value);
                              onUpdateConfig('focusEndSec', parseMinuteInput(e.target.value));
                            }}
                            className="bg-[#0b0d12] border border-white/[0.06] rounded-xl px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                          />
                        </div>
                        <span className="text-[10px] leading-relaxed text-slate-500">
                          Si marcas un tramo, los shorts saldrán primero de ahí. Déjalo vacío para
                          que la app elija de todo el vídeo. Formato: minutos o min:seg.
                        </span>
                      </div>

                      <label className="flex flex-col gap-1.5">
                        <span className="text-[11px] text-slate-400">
                          Plantilla inicial de subtítulos
                        </span>
                        <select
                          value={config.subtitlePreset}
                          disabled={analyzing}
                          onChange={(e) =>
                            onUpdateConfig('subtitlePreset', e.target.value as SubtitlePresetId)
                          }
                          className="bg-[#0b0d12] border border-white/[0.06] rounded-xl px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70"
                        >
                          <option value="hormozi">Hormozi (Karaoke Amarillo)</option>
                          <option value="mrbeast">MrBeast (Rebote Alto Impacto)</option>
                          <option value="capcut">CapCut (Revelado + Píldora)</option>
                          <option value="tiktok">TikTok (Caja Blanca Clásica)</option>
                          <option value="glass">Cristal (Tarjeta Translúcida)</option>
                          <option value="minimal">Minimal (Limpio)</option>
                        </select>
                      </label>

                      <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
                        <span>Incluir barra de retención</span>
                        <input
                          type="checkbox"
                          checked={config.generateProgressBar}
                          disabled={analyzing}
                          onChange={(e) => onUpdateConfig('generateProgressBar', e.target.checked)}
                          className="w-4 h-4 accent-blue-500 cursor-pointer"
                        />
                      </label>

                      <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                        <span>Seguimiento automático de rostro</span>
                        <input
                          type="checkbox"
                          checked={config.autoFaceTrack}
                          disabled={analyzing}
                          onChange={(e) => onUpdateConfig('autoFaceTrack', e.target.checked)}
                          className="w-4 h-4 accent-blue-500 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {progressBlock}
            {errorBlock}

            <div className="flex flex-col-reverse sm:flex-row gap-3">
              <button
                type="button"
                disabled={analyzing}
                onClick={() => setStep(1)}
                className="inline-flex items-center justify-center gap-2 py-3.5 px-6 rounded-2xl text-sm font-medium text-slate-200 bg-[#12151c] border border-white/[0.08] hover:bg-[#1d222e] disabled:opacity-45 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Atrás</span>
              </button>
              <button
                type="button"
                disabled={!stagedMedia || analyzing}
                onClick={onAnalyze}
                className="flex-1 inline-flex items-center justify-center gap-2 py-4 px-4 rounded-2xl text-base font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <span>{analyzing ? 'Analizando vídeo...' : 'Crear clips'}</span>
                {!analyzing && <ArrowRight className="w-5 h-5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
