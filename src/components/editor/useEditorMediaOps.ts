import { useCallback } from 'react';
import { EditorSettings } from '../../types/editor';
import { subtractCutsFromSegments } from '../../utils/audioCleanup';
import { createDemoFaceKeyframes, smoothFaceKeyframes, trackFacesInVideo } from '../../utils/faceTracker';
import { transcribeVideoRange } from '../../utils/localAi';
import { formatTime, splitScriptToSubtitles } from '../../utils/srt';
import type { EditorBag } from './editorBag';
import type { useAudioCleanup } from './useAudioCleanup';

type MediaOpsBag = EditorBag &
  Pick<ReturnType<typeof useAudioCleanup>, 'recomputeSilencesFromProfile'>;

/** Operaciones de medios del editor: ajustes, presets, seguimiento facial y transcripción. */
export function useEditorMediaOps(bag: MediaOpsBag) {
  const { audioProfileRef, duration, getCurrentPlayTime, hasMediaRef, isDemoRef, lastTranscriptRef, mediaUrl, onNotify, rawFaceKeyframesRef, seekTo, setFaceTrackProgress, setFaceTrackStatus, setSelectedSubId, setSettings, setShowFaceGuide, setSubtitles, setTrackingFaces, setTranscribeProgress, setTranscribeStatus, setTranscribing, settings, settingsRef, standaloneFileRef, trackingFaces, transcribing, whisperModel, groq, recomputeSilencesFromProfile } = bag;

    const updateSetting = useCallback(
      <K extends keyof EditorSettings>(key: K, value: EditorSettings[K]) => {
        setSettings((prev) => {
          const next = { ...prev, [key]: value };
          if (key === 'faceSmoothing' && rawFaceKeyframesRef.current.length > 0) {
            next.faceKeyframes = smoothFaceKeyframes(
              rawFaceKeyframesRef.current,
              value as number
            );
          }
          if (
            (key === 'silenceThresholdDb' ||
              key === 'silenceMinSec' ||
              key === 'silenceCutEnabled') &&
            next.silenceCutEnabled &&
            audioProfileRef.current &&
            audioProfileRef.current.energy20Hz.length > 0
          ) {
            next.speechSegments = recomputeSilencesFromProfile(audioProfileRef.current, {
              trimStart: next.trimStart,
              trimEnd: next.trimEnd,
              thresholdDb: next.silenceThresholdDb,
              minSilenceSec: next.silenceMinSec,
              paddingSec: next.silencePaddingSec,
            });
          }
          if (key === 'fillerCutEnabled') {
            const base =
              next.fillerBaseSegments && next.fillerBaseSegments.length > 0
                ? next.fillerBaseSegments
                : null;
            if (base) {
              next.speechSegments = value
                ? subtractCutsFromSegments(
                    base,
                    (next.fillerMarks ?? []).filter((m) => m.enabled)
                  )
                : base;
              if (value) next.silenceCutEnabled = true;
            }
          }
          return next;
        });
      },
      [recomputeSilencesFromProfile]
    );

    const applySubtitlePreset = useCallback((patch: Partial<EditorSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    }, []);

    const handleRunFaceTracking = useCallback(async () => {
      if (trackingFaces) return;
      if (!hasMediaRef.current && !isDemoRef.current) {
        onNotify('Carga un video o el Clip Demo primero');
        return;
      }

      if (isDemoRef.current) {
        setTrackingFaces(true);
        setFaceTrackProgress(40);
        setFaceTrackStatus('Generando ruta de seguimiento en Clip Demo...');
        const raw = createDemoFaceKeyframes(settingsRef.current.trimStart, settingsRef.current.trimEnd);
        rawFaceKeyframesRef.current = raw;
        const smoothed = smoothFaceKeyframes(raw, settingsRef.current.faceSmoothing);
        setSettings((prev) => ({
          ...prev,
          faceTracking: true,
          faceKeyframes: smoothed,
          faceEngineUsed: 'Seguimiento Demo IA',
        }));
        setShowFaceGuide(true);
        setFaceTrackProgress(100);
        setTrackingFaces(false);
        onNotify('Seguimiento de rostro activado en Demo');
        return;
      }

      const source = standaloneFileRef.current || mediaUrl;
      if (!source) {
        onNotify('No se encontró la fuente de video para analizar rostros');
        return;
      }

      setTrackingFaces(true);
      setFaceTrackProgress(5);
      setFaceTrackStatus('Preparando detección facial...');

      try {
        const res = await trackFacesInVideo({
          source,
          start: settingsRef.current.trimStart,
          end: settingsRef.current.trimEnd,
          smoothing: settingsRef.current.faceSmoothing,
          sampleFps: 2.5,
          maxSamples: 55,
          onProgress: (pct, msg) => {
            setFaceTrackProgress(pct);
            setFaceTrackStatus(msg);
          },
        });
        rawFaceKeyframesRef.current = res.keyframes;
        setSettings((prev) => ({
          ...prev,
          faceTracking: true,
          faceKeyframes: res.keyframes,
          faceEngineUsed: res.engineUsed,
        }));
        setShowFaceGuide(true);
        onNotify(
          res.facesDetectedCount > 0
            ? `Rostro rastreado (${res.keyframes.length} puntos · ${res.engineUsed})`
            : 'Seguimiento aplicado con encuadre centrado'
        );
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'No se pudo completar el seguimiento de rostro'
        );
      } finally {
        setTrackingFaces(false);
      }
    }, [mediaUrl, onNotify, trackingFaces]);

    const handleClearFaceTracking = useCallback(() => {
      rawFaceKeyframesRef.current = [];
      setSettings((prev) => ({
        ...prev,
        faceTracking: false,
        faceKeyframes: [],
        faceEngineUsed: undefined,
      }));
      onNotify('Puntos de seguimiento eliminados');
    }, [onNotify]);

    const handleTranscribeAudio = useCallback(
      async (language: string, wordsPerBlock: number) => {
        if (transcribing) return;
        if (!hasMediaRef.current && !isDemoRef.current) {
          onNotify('Carga un video antes de transcribir');
          return;
        }

        if (isDemoRef.current) {
          const demoText =
            'LOS PRIMEROS *3 SEGUNDOS* DECIDEN SI TU *VIDEO* SE HACE *VIRAL* EDITA COMO UN *PRO* EN 9:16';
          const generated = splitScriptToSubtitles(
            demoText,
            wordsPerBlock,
            settingsRef.current.trimStart,
            settingsRef.current.trimEnd
          );
          if (generated.length > 0) {
            setSubtitles(generated);
            setSelectedSubId(generated[0].id);
            onNotify('Subtítulos del Demo re-sincronizados');
          }
          return;
        }

        const source = standaloneFileRef.current || mediaUrl;
        if (!source) {
          onNotify('No se encontró el audio del video');
          return;
        }

        setTranscribing(true);
        setTranscribeProgress(5);
        setTranscribeStatus('Preparando audio del clip...');

        try {
          const res = await transcribeVideoRange({
            source,
            start: settingsRef.current.trimStart,
            end: settingsRef.current.trimEnd,
            language,
            modelId: whisperModel,
            groq,
            wordsPerBlock,
            onProgress: (pct, msg) => {
              setTranscribeProgress(pct);
              setTranscribeStatus(msg);
            },
          });
          if (res.subtitles.length > 0) {
            lastTranscriptRef.current = res.transcript ?? [];
            setSubtitles(res.subtitles);
            setSelectedSubId(res.subtitles[0].id);
            onNotify(`${res.subtitles.length} bloques generados (${res.engineUsed})`);
          } else {
            onNotify('No se detectó voz clara en el fragmento seleccionado');
          }
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Error al transcribir audio');
        } finally {
          setTranscribing(false);
        }
      },
      [mediaUrl, onNotify, transcribing, whisperModel, groq]
    );

    const handleTrimStartChange = (val: number) => {
      const next = Math.max(0, Math.min(settings.trimEnd - 0.3, val));
      updateSetting('trimStart', Number(next.toFixed(1)));
      seekTo(next);
    };

    const handleTrimEndChange = (val: number) => {
      const next = Math.max(settings.trimStart + 0.3, Math.min(duration, val));
      updateSetting('trimEnd', Number(next.toFixed(1)));
    };

    const handleSetIn = useCallback(() => {
      const cur = getCurrentPlayTime();
      if (cur < settingsRef.current.trimEnd - 0.3) {
        const next = Number(cur.toFixed(1));
        updateSetting('trimStart', next);
        onNotify(`Inicio fijado en ${formatTime(next)}`);
      }
    }, [getCurrentPlayTime, onNotify, updateSetting]);

    const handleSetOut = useCallback(() => {
      const cur = getCurrentPlayTime();
      if (cur > settingsRef.current.trimStart + 0.3) {
        const next = Number(cur.toFixed(1));
        updateSetting('trimEnd', next);
        onNotify(`Fin fijado en ${formatTime(next)}`);
      }
    }, [getCurrentPlayTime, onNotify, updateSetting]);

  return { updateSetting, applySubtitlePreset, handleRunFaceTracking, handleClearFaceTracking, handleTranscribeAudio, handleTrimStartChange, handleTrimEndChange, handleSetIn, handleSetOut };
}
