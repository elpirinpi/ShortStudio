import { useCallback, useEffect } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/authStore';

/**
 * Sesión de Supabase: carga la sesión inicial, escucha los cambios de
 * autenticación y expone el cierre de sesión. La sesión vive en el store de
 * autenticación (Zustand).
 */
export function useAuthSession(notify: (msg: string) => void) {
  const setAuthSession = useAuthStore((s) => s.setAuthSession);
  const setAuthLoading = useAuthStore((s) => s.setAuthLoading);
  const setApprovalStatus = useAuthStore((s) => s.setApprovalStatus);

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setAuthSession(data.session ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        if (mounted) setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setAuthSession(session ?? null);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [setAuthLoading, setAuthSession]);

  const handleSignOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    setAuthSession(null);
    setApprovalStatus('checking');
    notify('Sesión cerrada');
  }, [notify, setApprovalStatus, setAuthSession]);

  return { handleSignOut };
}
