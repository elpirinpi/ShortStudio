import { useEffect, useState } from 'react';
import App from '../App';
import { supabase } from '../lib/supabase';
import { LoginScreen } from './LoginScreen';

export function LicensedStudio() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [reason, setReason] = useState('Comprobando licencia…');
  const [allowed, setAllowed] = useState(false);
  const [until, setUntil] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!supabase) { setReason('Supabase no está configurado. Contacta con administración.'); return; }
    let previous: string | null | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (previous !== undefined && previous !== next) { window.location.reload(); return; }
      previous = next; setUser(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const client = supabase;
    if (!user || !client) return;
    let alive = true;
    let serial = 0;
    let alarm: ReturnType<typeof setTimeout>;
    const deny = (message: string) => { clearTimeout(alarm); setAllowed(false); setReason(message); };
    const offline = () => { ++serial; deny('Sin conexión. Reconecta para verificar tu licencia.'); };
    const check = async () => {
      const id = ++serial;
      const started = performance.now();
      try {
        if (!navigator.onLine) { offline(); return; }
        const { data, error } = await client.rpc('studio_check_access').abortSignal(AbortSignal.timeout(9000));
        if (!alive || id !== serial) return;
        if (error) throw error;
        if (data?.status !== 'active') { deny(data?.status === 'expired' ? 'Tu licencia ha vencido.' : data?.status === 'suspended' ? 'Cuenta suspendida.' : 'Cuenta sin licencia. Contacta con administración.'); return; }
        const remaining = Date.parse(data.expires_at) - Date.parse(data.server_at) - (performance.now() - started);
        if (!Number.isFinite(remaining) || remaining <= 0) { deny('Tu licencia ha vencido.'); return; }
        setUntil(new Date(data.expires_at).toLocaleString()); setAllowed(true);
        clearTimeout(alarm);
        alarm = setTimeout(() => deny('Es necesario volver a verificar la licencia.'), Math.min(remaining, 45000));
      } catch { if (alive && serial === id) deny('No se pudo verificar la licencia. Comprueba la conexión.'); }
    };
    void check(); const timer = setInterval(check, 30000);
    window.addEventListener('offline', offline); window.addEventListener('online', check); window.addEventListener('focus', check);
    return () => { alive = false; clearTimeout(alarm); clearInterval(timer); window.removeEventListener('offline', offline); window.removeEventListener('online', check); window.removeEventListener('focus', check); };
  }, [user, attempt]);
  if (user === null) return <LoginScreen />;
  if (user && allowed) return <><App key={user} /><aside className="fixed bottom-1 right-2 z-50 pointer-events-none bg-black/80 text-white text-xs px-2">Acceso hasta {until}</aside></>;
  return <main className="min-h-screen grid place-content-center gap-4 bg-slate-950 text-white text-center"><h1>Acceso a ShortStudio</h1><p>{reason}</p>{user && <><button onClick={() => setAttempt(n => n + 1)}>Volver a comprobar</button><button onClick={() => void supabase?.auth.signOut({scope:'local'})}>Cambiar de cuenta</button></>}</main>;
}
