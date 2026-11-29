import { useCallback } from 'react';
import { getCanvasDimensions } from '../../types/editor';
import { computeFinishSfxTimes, computeFinishZoomMoments } from '../../utils/finishClip';
import { exportClipOffline, exportClipWithFfmpeg, transcodeVideoViaMediaJob } from '../../utils/offlineExporter';
import { formatTime } from '../../utils/srt';
import { ExportFormatOption } from '../Modals';
import type { EditorBag } from './editorBag';

function getSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const types = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}


/** Exportación del clip: render offline/canvas, FFmpeg del servidor y flujo de opciones. */
export function useEditorExport(bag: EditorBag) {
  const { activeProject, audioCtxRef, audioDestRef, bgmFileRef, bgmRef, bgmUrlRef, canvasRef, currentTime, demoTimeRef, drawCurrentFrame, duration, exportCanceledRef, exportFormat, exportSignalRef, exportWatchdogRef, getCurrentPlayTime, hasBgm, hasBgmRef, hasMediaRef, initAudio, isDemo, isDemoRef, isExportingRef, mediaRecorderRef, mediaUrl, onNotify, setExportOptionsOpen, setExportProgress, setExportStatus, setIsExporting, settings, settingsRef, speakerGainRef, standaloneFileRef, subtitles, subtitlesRef, togglePlay, videoRef } = bag;

    const cleanupAfterExport = useCallback(() => {
      if (exportWatchdogRef.current) {
        window.clearInterval(exportWatchdogRef.current);
        exportWatchdogRef.current = null;
      }
      setIsExporting(false);
      isExportingRef.current = false;
      if (speakerGainRef.current && audioCtxRef.current) {
        speakerGainRef.current.gain.setValueAtTime(1, audioCtxRef.current.currentTime);
      }
      drawCurrentFrame();
    }, [drawCurrentFrame]);

    const finishExport = useCallback(() => {
      if (exportWatchdogRef.current) {
        window.clearInterval(exportWatchdogRef.current);
        exportWatchdogRef.current = null;
      }
      if (!isDemoRef.current && videoRef.current) videoRef.current.pause();
      if (hasBgmRef.current && bgmRef.current) bgmRef.current.pause();

      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== 'inactive') {
        mr.stop();
      } else {
        cleanupAfterExport();
      }
    }, [cleanupAfterExport]);

    const dims = getCanvasDimensions(settings.ratio);
    const dimsLabel = `${dims.width}×${dims.height}`;

    const startExport = useCallback(
      async (formatChoice: ExportFormatOption = exportFormat) => {
        if (!hasMediaRef.current && !isDemoRef.current) {
          onNotify('Carga un video o el Clip Demo antes de exportar');
          return;
        }
        if (isExportingRef.current) return;

        const downloadBlob = (blob: Blob, ext: string) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `KellyClipAi_${Date.now()}.${ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        };

        setExportOptionsOpen(false);
        togglePlay(false);

        const currentDims = getCanvasDimensions(settingsRef.current.ratio);
        const resLabel = `${currentDims.width}×${currentDims.height}`;

        const signal = { canceled: false };
        exportSignalRef.current = signal;
        exportCanceledRef.current = false;
        setIsExporting(true);
        isExportingRef.current = true;
        setExportProgress(0);
        setExportStatus(`Preparando renderizado exacto ${resLabel} (30fps)...`);

        // N4 — «Terminar mi clip»: si está activo, los momentos de zoom y
        // los instantes de efecto se calculan sobre una COPIA de los
        // ajustes; el proyecto original no se modifica.
        const baseSettings = settingsRef.current;
        const exportSettings = baseSettings.finishClipEnabled
          ? {
              ...baseSettings,
              finishZoomMoments: computeFinishZoomMoments(
                baseSettings,
                subtitlesRef.current
              ),
              finishSfxTimes: computeFinishSfxTimes(baseSettings),
            }
          : baseSettings;

        // Ultra-fast native FFmpeg backend path (zero browser frame-by-frame decode/seek)
        if (formatChoice === 'ffmpeg-fast') {
          const ffmpegResult = await exportClipWithFfmpeg({
            source: standaloneFileRef.current || mediaUrl,
            mediaBlobId: standaloneFileRef.current ? null : activeProject?.mediaBlobId ?? null,
            isDemo: isDemoRef.current,
            bgmUrl: bgmUrlRef.current,
            bgmBlob: bgmFileRef.current,
            hasBgm: hasBgmRef.current,
            settings: exportSettings,
            subtitles: subtitlesRef.current,
            signal,
            onProgress: (pct, msg) => {
              setExportProgress(pct);
              setExportStatus(msg);
            },
          });

          if (ffmpegResult.ok) {
            downloadBlob(ffmpegResult.blob, 'mp4');
            onNotify('Short exportado ultra-rápido con FFmpeg (.MP4)');
            cleanupAfterExport();
            return;
          }

          if (ffmpegResult.canceled) {
            onNotify('Exportación cancelada');
            cleanupAfterExport();
            return;
          }
          // Fall through to WebCodecs offline MP4 if FFmpeg isn't applicable (e.g. Demo or watermark)
        }

        // Primary deterministic offline path for MP4 (0ms A/V & subtitle drift, locked 30.000 fps)
        if (formatChoice === 'mp4-h264' || formatChoice === 'ffmpeg-fast') {
          const offlineResult = await exportClipOffline({
            source: standaloneFileRef.current || mediaUrl,
            isDemo: isDemoRef.current,
            bgmUrl: bgmUrlRef.current,
            hasBgm: hasBgmRef.current,
            settings: settingsRef.current,
            subtitles: subtitlesRef.current,
            signal,
            onProgress: (pct, msg) => {
              setExportProgress(pct);
              setExportStatus(msg);
            },
          });

          if (offlineResult.ok) {
            downloadBlob(offlineResult.blob, 'mp4');
            onNotify('Short exportado en .MP4 Universal (30fps exacto y sincronizado)');
            cleanupAfterExport();
            return;
          }

          if (offlineResult.canceled) {
            onNotify('Exportación cancelada');
            cleanupAfterExport();
            return;
          }
          // Otherwise fall through gracefully to synchronized MediaRecorder + CFR FFmpeg transcode
        }

        // Fallback / WebM instant path: synchronized MediaRecorder
        const mimeType = getSupportedMimeType();
        if (!mimeType || !canvasRef.current) {
          onNotify('Tu navegador no soporta exportación de video. Usa Chrome o Edge.');
          cleanupAfterExport();
          return;
        }

        initAudio();
        setExportStatus(`Renderizando en ${resLabel} (30fps)... No minimices esta pestaña.`);

        if (speakerGainRef.current && audioCtxRef.current) {
          speakerGainRef.current.gain.setValueAtTime(0, audioCtxRef.current.currentTime);
        }

        const canvasStream = canvasRef.current.captureStream(30);
        const audioTracks = audioDestRef.current ? audioDestRef.current.stream.getAudioTracks() : [];
        const combinedStream = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);

        const chunks: BlobPart[] = [];
        const recorder = new MediaRecorder(combinedStream, {
          mimeType,
          videoBitsPerSecond: 5_000_000,
        });
        mediaRecorderRef.current = recorder;

        let rvfcId = 0;
        let demoRafId = 0;

        const stopSyncLoops = () => {
          if (demoRafId) {
            cancelAnimationFrame(demoRafId);
            demoRafId = 0;
          }
          const v = videoRef.current as
            | (HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void })
            | null;
          if (rvfcId && v && typeof v.cancelVideoFrameCallback === 'function') {
            v.cancelVideoFrameCallback(rvfcId);
            rvfcId = 0;
          }
        };

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = async () => {
          stopSyncLoops();
          if (!exportCanceledRef.current && chunks.length > 0) {
            const rawExt = mimeType.includes('mp4') ? 'mp4' : 'webm';
            const rawBlob = new Blob(chunks, { type: mimeType });

            if (formatChoice === 'mp4-h264' || formatChoice === 'ffmpeg-fast') {
              setExportProgress(92);
              setExportStatus('Sincronizando y convirtiendo a MP4 Universal (30fps CFR)...');
              try {
                const mp4Blob = await transcodeVideoViaMediaJob(rawBlob);
                if (mp4Blob.size > 0) {
                  downloadBlob(mp4Blob, 'mp4');
                  onNotify('Short exportado en .MP4 Universal (H.264)');
                } else {
                  downloadBlob(rawBlob, rawExt);
                  onNotify(`Short exportado en .${rawExt.toUpperCase()}`);
                }
              } catch {
                downloadBlob(rawBlob, rawExt);
                onNotify(`Transcodificación omitida; descargado en .${rawExt.toUpperCase()}`);
              }
            } else {
              downloadBlob(rawBlob, rawExt);
              onNotify(`Short exportado en .${rawExt.toUpperCase()}`);
            }
          } else if (exportCanceledRef.current) {
            onNotify('Exportación cancelada');
          }
          cleanupAfterExport();
        };

        const s = settingsRef.current;
        const segDur = Math.max(0.1, s.trimEnd - s.trimStart);

        if (isDemoRef.current) {
          demoTimeRef.current = s.trimStart;
        } else if (videoRef.current) {
          videoRef.current.currentTime = s.trimStart;
          videoRef.current.playbackRate = s.speed;
        }
        if (hasBgmRef.current && bgmRef.current && bgmRef.current.duration) {
          bgmRef.current.currentTime = 0;
        }

        const startProgressWatchdog = () => {
          let lastTs = performance.now();
          exportWatchdogRef.current = window.setInterval(() => {
            if (!isExportingRef.current || exportCanceledRef.current) return;
            const now = performance.now();
            const dt = (now - lastTs) / 1000;
            lastTs = now;

            if (isDemoRef.current) {
              demoTimeRef.current += dt * settingsRef.current.speed;
            }

            const cur = getCurrentPlayTime();
            const elapsed = Math.max(0, cur - s.trimStart);
            const maxRenderPct =
              formatChoice === 'mp4-h264' || formatChoice === 'ffmpeg-fast' ? 90 : 99;
            const pct = Math.min(maxRenderPct, Math.max(0, (elapsed / segDur) * maxRenderPct));
            setExportProgress(pct);
            setExportStatus(
              `Renderizando ${resLabel} · ${pct.toFixed(0)}% (${formatTime(elapsed)} / ${formatTime(segDur)})`
            );

            if (cur >= s.trimEnd || (!isDemoRef.current && videoRef.current?.ended)) {
              setExportProgress(maxRenderPct);
              stopSyncLoops();
              finishExport();
            }
          }, 40);
        };

        const beginRecording = () => {
          if (exportCanceledRef.current) return;

          if (isDemoRef.current) {
            drawCurrentFrame(demoTimeRef.current);
            recorder.start(250);
            if (hasBgmRef.current && bgmRef.current) bgmRef.current.play().catch(() => {});
            const demoPump = () => {
              if (!isExportingRef.current || exportCanceledRef.current) return;
              drawCurrentFrame(demoTimeRef.current);
              demoRafId = requestAnimationFrame(demoPump);
            };
            demoRafId = requestAnimationFrame(demoPump);
            startProgressWatchdog();
            return;
          }

          const v = videoRef.current as HTMLVideoElement & {
            requestVideoFrameCallback?: (
              cb: (now: number, meta: { mediaTime?: number }) => void
            ) => number;
          };
          if (!v) return;

          let recorderStarted = false;
          const startRecorderOnce = () => {
            if (recorderStarted || exportCanceledRef.current) return;
            recorderStarted = true;
            recorder.start(250);
            startProgressWatchdog();
          };

          if (typeof v.requestVideoFrameCallback === 'function') {
            const onFrame = (_now: number, meta: { mediaTime?: number }) => {
              if (!isExportingRef.current || exportCanceledRef.current) return;
              drawCurrentFrame(meta.mediaTime ?? v.currentTime);
              startRecorderOnce();
              rvfcId = v.requestVideoFrameCallback!(onFrame);
            };
            rvfcId = v.requestVideoFrameCallback(onFrame);
          } else {
            const fallbackPump = () => {
              if (!isExportingRef.current || exportCanceledRef.current) return;
              drawCurrentFrame(v.currentTime);
              demoRafId = requestAnimationFrame(fallbackPump);
            };
            demoRafId = requestAnimationFrame(fallbackPump);
          }

          v.play()
            .then(() => {
              if (hasBgmRef.current && bgmRef.current) bgmRef.current.play().catch(() => {});
              if (typeof v.requestVideoFrameCallback !== 'function') {
                drawCurrentFrame(v.currentTime);
                startRecorderOnce();
              }
            })
            .catch(() => {
              drawCurrentFrame(v.currentTime);
              startRecorderOnce();
            });
        };

        if (isDemoRef.current) {
          beginRecording();
        } else if (videoRef.current) {
          const v = videoRef.current;
          let started = false;
          const safeStart = () => {
            if (started) return;
            started = true;
            v.removeEventListener('seeked', safeStart);
            beginRecording();
          };
          if (!v.seeking && Math.abs(v.currentTime - s.trimStart) < 0.05 && v.readyState >= 2) {
            safeStart();
          } else {
            v.addEventListener('seeked', safeStart);
            window.setTimeout(safeStart, 450);
          }
        }
      },
      [
        cleanupAfterExport,
        drawCurrentFrame,
        exportFormat,
        finishExport,
        getCurrentPlayTime,
        initAudio,
        mediaUrl,
        onNotify,
        togglePlay,
      ]
    );

    const openExportFlow = useCallback(() => {
      if (!hasMediaRef.current && !isDemoRef.current) {
        onNotify('Carga un video o el Clip Demo antes de exportar');
        return;
      }
      if (isExportingRef.current) return;
      setExportOptionsOpen(true);
    }, [onNotify]);

  return { cleanupAfterExport, finishExport, dims, dimsLabel, startExport, openExportFlow };
}
