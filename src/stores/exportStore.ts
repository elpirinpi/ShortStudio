import { create } from 'zustand';
import type { BatchExportProgress } from '../utils/offlineExporter';
import type { BatchExportSummary } from '../components/Modals';
import { resolveSetStateAction, type SetStateAction } from './storeUtils';

export interface EditorExportState {
  isExporting: boolean;
  canExport: boolean;
}

/**
 * Store de exportación: exportación por lotes desde la galería, estado de
 * exportación del editor y compactación de clips en curso.
 */
interface ExportStore {
  batchExportProjectId: string | null;
  batchExporting: boolean;
  batchProgress: BatchExportProgress | null;
  batchSummary: BatchExportSummary | null;
  compactingClipId: string | null;
  editorExportState: EditorExportState;
  setBatchExportProjectId: (action: SetStateAction<string | null>) => void;
  setBatchExporting: (action: SetStateAction<boolean>) => void;
  setBatchProgress: (action: SetStateAction<BatchExportProgress | null>) => void;
  setBatchSummary: (action: SetStateAction<BatchExportSummary | null>) => void;
  setCompactingClipId: (action: SetStateAction<string | null>) => void;
  setEditorExportState: (action: SetStateAction<EditorExportState>) => void;
}

export const useExportStore = create<ExportStore>((set) => ({
  batchExportProjectId: null,
  batchExporting: false,
  batchProgress: null,
  batchSummary: null,
  compactingClipId: null,
  editorExportState: { isExporting: false, canExport: false },
  setBatchExportProjectId: (action) =>
    set((s) => ({ batchExportProjectId: resolveSetStateAction(s.batchExportProjectId, action) })),
  setBatchExporting: (action) =>
    set((s) => ({ batchExporting: resolveSetStateAction(s.batchExporting, action) })),
  setBatchProgress: (action) =>
    set((s) => ({ batchProgress: resolveSetStateAction(s.batchProgress, action) })),
  setBatchSummary: (action) =>
    set((s) => ({ batchSummary: resolveSetStateAction(s.batchSummary, action) })),
  setCompactingClipId: (action) =>
    set((s) => ({ compactingClipId: resolveSetStateAction(s.compactingClipId, action) })),
  setEditorExportState: (action) =>
    set((s) => ({ editorExportState: resolveSetStateAction(s.editorExportState, action) })),
}));
