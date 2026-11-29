import { useCallback, useEffect } from 'react';
import type { EditorBag } from './editorBag';

/** Historial de deshacer/rehacer: instantáneas automáticas de ajustes y subtítulos. */
export function useEditorHistory(bag: EditorBag) {
  const { activeProjectIdRef, autosaveTimerRef, currentClipIdRef, historyTimerRef, isRestoringHistoryRef, lastCommittedRef, onNotify, onSaveClipEditsRef, redoStackRef, setCanRedo, setCanUndo, setSettings, setSubtitles, settings, settingsRef, skipNextAutosaveRef, subtitles, subtitlesRef, undoStackRef } = bag;

    // Debounced auto-save & Undo/Redo history snapshot
    useEffect(() => {
      if (isRestoringHistoryRef.current) {
        isRestoringHistoryRef.current = false;
      } else {
        if (!lastCommittedRef.current) {
          lastCommittedRef.current = {
            settings,
            subtitles: subtitles.map((s) => ({ ...s })),
          };
        } else {
          if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);
          historyTimerRef.current = window.setTimeout(() => {
            if (lastCommittedRef.current) {
              undoStackRef.current = [...undoStackRef.current.slice(-24), lastCommittedRef.current];
              redoStackRef.current = [];
              setCanUndo(undoStackRef.current.length > 0);
              setCanRedo(false);
            }
            lastCommittedRef.current = {
              settings,
              subtitles: subtitles.map((s) => ({ ...s })),
            };
          }, 320);
        }
      }

      if (!activeProjectIdRef.current || !currentClipIdRef.current) return;
      if (skipNextAutosaveRef.current) {
        skipNextAutosaveRef.current = false;
        return;
      }

      const pid = activeProjectIdRef.current;
      const cid = currentClipIdRef.current;
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = window.setTimeout(() => {
        onSaveClipEditsRef.current(pid, cid, settings, subtitles);
      }, 450);

      return () => {
        if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
        if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);
      };
    }, [settings, subtitles]);

    const handleUndo = useCallback(() => {
      const prev = undoStackRef.current.pop();
      if (!prev) return;
      redoStackRef.current = [
        ...redoStackRef.current,
        { settings: settingsRef.current, subtitles: subtitlesRef.current.map((s) => ({ ...s })) },
      ];
      isRestoringHistoryRef.current = true;
      lastCommittedRef.current = prev;
      setSettings(prev.settings);
      setSubtitles(prev.subtitles);
      setCanUndo(undoStackRef.current.length > 0);
      setCanRedo(true);
      onNotify('Cambio deshecho');
    }, [onNotify]);

    const handleRedo = useCallback(() => {
      const next = redoStackRef.current.pop();
      if (!next) return;
      undoStackRef.current = [
        ...undoStackRef.current,
        { settings: settingsRef.current, subtitles: subtitlesRef.current.map((s) => ({ ...s })) },
      ];
      isRestoringHistoryRef.current = true;
      lastCommittedRef.current = next;
      setSettings(next.settings);
      setSubtitles(next.subtitles);
      setCanUndo(true);
      setCanRedo(redoStackRef.current.length > 0);
      onNotify('Cambio rehecho');
    }, [onNotify]);


  return { handleUndo, handleRedo };
}
