import { useCallback, useEffect } from 'react';
import { AudioProfile, SpeechSegment, TranscriptSegment } from '../../types/editor';
import { analyzeAudioCleanupOnServer, buildSpeechSegmentsFromSilences, detectFillerMarks, subtractCutsFromSegments } from '../../utils/audioCleanup';
import { getOrExtractAudioProfile } from '../../utils/audioProfile';
import { computeSpeechSegmentsFromEnergy } from '../../utils/clipTiming';
import type { EditorBag } from './editorBag';

/** Limpieza de audio (N3): perfil de onda, silencios, muletillas y «Limpiar y apretar». */
export function useAudioCleanup(bag: EditorBag) {
  const { activeProject, audioProfileRef, durationRef, hasMedia, hasMediaRef, isDemo, isDemoRef, lastTranscriptRef, mediaUrl, onNotify, setAudioProfile, setCleanupAnalyzing, setSettings, setWaveformLoading, settingsRef, standaloneFileRef } = bag;

    // Load & cache audio waveform profile asynchronously when source changes
    useEffect(() => {
      if (!hasMedia && !isDemo) {
        setAudioProfile(null);
        return;
      }

      let canceled = false;
      const source = standaloneFileRef.current || mediaUrl;
      setWaveformLoading(true);
      getOrExtractAudioProfile({
        mediaBlobId: activeProject?.mediaBlobId ?? null,
        source,
        durationHint: durationRef.current || 12,
        isDemo,
        numBins: 360,
      })
        .then((prof) => {
          if (!canceled) {
            setAudioProfile(prof);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!canceled) setWaveformLoading(false);
        });

      return () => {
        canceled = true;
      };
    }, [activeProject?.mediaBlobId, hasMedia, isDemo, mediaUrl]);

    const recomputeSilencesFromProfile = useCallback(
      (
        prof: AudioProfile,
        opts: {
          trimStart: number;
          trimEnd: number;
          thresholdDb?: number;
          minSilenceSec?: number;
          paddingSec?: number;
        }
      ) => {
        return computeSpeechSegmentsFromEnergy(
          prof.energy20Hz,
          prof.sampleRateHz,
          prof.durationSec || durationRef.current,
          opts.trimStart,
          opts.trimEnd,
          {
            thresholdDb: opts.thresholdDb ?? -34,
            minSilenceSec: opts.minSilenceSec ?? 0.45,
            paddingSec: opts.paddingSec ?? 0.09,
          }
        );
      },
      []
    );

    const handleDetectSilences = useCallback(async () => {
      if (!hasMediaRef.current && !isDemoRef.current) {
        onNotify('Carga un video o el Clip Demo primero');
        return;
      }
      let prof = audioProfileRef.current;
      if (!prof) {
        setWaveformLoading(true);
        try {
          prof = await getOrExtractAudioProfile({
            mediaBlobId: activeProject?.mediaBlobId ?? null,
            source: standaloneFileRef.current || mediaUrl,
            durationHint: durationRef.current || 12,
            isDemo: isDemoRef.current,
            numBins: 360,
          });
          setAudioProfile(prof);
        } finally {
          setWaveformLoading(false);
        }
      }
      if (!prof || prof.energy20Hz.length === 0) {
        onNotify('Este video no tiene pista de audio detectable');
        return;
      }

      const s = settingsRef.current;
      const segs = recomputeSilencesFromProfile(prof, {
        trimStart: s.trimStart,
        trimEnd: s.trimEnd,
        thresholdDb: s.silenceThresholdDb,
        minSilenceSec: s.silenceMinSec,
        paddingSec: s.silencePaddingSec,
      });

      const rawDur = Math.max(0.1, s.trimEnd - s.trimStart);
      const keptDur = segs.reduce((acc, seg) => acc + Math.max(0, seg.end - seg.start), 0);
      const saved = Math.max(0, rawDur - keptDur);

      setSettings((prev) => ({
        ...prev,
        silenceCutEnabled: true,
        speechSegments: segs,
      }));
      onNotify(
        saved >= 0.2
          ? `Silencios recortados: ${segs.length} bloques · -${saved.toFixed(1)}s ahorrados`
          : 'No se encontraron pausas largas en el rango actual'
      );
    }, [activeProject?.mediaBlobId, mediaUrl, onNotify, recomputeSilencesFromProfile]);

    // ---------- N3: Limpieza automática de audio en un clic ----------
    const getTranscriptForFillers = useCallback((): TranscriptSegment[] => {
      if (lastTranscriptRef.current.length > 0) return lastTranscriptRef.current;
      return activeProject?.transcript ?? [];
    }, [activeProject]);

    const handleDetectFillers = useCallback(() => {
      const s = settingsRef.current;
      const transcript = getTranscriptForFillers();
      if (!transcript || transcript.length === 0) {
        onNotify('Transcribe primero el audio para detectar muletillas');
        return;
      }
      const marks = detectFillerMarks(transcript, s.fillerWords ?? '');
      if (marks.length === 0) {
        onNotify('No se detectaron muletillas en la transcripción');
        setSettings((prev) => ({ ...prev, fillerMarks: [], fillerCutEnabled: false }));
        return;
      }
      setSettings((prev) => {
        const base =
          prev.fillerBaseSegments && prev.fillerBaseSegments.length > 0
            ? prev.fillerBaseSegments
            : prev.speechSegments && prev.speechSegments.length > 0
              ? prev.speechSegments
              : [{ start: prev.trimStart, end: prev.trimEnd }];
        const withCuts = subtractCutsFromSegments(
          base,
          marks.filter((m) => m.enabled)
        );
        return {
          ...prev,
          fillerMarks: marks,
          fillerBaseSegments: base,
          fillerCutEnabled: true,
          silenceCutEnabled: true,
          speechSegments: withCuts,
        };
      });
      onNotify(
        `${marks.length} muletillas sugeridas: revísalas en «Limpiar y apretar» y desactiva las que quieras conservar`
      );
    }, [getTranscriptForFillers, onNotify]);

    const handleToggleFillerMark = useCallback((index: number, enabled: boolean) => {
      setSettings((prev) => {
        const marks = (prev.fillerMarks ?? []).map((m, i) =>
          i === index ? { ...m, enabled } : m
        );
        const base =
          prev.fillerBaseSegments && prev.fillerBaseSegments.length > 0
            ? prev.fillerBaseSegments
            : prev.speechSegments;
        if (!base || base.length === 0) {
          return { ...prev, fillerMarks: marks };
        }
        return {
          ...prev,
          fillerMarks: marks,
          speechSegments: prev.fillerCutEnabled
            ? subtractCutsFromSegments(
                base,
                marks.filter((m) => m.enabled)
              )
            : base,
        };
      });
    }, []);

    const handleRunAudioCleanup = useCallback(async () => {
      if (!hasMediaRef.current && !isDemoRef.current) {
        onNotify('Carga un video o el Clip Demo primero');
        return;
      }
      const s = settingsRef.current;

      if (isDemoRef.current) {
        setSettings((prev) => ({
          ...prev,
          audioCleanupEnabled: true,
          audioNormalizeEnabled: true,
          audioDenoiseEnabled: true,
        }));
        onNotify(
          'Limpieza activada para el Demo: nivelación y reducción de ruido se aplicarán al exportar con FFmpeg'
        );
        return;
      }

      const source = standaloneFileRef.current || mediaUrl;
      if (!source) {
        onNotify('No se encontró el archivo del video');
        return;
      }

      setCleanupAnalyzing(true);
      try {
        // 1) Silencios con FFmpeg (silencedetect) + medición loudnorm en el servidor.
        let baseSegments: SpeechSegment[] | null = null;
        let measured = s.loudnormMeasured ?? null;
        const analysis = await analyzeAudioCleanupOnServer(source, {
          thresholdDb: s.silenceThresholdDb,
          minSilenceSec: s.silenceMinSec,
        });
        if (analysis) {
          baseSegments = buildSpeechSegmentsFromSilences(analysis.silences, s.trimStart, s.trimEnd, {
            minSilenceSec: s.silenceMinSec,
            keepSec: s.silencePaddingSec,
          });
          if (analysis.loudnorm) measured = analysis.loudnorm;
        }

        // 2) Respaldo: perfil de energía en el navegador (como «Detectar Silencios»).
        if (!baseSegments) {
          let prof = audioProfileRef.current;
          if (!prof) {
            setWaveformLoading(true);
            try {
              prof = await getOrExtractAudioProfile({
                mediaBlobId: activeProject?.mediaBlobId ?? null,
                source,
                durationHint: durationRef.current || 12,
                isDemo: false,
                numBins: 360,
              });
              setAudioProfile(prof);
            } finally {
              setWaveformLoading(false);
            }
          }
          if (prof && prof.energy20Hz.length > 0) {
            baseSegments = recomputeSilencesFromProfile(prof, {
              trimStart: s.trimStart,
              trimEnd: s.trimEnd,
              thresholdDb: s.silenceThresholdDb,
              minSilenceSec: s.silenceMinSec,
              paddingSec: s.silencePaddingSec,
            });
          }
        }

        if (!baseSegments || baseSegments.length === 0) {
          onNotify('Este video no tiene pista de audio detectable');
          return;
        }

        // 3) Muletillas sugeridas desde la transcripción (si la hay).
        const marks = detectFillerMarks(getTranscriptForFillers(), s.fillerWords ?? '');
        const finalSegments =
          marks.length > 0
            ? subtractCutsFromSegments(
                baseSegments,
                marks.filter((m) => m.enabled)
              )
            : baseSegments;

        const rawDur = Math.max(0.1, s.trimEnd - s.trimStart);
        const keptDur = finalSegments.reduce(
          (acc, seg) => acc + Math.max(0, seg.end - seg.start),
          0
        );
        const saved = Math.max(0, rawDur - keptDur);

        setSettings((prev) => ({
          ...prev,
          audioCleanupEnabled: true,
          audioNormalizeEnabled: true,
          audioDenoiseEnabled: true,
          loudnormMeasured: measured,
          silenceCutEnabled: true,
          speechSegments: finalSegments,
          fillerBaseSegments: baseSegments as SpeechSegment[],
          fillerMarks: marks,
          fillerCutEnabled: marks.length > 0,
        }));
        onNotify(
          `Limpieza lista: -${saved.toFixed(1)}s de silencios${
            marks.length > 0 ? ` · ${marks.length} muletillas sugeridas` : ''
          } · volumen nivelado al exportar`
        );
      } finally {
        setCleanupAnalyzing(false);
      }
    }, [
      activeProject?.mediaBlobId,
      getTranscriptForFillers,
      mediaUrl,
      onNotify,
      recomputeSilencesFromProfile,
    ]);

  return { recomputeSilencesFromProfile, handleDetectSilences, getTranscriptForFillers, handleDetectFillers, handleToggleFillerMark, handleRunAudioCleanup };
}
