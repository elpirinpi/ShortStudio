import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  type AccountApprovalStatus,
  type CloudSyncStatus,
} from '../lib/supabase';
import { resolveSetStateAction, type SetStateAction } from './storeUtils';

/**
 * Store de autenticación y sincronización en la nube: sesión de Supabase,
 * estado de aprobación de la cuenta y estado de la sincronización.
 */
interface AuthStore {
  authSession: Session | null;
  authLoading: boolean;
  approvalStatus: AccountApprovalStatus | 'checking';
  cloudSyncStatus: CloudSyncStatus;
  cloudSyncDetail: string;
  setAuthSession: (action: SetStateAction<Session | null>) => void;
  setAuthLoading: (action: SetStateAction<boolean>) => void;
  setApprovalStatus: (action: SetStateAction<AccountApprovalStatus | 'checking'>) => void;
  setCloudSyncStatus: (action: SetStateAction<CloudSyncStatus>) => void;
  setCloudSyncDetail: (action: SetStateAction<string>) => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  authSession: null,
  authLoading: isSupabaseConfigured,
  approvalStatus: 'checking',
  cloudSyncStatus: isSupabaseConfigured ? 'idle' : 'offline',
  cloudSyncDetail: '',
  setAuthSession: (action) =>
    set((s) => ({ authSession: resolveSetStateAction(s.authSession, action) })),
  setAuthLoading: (action) =>
    set((s) => ({ authLoading: resolveSetStateAction(s.authLoading, action) })),
  setApprovalStatus: (action) =>
    set((s) => ({ approvalStatus: resolveSetStateAction(s.approvalStatus, action) })),
  setCloudSyncStatus: (action) =>
    set((s) => ({ cloudSyncStatus: resolveSetStateAction(s.cloudSyncStatus, action) })),
  setCloudSyncDetail: (action) =>
    set((s) => ({ cloudSyncDetail: resolveSetStateAction(s.cloudSyncDetail, action) })),
}));
