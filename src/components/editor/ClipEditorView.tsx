import { useState } from 'react';
import type { EditorBag } from './editorBag';
import { ArrowLeft, Film, FileText, FolderOpen, Music, Plus, Redo2, Undo2 } from 'lucide-react';
import { computeTrackedPlacement } from '../../utils/canvasRenderer';
import { getEffectiveOutputDuration } from '../../utils/clipTiming';
import { LeftSidebar } from '../LeftSidebar';
import { ExportModal, ExportOptionsModal, ScriptModal } from '../Modals';
import { PreviewStage } from '../PreviewStage';
import { RightSidebar } from '../RightSidebar';
import { Timeline } from '../Timeline';
import type { useEditorHistory } from './useEditorHistory';
import type { useAudioCleanup } from './useAudioCleanup';
import type { useEditorMediaOps } from './useEditorMediaOps';
import type { useEditorMediaFiles } from './useEditorMediaFiles';
import type { useEditorExport } from './useEditorExport';

export type ClipEditorViewProps = EditorBag & ReturnType<typeof useEditorHistory> & ReturnType<typeof useAudioCleanup> & ReturnType<typeof useEditorMediaOps> & ReturnType<typeof useEditorMediaFiles> & ReturnType<typeof useEditorExport>;

/** Vista del editor de clips: barra superior, escenario, paneles y línea de tiempo. */
export function ClipEditorView(props: ClipEditorViewProps) {
  const { activeProject, activeTab, audioProfile, bgmInputRef, bgmName, bgmRef, canRedo, canUndo, canvasRef, cleanupAnalyzing, currentClip, currentTime, drawCurrentFrame, duration, exportCanceledRef, exportFormat, exportOptionsOpen, exportProgress, exportSignalRef, exportStatus, faceTrackProgress, faceTrackStatus, hasBgm, hasMedia, isDemo, isExporting, isPlaying, isPlayingRef, loop, mediaUrl, onBackToResults, onOpenManualClipModal, onRelinkMedia, onSelectClip, relinkInputRef, safeZone, scriptModalOpen, seekTo, selectedSubId, setActiveTab, setExportFormat, setExportOptionsOpen, setLoop, setSafeZone, setScriptModalOpen, setSelectedSubId, setSettings, setShowFaceGuide, settings, showFaceGuide, srtInputRef, subtitles, togglePlay, trackingFaces, transcribeProgress, transcribeStatus, transcribing, videoInputRef, videoRef, waveformLoading, applySubtitlePreset, dims, dimsLabel, finishExport, handleAddSub, handleBgmChange, handleClearFaceTracking, handleDeleteSub, handleDetectFillers, handleDetectSilences, handleExportSrt, handleGenerateScript, handleLoadDemo, handleMergeNextSub, handleMoveSub, handleRedo, handleRemoveBgm, handleRunAudioCleanup, handleRunFaceTracking, handleSetIn, handleSetOut, handleSplitSub, handleSrtChange, handleToggleFillerMark, handleTranscribeAudio, handleTrimEndChange, handleTrimStartChange, handleUndo, handleUpdateSub, handleVideoLoadedMetadata, loadStandaloneVideoFile, startExport, updateSetting } = props;
  // Panel único del editor: una sola columna a la derecha con dos pestañas.
  const [panelTab, setPanelTab] = useState<'subs' | 'ajustes'>('subs');
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0b0d11]">
        <video
          ref={videoRef}
          playsInline
          crossOrigin="anonymous"
          onLoadedMetadata={handleVideoLoadedMetadata}
          onSeeked={() => {
            if (!isPlayingRef.current) drawCurrentFrame();
          }}
          className="hidden"
        />
        <audio ref={bgmRef} playsInline crossOrigin="anonymous" loop className="hidden" />

        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) loadStandaloneVideoFile(f);
            e.target.value = '';
          }}
        />
        <input
          ref={relinkInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && activeProject && onRelinkMedia) {
              onRelinkMedia(activeProject.id, f);
            }
            e.target.value = '';
          }}
        />
        <input
          ref={bgmInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={handleBgmChange}
        />
        <input
          ref={srtInputRef}
          type="file"
          accept=".srt,.txt"
          className="hidden"
          onChange={handleSrtChange}
        />

        {/* Contextual Editor Sub-bar */}
        <div className="h-11 shrink-0 bg-[#10131a] border-b border-white/[0.06] px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {activeProject ? (
              <>
                <button
                  type="button"
                  onClick={onBackToResults}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Resultados</span>
                </button>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-300 truncate max-w-[180px]">
                  {activeProject.title}
                </span>
                {activeProject.clips.length > 0 && (
                  <select
                    value={currentClip?.id || ''}
                    onChange={(e) => onSelectClip(e.target.value)}
                    className="bg-[#0b0d12] border border-white/[0.07] rounded-lg px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-blue-500/70 max-w-[260px]"
                  >
                    {activeProject.clips.map((c, idx) => (
                      <option key={c.id} value={c.id}>
                        Clip #{idx + 1} · {c.title} ({c.score}/100)
                      </option>
                    ))}
                  </select>
                )}
                {onOpenManualClipModal && (
                  <button
                    type="button"
                    onClick={() => onOpenManualClipModal(activeProject.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-blue-300 bg-blue-500/12 hover:bg-blue-500/22 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Nuevo Clip</span>
                  </button>
                )}
                {!activeProject.isDemo && !hasMedia && !mediaUrl && onRelinkMedia && (
                  <button
                    type="button"
                    onClick={() => relinkInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-amber-200 bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 whitespace-nowrap cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>Re-vincular MP4</span>
                  </button>
                )}
                <span className="hidden xl:inline text-[11px] text-slate-500 whitespace-nowrap">
                  Guardado local automático
                </span>
              </>
            ) : (
              <span className="text-xs font-medium text-slate-400">
                Editor Directo ShortStudio · Sube un clip o usa el Demo
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="Deshacer (Ctrl+Z)"
              className="p-1.5 rounded-lg text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Rehacer (Ctrl+Shift+Z)"
              className="p-1.5 rounded-lg text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed mr-1.5 transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Film className="w-3.5 h-3.5 text-blue-400" />
              <span>Subir Video</span>
            </button>
            <button
              type="button"
              onClick={() => bgmInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Music className="w-3.5 h-3.5 text-emerald-400" />
              <span>Música</span>
            </button>
            <button
              type="button"
              onClick={() => srtInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" />
              <span>Importar .SRT</span>
            </button>
          </div>
        </div>

        {/* Estudio: vista previa + un solo panel a la derecha */}
        <div className="flex-1 min-h-0 flex">
          <PreviewStage
            canvasRef={canvasRef}
            ratio={settings.ratio}
            safeZone={safeZone}
            onSafeZoneChange={setSafeZone}
            faceBox={
              settings.faceTracking && settings.faceKeyframes.length > 0
                ? computeTrackedPlacement(
                    dims.width,
                    dims.height,
                    isDemo ? 1920 : videoRef.current?.videoWidth || 1080,
                    isDemo ? 1080 : videoRef.current?.videoHeight || 1920,
                    settings,
                    currentTime
                  ).faceBoxOnCanvas
                : null
            }
            faceTrackingEnabled={settings.faceTracking}
            showFaceGuide={showFaceGuide}
            onToggleFaceGuide={() => setShowFaceGuide((v) => !v)}
            hasMediaOrDemo={hasMedia || isDemo}
            isPlaying={isPlaying}
            loop={loop}
            currentTime={currentTime}
            duration={duration}
            panX={settings.panX}
            panY={settings.panY}
            onPanChange={(panX, panY) => setSettings((prev) => ({ ...prev, panX, panY }))}
            onDropFile={loadStandaloneVideoFile}
            onChooseVideo={() => videoInputRef.current?.click()}
            onLoadDemo={handleLoadDemo}
            onTogglePlay={() => togglePlay()}
            onToggleLoop={() => setLoop((l) => !l)}
            onSetIn={handleSetIn}
            onSetOut={handleSetOut}
          />

          {/* Panel único con pestañas: Subtítulos (textos) y Ajustes */}
          <div className="w-[344px] shrink-0 bg-[#12151c] border-l border-white/[0.06] flex flex-col min-h-0">
            <div
              className="flex border-b border-white/[0.06] bg-[#0e1118]"
              role="tablist"
              aria-label="Panel del editor"
            >
              {(
                [
                  { id: 'subs', label: 'Subtítulos' },
                  { id: 'ajustes', label: 'Ajustes' },
                ] as Array<{ id: 'subs' | 'ajustes'; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={panelTab === tab.id}
                  onClick={() => setPanelTab(tab.id)}
                  className={`flex-1 py-3 text-sm font-semibold transition-colors cursor-pointer ${
                    panelTab === tab.id
                      ? 'text-white bg-blue-600/15 shadow-[inset_0_-2px_0_0] shadow-blue-500'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 flex flex-col [&>aside]:w-full [&>aside]:border-l-0 [&>aside]:border-r-0 [&>aside]:flex-1">
              {panelTab === 'subs' ? (
                <RightSidebar
                  subtitles={subtitles}
                  selectedSubId={selectedSubId}
                  currentTime={currentTime}
                  duration={duration}
                  hasMediaOrDemo={hasMedia || isDemo}
                  transcribing={transcribing}
                  transcribeProgress={transcribeProgress}
                  transcribeStatus={transcribeStatus}
                  onTranscribeAudio={handleTranscribeAudio}
                  onSelectSub={setSelectedSubId}
                  onSeekTo={seekTo}
                  onAddSub={handleAddSub}
                  onOpenScriptModal={() => setScriptModalOpen(true)}
                  onExportSrt={handleExportSrt}
                  onUpdateSub={handleUpdateSub}
                  onSplitSub={handleSplitSub}
                  onMergeNextSub={handleMergeNextSub}
                  onDeleteSub={handleDeleteSub}
                />
              ) : (
                <LeftSidebar
                  activeTab={activeTab}
                  onTabChange={setActiveTab}
                  settings={settings}
                  duration={duration}
                  hasMediaOrDemo={hasMedia || isDemo}
                  hasBgm={hasBgm}
                  bgmName={bgmName}
                  trackingFaces={trackingFaces}
                  faceTrackProgress={faceTrackProgress}
                  faceTrackStatus={faceTrackStatus}
                  analyzingAudio={waveformLoading}
                  onUpdateSetting={updateSetting}
                  onApplySubtitlePreset={applySubtitlePreset}
                  onTrimStartChange={handleTrimStartChange}
                  onTrimEndChange={handleTrimEndChange}
                  onDetectSilences={handleDetectSilences}
                  onRunAudioCleanup={handleRunAudioCleanup}
                  cleanupAnalyzing={cleanupAnalyzing}
                  onDetectFillers={handleDetectFillers}
                  onToggleFillerMark={handleToggleFillerMark}
                  onResetFraming={() =>
                    setSettings((prev) => ({ ...prev, zoom: 100, panX: 0, panY: 0 }))
                  }
                  onResetColor={() =>
                    setSettings((prev) => ({ ...prev, bright: 100, contrast: 100, sat: 100 }))
                  }
                  onRemoveBgm={handleRemoveBgm}
                  onRunFaceTracking={handleRunFaceTracking}
                  onClearFaceTracking={handleClearFaceTracking}
                />
              )}
            </div>
          </div>
        </div>

        <Timeline
          duration={duration}
          currentTime={currentTime}
          trimStart={settings.trimStart}
          trimEnd={settings.trimEnd}
          speed={settings.speed}
          hasBgm={hasBgm}
          bgmName={bgmName}
          subtitles={subtitles}
          selectedSubId={selectedSubId}
          audioPeaks={audioProfile?.peaks}
          waveformLoading={waveformLoading}
          silenceCutEnabled={settings.silenceCutEnabled}
          speechSegments={settings.speechSegments}
          onSeek={seekTo}
          onSelectSub={setSelectedSubId}
          onMoveSub={handleMoveSub}
          onTrimStartChange={handleTrimStartChange}
          onTrimEndChange={handleTrimEndChange}
        />

        <ExportOptionsModal
          open={exportOptionsOpen}
          dimensionsLabel={dimsLabel}
          durationSec={getEffectiveOutputDuration(settings)}
          hasWatermark={Boolean(settings.watermarkEnabled && settings.watermarkText?.trim())}
          selectedFormat={exportFormat}
          onSelectFormat={setExportFormat}
          onClose={() => setExportOptionsOpen(false)}
          onStartExport={(fmt) => startExport(fmt)}
        />

        <ExportModal
          open={isExporting}
          progress={exportProgress}
          statusText={exportStatus}
          dimensionsLabel={dimsLabel}
          onCancel={() => {
            exportSignalRef.current.canceled = true;
            exportCanceledRef.current = true;
            finishExport();
          }}
        />

        <ScriptModal
          open={scriptModalOpen}
          onClose={() => setScriptModalOpen(false)}
          onGenerate={handleGenerateScript}
        />
      </div>
    );
}
