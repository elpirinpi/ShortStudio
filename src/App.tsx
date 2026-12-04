import { useEffect, useMemo, useRef } from 'react';
import { Clock3, LogOut } from 'lucide-react';
import { ClipEditorHandle, ClipEditorWorkspace } from './components/ClipEditorWorkspace';
import { CreatePage } from './components/CreatePage';
import { LoginScreen } from './components/LoginScreen';
import { BatchExportModal } from './components/Modals';
import { ManualClipModal } from './components/ManualClipModal';
import { ProjectsPage } from './components/ProjectsPage';
import { RecordModal } from './components/RecordModal';
import { ResultsPage } from './components/ResultsPage';
import { SchedulerPage } from './components/SchedulerPage';
import { SettingsPage } from './components/SettingsPage';
import { TopNav } from './components/TopNav';
import { UpdateBanner } from './components/UpdateBanner';
import { YouTubeImportModal } from './components/YouTubeImportModal';
import { LeftRail } from './components/LeftRail';
import { generateConnectorToken, probeWindowsConnector } from './utils/windowsConnector';
import { groqConfigFromSettings } from './utils/groqConfig';

import { useProjectStore } from './stores/projectStore';
import { useUiStore } from './stores/uiStore';
import { useExportStore } from './stores/exportStore';
import { useAuthStore } from './stores/authStore';
import { useDesktopUpdates } from './hooks/useDesktopUpdates';
import { useAuthSession } from './hooks/useAuthSession';
import { useStudioBootstrap } from './hooks/useStudioBootstrap';
import { useMediaImport } from './hooks/useMediaImport';
import { useCreateFlow } from './hooks/useCreateFlow';
import { useProjectActions } from './hooks/useProjectActions';
import { useBatchExport } from './hooks/useBatchExport';
import { useClipEditing } from './hooks/useClipEditing';
import { useSettingsActions } from './hooks/useSettingsActions';
import { useScheduler } from './hooks/useScheduler';
import { useActiveProjectMedia } from './hooks/useActiveProjectMedia';

export default function App() {
  const activeView = useUiStore((s) => s.activeView);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const projects = useProjectStore((s) => s.projects);
  const scheduledPosts = useProjectStore((s) => s.scheduledPosts);
  const appSettings = useProjectStore((s) => s.appSettings);
  const projectConfig = useProjectStore((s) => s.projectConfig);

  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const activeClipId = useProjectStore((s) => s.activeClipId);
  const setActiveClipId = useProjectStore((s) => s.setActiveClipId);
  const activeMediaUrl = useProjectStore((s) => s.activeMediaUrl);

  const stagedMedia = useProjectStore((s) => s.stagedMedia);
  const analyzing = useProjectStore((s) => s.analyzing);
  const analysisProgress = useProjectStore((s) => s.analysisProgress);
  const analysisStep = useProjectStore((s) => s.analysisStep);
  const createError = useProjectStore((s) => s.createError);
  const retranscribing = useUiStore((s) => s.retranscribing);
  const retranscribeStatus = useUiStore((s) => s.retranscribeStatus);

  const recordModalOpen = useUiStore((s) => s.recordModalOpen);
  const setRecordModalOpen = useUiStore((s) => s.setRecordModalOpen);
  const manualClipProjectId = useUiStore((s) => s.manualClipProjectId);
  const setManualClipProjectId = useUiStore((s) => s.setManualClipProjectId);
  const manualCreating = useUiStore((s) => s.manualCreating);
  const manualProgressPct = useUiStore((s) => s.manualProgressPct);
  const manualProgressLabel = useUiStore((s) => s.manualProgressLabel);
  const manualModalError = useUiStore((s) => s.manualModalError);
  const setManualModalError = useUiStore((s) => s.setManualModalError);
  const batchExportProjectId = useExportStore((s) => s.batchExportProjectId);
  const setBatchExportProjectId = useExportStore((s) => s.setBatchExportProjectId);
  const batchExporting = useExportStore((s) => s.batchExporting);
  const batchProgress = useExportStore((s) => s.batchProgress);
  const setBatchProgress = useExportStore((s) => s.setBatchProgress);
  const batchSummary = useExportStore((s) => s.batchSummary);
  const setBatchSummary = useExportStore((s) => s.setBatchSummary);
  const compactingClipId = useExportStore((s) => s.compactingClipId);
  const ytBlockedInfo = useUiStore((s) => s.ytBlockedInfo);
  const setYtBlockedInfo = useUiStore((s) => s.setYtBlockedInfo);
  const connectorStatus = useUiStore((s) => s.connectorStatus);
  const setConnectorStatus = useUiStore((s) => s.setConnectorStatus);
  const connectorDownloading = useUiStore((s) => s.connectorDownloading);
  const connectorProgressPercent = useUiStore((s) => s.connectorProgressPercent);
  const connectorProgressLabel = useUiStore((s) => s.connectorProgressLabel);
  const connectorModalError = useUiStore((s) => s.connectorModalError);
  const setConnectorModalError = useUiStore((s) => s.setConnectorModalError);
  const urlStatusText = useUiStore((s) => s.urlStatusText);
  const urlProgressPercent = useUiStore((s) => s.urlProgressPercent);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);
  const schedulerTarget = useUiStore((s) => s.schedulerTarget);

  const editorExportState = useExportStore((s) => s.editorExportState);
  const setEditorExportState = useExportStore((s) => s.setEditorExportState);
  const editorRef = useRef<ClipEditorHandle | null>(null);

  const toastMsg = useUiStore((s) => s.toastMsg);
  const notify = useUiStore((s) => s.notify);

  const authSession = useAuthStore((s) => s.authSession);
  const authLoading = useAuthStore((s) => s.authLoading);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const cloudSyncStatus = useAuthStore((s) => s.cloudSyncStatus);
  const cloudSyncDetail = useAuthStore((s) => s.cloudSyncDetail);
  const desktopUpdateState = useUiStore((s) => s.desktopUpdateState);

  const {
    handleCheckForUpdates,
    handleDownloadUpdate,
    handleInstallUpdate,
    handleOpenInstallerFolder,
    handleOpenReleasePage,
  } = useDesktopUpdates(notify);

  const { handleSignOut } = useAuthSession(notify);

  // Arranque: aprobacion de cuenta, carga local y sincronizacion con la nube.
  useStudioBootstrap();

  const connectorToken = useMemo(
    () => appSettings.localConnectorToken || generateConnectorToken(),
    [appSettings.localConnectorToken],
  );

  const isDesktopApp = Boolean(window.shortStudioDesktop?.isDesktop);

  useEffect(() => {
    if (isDesktopApp || activeView !== 'create' || !appSettings.localConnectorToken) return;
    let canceled = false;
    const probe = async () => {
      const status = await probeWindowsConnector(appSettings.localConnectorToken || '');
      if (!canceled) setConnectorStatus(status);
    };
    probe();
    const timer = window.setInterval(probe, 5000);
    return () => {
      canceled = true;
      window.clearInterval(timer);
    };
  }, [activeView, appSettings.localConnectorToken, isDesktopApp]);

  const { activeProject } = useActiveProjectMedia();

  const {
    handleSelectFile,
    handleImportUrl,
    handleCancelImportUrl,
    handleDownloadBlockedWithConnector,
    handleDownloadLauncher,
  } = useMediaImport({ connectorToken });

  const {
    handleSaveStagedToPc,
    handleUpdateConfig,
    handleChangeAiEngine,
    handleUpdateAppSettings,
    handleClearAllData,
  } = useSettingsActions();
  const {
    handleAnalyze,
    handleStartManualClips,
    handleOpenManualClipModal,
    handleCreateManualClip,
  } = useCreateFlow();

  const {
    handleDeleteClip,
    handleRunDemoProject,
    handleOpenResults,
    handleRetranscribeProject,
    handleRelinkProjectMedia,
    handleOpenEditor,
    handleDeleteProject,
    handleRenameProject,
    handleDuplicateProject,
    handleRenameClip,
    handleSaveClipEdits,
  } = useProjectActions();

  const { handleOpenBatchExport, handleCancelBatchExport, handleStartBatchExport } =
    useBatchExport();

  const { handleToggleClipSilenceCut } = useClipEditing();

  const { handleScheduleClip, handleCreatePost, handleUpdatePostStatus, handleDeletePost } =
    useScheduler();

  if (authLoading) {
    return (
      <div className="h-screen w-screen bg-[#0b0d12] text-slate-300 flex items-center justify-center text-xs">
        Verificando sesión...
      </div>
    );
  }

  if (!authSession) {
    return (
      <div className="min-h-screen w-screen flex flex-col bg-[#0b0d12]">
        <UpdateBanner
          updateState={desktopUpdateState}
          onDownload={handleDownloadUpdate}
          onInstall={handleInstallUpdate}
          onOpenFolder={handleOpenInstallerFolder}
          onOpenRelease={handleOpenReleasePage}
        />
        <div className="flex-1 flex flex-col">
          <LoginScreen />
        </div>
      </div>
    );
  }

  if (approvalStatus === 'checking') {
    return (
      <div className="h-screen w-screen bg-[#0b0d12] text-slate-300 flex items-center justify-center text-xs">
        Verificando aprobación de la cuenta...
      </div>
    );
  }

  if (approvalStatus === 'pending') {
    return (
      <div className="min-h-screen w-screen bg-[#0b0d12] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#12151c] border border-white/[0.07] rounded-2xl p-7 sm:p-9 shadow-2xl space-y-5 text-center">
          <div className="flex flex-col items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/12 flex items-center justify-center">
              <Clock3 className="w-5 h-5 text-amber-400" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Cuenta pendiente de aprobación
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Tu cuenta
            {authSession.user.email ? (
              <>
                {' '}
                (<span className="text-slate-200">{authSession.user.email}</span>)
              </>
            ) : (
              ''
            )}{' '}
            todavía no ha sido aprobada, por lo que aún no puedes acceder a KellyClipAi Studio. El
            acceso es controlado: cada cuenta necesita la aprobación de la administración. Cuando tu
            cuenta sea aprobada, podrás entrar con el mismo correo y contraseña.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#0b0d12] text-slate-100">
      <LeftRail
        activeView={activeView}
        onNavigate={setActiveView}
        projectsCount={projects.length}
        scheduledCount={scheduledPosts.length}
        hasActiveProject={Boolean(activeProject)}
      />
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <UpdateBanner
          updateState={desktopUpdateState}
          onDownload={handleDownloadUpdate}
          onInstall={handleInstallUpdate}
          onOpenFolder={handleOpenInstallerFolder}
          onOpenRelease={handleOpenReleasePage}
        />
        <TopNav
          activeView={activeView}
          onNewProject={() => setActiveView('create')}
          onExportFromHeader={() => editorRef.current?.triggerExport()}
          isExporting={editorExportState.isExporting}
          canExport={editorExportState.canExport}
          userEmail={authSession.user.email ?? null}
          onSignOut={handleSignOut}
        />

        {activeView === 'create' && (
          <CreatePage
            stagedMedia={stagedMedia}
            config={projectConfig}
            appSettings={appSettings}
            analyzing={analyzing}
            analysisProgress={analysisProgress}
            analysisStep={analysisStep}
            errorMsg={createError}
            connectorStatus={connectorStatus}
            urlStatusText={urlStatusText}
            urlProgressPercent={urlProgressPercent}
            onSelectFile={handleSelectFile}
            onOpenRecorder={() => setRecordModalOpen(true)}
            onImportUrl={handleImportUrl}
            onCancelImportUrl={handleCancelImportUrl}
            onDownloadConnectorLauncher={handleDownloadLauncher}
            onSaveStagedToPc={handleSaveStagedToPc}
            onUpdateConfig={handleUpdateConfig}
            onChangeAiEngine={handleChangeAiEngine}
            onAnalyze={handleAnalyze}
            onStartManualClips={handleStartManualClips}
            onRunDemoProject={handleRunDemoProject}
          />
        )}

        {activeView === 'projects' && (
          <ProjectsPage
            projects={projects}
            onOpenResults={handleOpenResults}
            onOpenEditor={handleOpenEditor}
            onRenameProject={handleRenameProject}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onNewProject={() => setActiveView('create')}
          />
        )}

        {activeView === 'results' && (
          <ResultsPage
            project={activeProject}
            mediaUrl={activeMediaUrl}
            retranscribing={retranscribing}
            retranscribeStatus={retranscribeStatus}
            compactingClipId={compactingClipId}
            onRetranscribeProject={handleRetranscribeProject}
            onOpenManualClipModal={handleOpenManualClipModal}
            onOpenBatchExport={handleOpenBatchExport}
            onToggleClipSilenceCut={handleToggleClipSilenceCut}
            onRelinkMedia={handleRelinkProjectMedia}
            onRenameClip={handleRenameClip}
            onDeleteClip={handleDeleteClip}
            onEditClipInStudio={handleOpenEditor}
            onScheduleClip={handleScheduleClip}
            onBackToProjects={() => setActiveView('projects')}
            onNewProject={() => setActiveView('create')}
          />
        )}

        {activeView === 'editor' && (
          <ClipEditorWorkspace
            ref={editorRef}
            activeProject={activeProject}
            activeClipId={activeClipId}
            mediaUrl={activeMediaUrl}
            whisperModel={appSettings.whisperModel}
            groq={groqConfigFromSettings(appSettings)}
            onSelectClip={(cid) => setActiveClipId(cid)}
            onOpenManualClipModal={handleOpenManualClipModal}
            onRelinkMedia={handleRelinkProjectMedia}
            onSaveClipEdits={handleSaveClipEdits}
            onBackToResults={() => setActiveView(activeProject ? 'results' : 'projects')}
            onNotify={notify}
            onExportStateChange={setEditorExportState}
          />
        )}

        {activeView === 'scheduler' && (
          <SchedulerPage
            key={`${schedulerTarget?.projectId || 'none'}-${schedulerTarget?.clipId || 'none'}`}
            projects={projects}
            posts={scheduledPosts}
            initialProjectId={schedulerTarget?.projectId || activeProjectId}
            initialClipId={schedulerTarget?.clipId || activeClipId}
            onCreatePost={handleCreatePost}
            onUpdatePostStatus={handleUpdatePostStatus}
            onDeletePost={handleDeletePost}
            onOpenClipInEditor={handleOpenEditor}
            onNotify={notify}
          />
        )}

        {activeView === 'settings' && (
          <SettingsPage
            settings={appSettings}
            projectsCount={projects.length}
            userEmail={authSession.user.email ?? null}
            cloudSyncStatus={cloudSyncStatus}
            cloudSyncDetail={cloudSyncDetail}
            onSignOut={handleSignOut}
            desktopUpdateState={desktopUpdateState}
            onCheckForUpdates={handleCheckForUpdates}
            onDownloadUpdate={handleDownloadUpdate}
            onInstallUpdate={handleInstallUpdate}
            onOpenUpdateFolder={handleOpenInstallerFolder}
            onOpenReleasePage={handleOpenReleasePage}
            onUpdateSettings={handleUpdateAppSettings}
            onClearAllData={handleClearAllData}
          />
        )}

        <RecordModal
          open={recordModalOpen}
          onClose={() => setRecordModalOpen(false)}
          onSaveRecording={(file) => {
            handleSelectFile(file);
            setActiveView('create');
          }}
        />

        <ManualClipModal
          open={Boolean(manualClipProjectId)}
          project={projects.find((p) => p.id === manualClipProjectId) || null}
          mediaUrl={manualClipProjectId === activeProjectId ? activeMediaUrl : null}
          creating={manualCreating}
          progressPercent={manualProgressPct}
          progressLabel={manualProgressLabel}
          errorMsg={manualModalError}
          onClose={() => {
            if (!manualCreating) {
              setManualClipProjectId(null);
              setManualModalError('');
            }
          }}
          onCreateClip={handleCreateManualClip}
        />

        {(() => {
          const batchProj = projects.find((p) => p.id === batchExportProjectId) || null;
          return (
            <BatchExportModal
              open={Boolean(batchExportProjectId && batchProj)}
              projectTitle={batchProj?.title || ''}
              clips={batchProj?.clips || []}
              isDesktop={isDesktopApp}
              isDemo={Boolean(batchProj?.isDemo)}
              hasMedia={Boolean(
                batchProj &&
                (batchProj.mediaBlobId || (batchProj.id === activeProjectId && activeMediaUrl)),
              )}
              exporting={batchExporting}
              progress={batchProgress}
              summary={batchSummary}
              onClose={() => {
                if (!batchExporting) {
                  setBatchExportProjectId(null);
                  setBatchProgress(null);
                  setBatchSummary(null);
                }
              }}
              onStartBatch={handleStartBatchExport}
              onCancelBatch={handleCancelBatchExport}
            />
          );
        })()}

        <YouTubeImportModal
          info={ytBlockedInfo}
          connectorToken={connectorToken}
          connectorStatus={connectorStatus}
          downloading={connectorDownloading}
          progressPercent={connectorProgressPercent}
          progressLabel={connectorProgressLabel}
          errorMsg={connectorModalError}
          onClose={() => {
            setYtBlockedInfo(null);
            setConnectorModalError('');
          }}
          onConnectorStatusChange={setConnectorStatus}
          onDownloadLauncher={handleDownloadLauncher}
          onDownloadViaConnector={handleDownloadBlockedWithConnector}
          onPickLocalFile={() => quickFileInputRef.current?.click()}
        />

        <input
          ref={quickFileInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleSelectFile(file);
            e.target.value = '';
          }}
        />

        <footer className="h-7 shrink-0 bg-[#0b0d12] border-t border-white/[0.06] px-6 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            KellyClipAi Studio · Desarrollado por{' '}
            <span className="text-slate-300 font-medium">Kelly Benjamin De La Cruz</span>
          </span>
          <span className="hidden sm:inline">
            {authSession.user.email
              ? `Cuenta: ${authSession.user.email}`
              : 'Sesión Supabase activa'}
          </span>
        </footer>

        {toastMsg && (
          <div className="fixed bottom-10 left-1/2 -translate-x-1/2 bg-[#161b24] border border-blue-500/30 text-slate-100 px-4 py-2 rounded-xl text-xs font-medium shadow-2xl z-50 pointer-events-none">
            {toastMsg}
          </div>
        )}
      </div>
    </div>
  );
}
