import { useEffect } from 'react';
import type { ChangeEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { SubtitleCue } from '../../types/editor';
import { exportSubtitlesToSRT, parseSRT, splitScriptToSubtitles } from '../../utils/srt';
import type { EditorBag } from './editorBag';

type MediaFilesBag = EditorBag & {
  handleUndo: () => void;
  handleRedo: () => void;
  handleSetIn: () => void;
  handleSetOut: () => void;
};

/** Carga de archivos del editor: vídeo, música de fondo, SRT, clip demo y atajos de teclado. */
export function useEditorMediaFiles(bag: MediaFilesBag) {
  const { applyAudioVolumes, bgmFileRef, bgmRef, bgmUrlRef, boundProjectSrcRef, currentTime, demoTimeRef, drawCurrentFrame, duration, durationRef, getCurrentPlayTime, hasBgmRef, hasMediaRef, isDemoRef, isPlayingRef, onNotify, pendingClipSeekRef, rawFaceKeyframesRef, resetTrimOnLoadRef, seekTo, setBgmName, setCurrentTime, setDuration, setHasBgm, setHasMedia, setIsDemo, setScriptModalOpen, setSelectedSubId, setSettings, setSubtitles, settings, standaloneFileRef, standaloneUrlRef, subtitles, togglePlay, videoRef, handleUndo, handleRedo, handleSetIn, handleSetOut } = bag;

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }

        if (e.code === 'Space') {
          e.preventDefault();
          togglePlay();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          seekTo(getCurrentPlayTime() - 0.5);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          seekTo(getCurrentPlayTime() + 0.5);
        } else if (e.key.toLowerCase() === 'i') {
          handleSetIn();
        } else if (e.key.toLowerCase() === 'o') {
          handleSetOut();
        }
      };

      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [getCurrentPlayTime, handleRedo, handleSetIn, handleSetOut, handleUndo, seekTo, togglePlay]);

    const loadStandaloneVideoFile = (file: File) => {
      if (!file.type.startsWith('video/')) {
        onNotify('Selecciona un archivo de video válido (MP4, MOV, WebM)');
        return;
      }
      togglePlay(false);
      if (standaloneUrlRef.current) URL.revokeObjectURL(standaloneUrlRef.current);
      const url = URL.createObjectURL(file);
      standaloneUrlRef.current = url;
      standaloneFileRef.current = file;
      boundProjectSrcRef.current = url;
      resetTrimOnLoadRef.current = true;
      pendingClipSeekRef.current = 0.01;
      rawFaceKeyframesRef.current = [];
      setSettings((prev) => ({
        ...prev,
        faceTracking: false,
        faceKeyframes: [],
        faceEngineUsed: undefined,
      }));

      setIsDemo(false);
      setHasMedia(true);
      isDemoRef.current = false;
      hasMediaRef.current = true;

      if (videoRef.current) {
        videoRef.current.src = url;
        videoRef.current.load();
      }
      onNotify(`Cargando ${file.name}`);
    };

    const handleVideoLoadedMetadata = () => {
      const v = videoRef.current;
      if (!v) return;
      const dur = v.duration || 10;
      setDuration(dur);
      durationRef.current = dur;

      if (resetTrimOnLoadRef.current) {
        resetTrimOnLoadRef.current = false;
        const roundedDur = Number(dur.toFixed(1));
        setSettings((prev) => ({
          ...prev,
          trimStart: 0,
          trimEnd: roundedDur,
        }));
      }

      const seekTarget =
        pendingClipSeekRef.current !== null ? pendingClipSeekRef.current : 0.01;
      pendingClipSeekRef.current = null;
      v.currentTime = Math.min(dur - 0.05, Math.max(0.01, seekTarget));
      setCurrentTime(seekTarget);
      onNotify('Video listo en ShortStudio');
    };

    const handleLoadDemo = () => {
      togglePlay(false);
      setIsDemo(true);
      setHasMedia(false);
      isDemoRef.current = true;
      hasMediaRef.current = false;

      setDuration(12);
      durationRef.current = 12;
      demoTimeRef.current = 0;
      setCurrentTime(0);
      setSettings((prev) => ({
        ...prev,
        trimStart: 0,
        trimEnd: 12,
      }));
      drawCurrentFrame(0);
      togglePlay(true);
      onNotify('Clip demo cargado');
    };

    const handleBgmChange = (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !bgmRef.current) return;
      if (bgmUrlRef.current) URL.revokeObjectURL(bgmUrlRef.current);
      const url = URL.createObjectURL(file);
      bgmUrlRef.current = url;
      bgmFileRef.current = file;
      bgmRef.current.src = url;
      bgmRef.current.load();
      setHasBgm(true);
      setBgmName(file.name);
      hasBgmRef.current = true;
      applyAudioVolumes(settings.volVideo, settings.volBgm, true);
      if (isPlayingRef.current) bgmRef.current.play().catch(() => {});
      onNotify('Música de fondo añadida');
      e.target.value = '';
    };

    const handleRemoveBgm = () => {
      if (bgmRef.current) {
        bgmRef.current.pause();
        bgmRef.current.removeAttribute('src');
      }
      if (bgmUrlRef.current) {
        URL.revokeObjectURL(bgmUrlRef.current);
        bgmUrlRef.current = null;
      }
      bgmFileRef.current = null;
      setHasBgm(false);
      setBgmName('');
      hasBgmRef.current = false;
      applyAudioVolumes(settings.volVideo, settings.volBgm, false);
    };

    const handleSrtChange = (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = typeof ev.target?.result === 'string' ? ev.target.result : '';
        const parsed = parseSRT(content);
        if (parsed.length > 0) {
          setSubtitles(parsed);
          setSelectedSubId(parsed[0].id);
          onNotify(`${parsed.length} subtítulos importados`);
        } else {
          onNotify('No se detectaron subtítulos válidos en el .SRT');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    };

    const handleExportSrt = () => {
      if (subtitles.length === 0) return;
      const srtContent = exportSubtitlesToSRT(subtitles);
      const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ShortStudio_${Date.now()}.srt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      onNotify('Subtítulos descargados en .SRT');
    };

    const handleAddSub = () => {
      const cur = getCurrentPlayTime();
      const start = Number(cur.toFixed(1));
      const end = Number(Math.min(duration, Math.max(start + 0.5, start + 2.0)).toFixed(1));
      const newCue: SubtitleCue = {
        id: Date.now(),
        start,
        end,
        text: 'NUEVO TEXTO *VIRAL*',
      };
      setSubtitles((prev) => [...prev, newCue].sort((a, b) => a.start - b.start));
      setSelectedSubId(newCue.id);
      onNotify('Bloque de subtítulo añadido');
    };

    const handleUpdateSub = (id: number, patch: Partial<SubtitleCue>) => {
      setSubtitles((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...patch } : s)).sort((a, b) => a.start - b.start)
      );
    };

    const handleMoveSub = (id: number, start: number, end: number) => {
      setSubtitles((prev) => prev.map((s) => (s.id === id ? { ...s, start, end } : s)));
    };

    const handleSplitSub = (id: number) => {
      const cue = subtitles.find((s) => s.id === id);
      if (!cue || cue.end - cue.start < 0.6) return;

      const midTime = Number(((cue.start + cue.end) / 2).toFixed(2));
      const words = cue.text.trim().split(/\s+/);
      const splitAt = Math.max(1, Math.ceil(words.length / 2));
      const firstText = words.slice(0, splitAt).join(' ') || cue.text;
      const secondText = words.slice(splitAt).join(' ') || cue.text;

      const secondCue: SubtitleCue = {
        id: Date.now(),
        start: Number((midTime + 0.02).toFixed(2)),
        end: cue.end,
        text: secondText,
      };

      setSubtitles((prev) =>
        prev
          .map((s) => (s.id === id ? { ...s, end: midTime, text: firstText } : s))
          .concat(secondCue)
          .sort((a, b) => a.start - b.start)
      );
      onNotify('Bloque dividido en 2');
    };

    const handleMergeNextSub = (id: number) => {
      const sorted = [...subtitles].sort((a, b) => a.start - b.start);
      const idx = sorted.findIndex((s) => s.id === id);
      if (idx < 0 || idx >= sorted.length - 1) return;

      const current = sorted[idx];
      const next = sorted[idx + 1];
      const merged: SubtitleCue = {
        id: current.id,
        start: current.start,
        end: Math.max(current.end, next.end),
        text: `${current.text.trim()} ${next.text.trim()}`.trim(),
      };

      setSubtitles(
        sorted.filter((s) => s.id !== next.id).map((s) => (s.id === current.id ? merged : s))
      );
      onNotify('Bloques unidos');
    };

    const handleDeleteSub = (id: number) => {
      setSubtitles((prev) => prev.filter((s) => s.id !== id));
      setSelectedSubId((prev) => (prev === id ? null : prev));
    };

    const handleGenerateScript = (scriptText: string, wordsPerBlock: number) => {
      const generated = splitScriptToSubtitles(
        scriptText,
        wordsPerBlock,
        settings.trimStart,
        settings.trimEnd
      );
      if (generated.length > 0) {
        setSubtitles(generated);
        setSelectedSubId(generated[0].id);
        setScriptModalOpen(false);
        onNotify(`${generated.length} bloques generados`);
      }
    };

  return { loadStandaloneVideoFile, handleVideoLoadedMetadata, handleLoadDemo, handleBgmChange, handleRemoveBgm, handleSrtChange, handleExportSrt, handleAddSub, handleUpdateSub, handleMoveSub, handleSplitSub, handleMergeNextSub, handleDeleteSub, handleGenerateScript };
}
