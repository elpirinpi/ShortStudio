import { useCallback, useEffect, useRef } from 'react';
import { DEFAULT_SETTINGS, EditorSettings } from '../../types/editor';
import { renderEditorFrame } from '../../utils/canvasRenderer';
import { getEffectiveSpeechSegments, sourceTimeToOutputTime } from '../../utils/clipTiming';
import type { EditorBagCore } from './editorBag';

/** Reproducción del editor: dibujo del fotograma, mezcla de audio WebAudio, seek y play/pausa. */
export function useEditorPlayback(bag: EditorBagCore) {
  const { activeClipId, activeProject, audioCtxRef, audioDestRef, bgmGainRef, bgmRef, blurCanvasRef, blurCtxRef, boundProjectSrcRef, canvasRef, currentClip, currentTime, demoTimeRef, duration, durationRef, hasBgm, hasBgmRef, hasMedia, hasMediaRef, hydratedKeyRef, isDemo, isDemoRef, isExporting, isExportingRef, isPlaying, isPlayingRef, lastDrawnVideoTimeRef, lastFrameTsRef, lastUiTimeUpdateRef, loop, loopRef, mediaUrl, onNotify, onSaveClipEdits, pendingClipSeekRef, rawFaceKeyframesRef, resetTrimOnLoadRef, setCurrentTime, setDuration, setHasMedia, setIsDemo, setIsPlaying, setSelectedSubId, setSettings, setSubtitles, settings, settingsRef, skipNextAutosaveRef, speakerGainRef, subtitles, subtitlesRef, videoGainRef, videoRef } = bag;

    const getBlurResources = useCallback(() => {
      if (!blurCanvasRef.current) {
        const bc = document.createElement('canvas');
        bc.width = 135;
        bc.height = 240;
        blurCanvasRef.current = bc;
        blurCtxRef.current = bc.getContext('2d', { alpha: false });
      }
      return {
        blurCanvas: blurCanvasRef.current,
        blurCtx: blurCtxRef.current,
      };
    }, []);

    const drawCurrentFrame = useCallback(
      (explicitTime?: number) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d', { alpha: false });
        const { blurCanvas, blurCtx } = getBlurResources();
        if (!ctx || !blurCtx) return;

        const t =
          explicitTime !== undefined
            ? explicitTime
            : isDemoRef.current
            ? demoTimeRef.current
            : videoRef.current?.currentTime || 0;

        renderEditorFrame({
          ctx,
          blurCanvas,
          blurCtx,
          video: videoRef.current,
          hasMedia: hasMediaRef.current,
          isDemo: isDemoRef.current,
          currentTime: t,
          settings: settingsRef.current,
          subtitles: subtitlesRef.current,
        });
      },
      [getBlurResources]
    );

    const applyAudioVolumes = useCallback((volVideo: number, volBgm: number, bgmActive: boolean) => {
      const audioCtx = audioCtxRef.current;
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      if (videoGainRef.current) {
        videoGainRef.current.gain.setTargetAtTime(volVideo / 100, now, 0.02);
      }
      if (bgmGainRef.current) {
        bgmGainRef.current.gain.setTargetAtTime(bgmActive ? volBgm / 100 : 0, now, 0.02);
      }
    }, []);

    const initAudio = useCallback(() => {
      if (audioCtxRef.current) {
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        return;
      }

      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtxClass();
      audioCtxRef.current = audioCtx;

      const masterGain = audioCtx.createGain();
      const speakerGain = audioCtx.createGain();
      const audioDest = audioCtx.createMediaStreamDestination();
      speakerGainRef.current = speakerGain;
      audioDestRef.current = audioDest;

      const videoGain = audioCtx.createGain();
      const bgmGain = audioCtx.createGain();
      videoGainRef.current = videoGain;
      bgmGainRef.current = bgmGain;

      if (videoRef.current) {
        try {
          const videoSource = audioCtx.createMediaElementSource(videoRef.current);
          videoSource.connect(videoGain);
          videoGain.connect(masterGain);
        } catch {
          // Already connected
        }
      }

      if (bgmRef.current) {
        try {
          const bgmSource = audioCtx.createMediaElementSource(bgmRef.current);
          bgmSource.connect(bgmGain);
          bgmGain.connect(masterGain);
        } catch {
          // Already connected
        }
      }

      masterGain.connect(speakerGain);
      speakerGain.connect(audioCtx.destination);
      masterGain.connect(audioDest);

      applyAudioVolumes(settingsRef.current.volVideo, settingsRef.current.volBgm, hasBgmRef.current);
    }, [applyAudioVolumes]);

    const getCurrentPlayTime = useCallback(() => {
      return isDemoRef.current ? demoTimeRef.current : videoRef.current?.currentTime || 0;
    }, []);

    const seekTo = useCallback(
      (time: number) => {
        const clamped = Math.max(0, Math.min(durationRef.current, time));
        if (isDemoRef.current) {
          demoTimeRef.current = clamped;
          setCurrentTime(clamped);
          drawCurrentFrame(clamped);
        } else if (hasMediaRef.current && videoRef.current) {
          videoRef.current.currentTime = clamped;
          if (hasBgmRef.current && bgmRef.current && bgmRef.current.duration) {
            bgmRef.current.currentTime =
              Math.max(0, clamped - settingsRef.current.trimStart) % bgmRef.current.duration;
          }
          setCurrentTime(clamped);
        }
      },
      [drawCurrentFrame]
    );

    const togglePlay = useCallback(
      (forceState?: boolean) => {
        if (!hasMediaRef.current && !isDemoRef.current) {
          onNotify('Sube un video o prueba el Clip Demo primero');
          return;
        }
        initAudio();
        const shouldPlay = forceState !== undefined ? forceState : !isPlayingRef.current;
        isPlayingRef.current = shouldPlay;
        setIsPlaying(shouldPlay);

        if (shouldPlay) {
          const cur = getCurrentPlayTime();
          if (cur < settingsRef.current.trimStart || cur >= settingsRef.current.trimEnd - 0.05) {
            seekTo(settingsRef.current.trimStart);
          }
          if (!isDemoRef.current && videoRef.current) {
            videoRef.current.playbackRate = settingsRef.current.speed;
            videoRef.current.play().catch(() => {});
          }
          if (hasBgmRef.current && bgmRef.current) {
            bgmRef.current.play().catch(() => {});
          }
        } else {
          if (!isDemoRef.current && videoRef.current) {
            videoRef.current.pause();
          }
          if (bgmRef.current) {
            bgmRef.current.pause();
          }
        }
      },
      [getCurrentPlayTime, initAudio, onNotify, seekTo]
    );

    // Hydrate editor state when activeProject or activeClipId changes
    useEffect(() => {
      if (!activeProject || !currentClip) {
        hydratedKeyRef.current = null;
        return;
      }

      const key = `${activeProject.id}:${currentClip.id}`;
      if (hydratedKeyRef.current === key && boundProjectSrcRef.current === mediaUrl) {
        return;
      }

      hydratedKeyRef.current = key;
      skipNextAutosaveRef.current = true;
      togglePlay(false);

      const nextSettings: EditorSettings = {
        ...DEFAULT_SETTINGS,
        ...currentClip.editorSettings,
      };
      const nextSubs = currentClip.subtitles.map((s) => ({ ...s }));
      rawFaceKeyframesRef.current = nextSettings.faceKeyframes || [];

      setSettings(nextSettings);
      settingsRef.current = nextSettings;
      setSubtitles(nextSubs);
      subtitlesRef.current = nextSubs;
      setSelectedSubId(nextSubs[0]?.id ?? null);

      const projDuration = Math.max(1, activeProject.duration || nextSettings.trimEnd || 12);
      setDuration(projDuration);
      durationRef.current = projDuration;

      if (activeProject.isDemo) {
        setIsDemo(true);
        setHasMedia(false);
        isDemoRef.current = true;
        hasMediaRef.current = false;
        boundProjectSrcRef.current = null;
        demoTimeRef.current = nextSettings.trimStart;
        setCurrentTime(nextSettings.trimStart);
        window.requestAnimationFrame(() => drawCurrentFrame(nextSettings.trimStart));
      } else if (mediaUrl && videoRef.current) {
        setIsDemo(false);
        setHasMedia(true);
        isDemoRef.current = false;
        hasMediaRef.current = true;

        if (boundProjectSrcRef.current !== mediaUrl) {
          boundProjectSrcRef.current = mediaUrl;
          resetTrimOnLoadRef.current = false;
          pendingClipSeekRef.current = nextSettings.trimStart;
          videoRef.current.src = mediaUrl;
          videoRef.current.load();
        } else {
          videoRef.current.currentTime = nextSettings.trimStart;
          setCurrentTime(nextSettings.trimStart);
          window.requestAnimationFrame(() => drawCurrentFrame(nextSettings.trimStart));
        }
      } else {
        setIsDemo(false);
        setHasMedia(false);
        isDemoRef.current = false;
        hasMediaRef.current = false;
        boundProjectSrcRef.current = null;
        if (videoRef.current) {
          videoRef.current.pause();
          videoRef.current.removeAttribute('src');
        }
        setCurrentTime(nextSettings.trimStart);
        window.requestAnimationFrame(() => drawCurrentFrame(nextSettings.trimStart));
      }
    }, [activeProject, currentClip, mediaUrl, drawCurrentFrame, togglePlay]);

    const activeProjectIdRef = useRef<string | null>(activeProject?.id ?? null);
    const currentClipIdRef = useRef<string | null>(currentClip?.id ?? null);
    const onSaveClipEditsRef = useRef(onSaveClipEdits);
    activeProjectIdRef.current = activeProject?.id ?? null;
    currentClipIdRef.current = currentClip?.id ?? null;
    onSaveClipEditsRef.current = onSaveClipEdits;
    // Preview render loop (throttled UI state + live jump-cut silence skipping)
    useEffect(() => {
      let rafId = 0;

      const tick = (now: number) => {
        if (!lastFrameTsRef.current) lastFrameTsRef.current = now;
        const dt = Math.min(0.1, (now - lastFrameTsRef.current) / 1000);
        lastFrameTsRef.current = now;

        if (isPlayingRef.current && !isExportingRef.current) {
          const s = settingsRef.current;
          const segments = getEffectiveSpeechSegments(s);
          const firstSegStart = segments[0]?.start ?? s.trimStart;
          const lastSegEnd = segments[segments.length - 1]?.end ?? s.trimEnd;

          const findNextJumpTarget = (curT: number): number | null => {
            if (!s.silenceCutEnabled || segments.length <= 1) return null;
            if (curT < segments[0].start - 0.04) return segments[0].start;
            for (let idx = 0; idx < segments.length - 1; idx++) {
              const curSeg = segments[idx];
              const nextSeg = segments[idx + 1];
              if (curT >= curSeg.end - 0.025 && curT < nextSeg.start - 0.02) {
                return nextSeg.start;
              }
            }
            return null;
          };

          if (isDemoRef.current) {
            demoTimeRef.current += dt * s.speed;
            const jumpTarget = findNextJumpTarget(demoTimeRef.current);
            if (jumpTarget !== null) {
              demoTimeRef.current = jumpTarget;
            }
            if (demoTimeRef.current >= lastSegEnd) {
              if (loopRef.current) {
                demoTimeRef.current = firstSegStart;
                if (hasBgmRef.current && bgmRef.current?.duration) {
                  bgmRef.current.currentTime = 0;
                }
              } else {
                demoTimeRef.current = lastSegEnd;
                togglePlay(false);
              }
            }
            if (now - lastUiTimeUpdateRef.current >= 40 || !isPlayingRef.current) {
              lastUiTimeUpdateRef.current = now;
              setCurrentTime(demoTimeRef.current);
            }
            drawCurrentFrame(demoTimeRef.current);
          } else if (hasMediaRef.current && videoRef.current) {
            const v = videoRef.current;
            const jumpTarget = findNextJumpTarget(v.currentTime);
            if (jumpTarget !== null && !v.seeking) {
              v.currentTime = jumpTarget;
            }
            if (v.currentTime >= lastSegEnd || v.ended) {
              if (loopRef.current) {
                v.currentTime = firstSegStart;
                if (hasBgmRef.current && bgmRef.current?.duration) {
                  bgmRef.current.currentTime = 0;
                }
                v.play().catch(() => {});
              } else {
                togglePlay(false);
              }
            } else if (hasBgmRef.current && bgmRef.current && bgmRef.current.duration) {
              const expectedBgm =
                sourceTimeToOutputTime(v.currentTime, segments, s.speed) %
                bgmRef.current.duration;
              if (Math.abs(bgmRef.current.currentTime - expectedBgm) > 0.35) {
                bgmRef.current.currentTime = expectedBgm;
              }
            }
            if (Math.abs(v.currentTime - lastDrawnVideoTimeRef.current) >= 0.001) {
              lastDrawnVideoTimeRef.current = v.currentTime;
              drawCurrentFrame(v.currentTime);
            }
            if (now - lastUiTimeUpdateRef.current >= 40 || !isPlayingRef.current) {
              lastUiTimeUpdateRef.current = now;
              setCurrentTime(v.currentTime);
            }
          }
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [drawCurrentFrame, togglePlay]);

    useEffect(() => {
      if (!isPlaying && !isExporting) {
        drawCurrentFrame();
      }
    }, [settings, subtitles, hasMedia, isDemo, isPlaying, isExporting, drawCurrentFrame]);

    useEffect(() => {
      applyAudioVolumes(settings.volVideo, settings.volBgm, hasBgm);
      if (videoRef.current && !isDemo) {
        videoRef.current.playbackRate = settings.speed;
      }
    }, [settings.volVideo, settings.volBgm, settings.speed, hasBgm, isDemo, applyAudioVolumes]);

    useEffect(() => {
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => drawCurrentFrame());
      }
    }, [drawCurrentFrame]);

  return { getBlurResources, drawCurrentFrame, applyAudioVolumes, initAudio, getCurrentPlayTime, seekTo, togglePlay, activeProjectIdRef, currentClipIdRef, onSaveClipEditsRef };
}
