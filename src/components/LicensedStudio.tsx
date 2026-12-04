import { useEffect, useState } from 'react';
import App from '../App';
import { supabase } from '../lib/supabase';
import { LoginScreen } from './LoginScreen';
import {
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_URL,
  licenseBlockContent,
  type LicenseBlockKind,
} from './licenseBlock';

interface BlockState {
  kind: LicenseBlockKind;
  text: string;
}

export function LicensedStudio() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [block, setBlock] = useState<BlockState>({ kind: 'info', text: 'Comprobando licencia…' });
  const [allowed, setAllowed] = useState(false);
  const [until, setUntil] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!supabase) {
      setBlock({
        kind: 'info',
        text: 'Supabase no está configurado. Contacta con administración.',
      });
      return;
    }
    let previous: string | null | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (previous !== undefined && previous !== next) {
        window.location.reload();
        return;
      }
      previous = next;
      setUser(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const client = supabase;
    if (!user || !client) return;
    let alive = true;
    let serial = 0;
    let alarm: ReturnType<typeof setTimeout>;
    const deny = (text: string, kind: LicenseBlockKind = 'info') => {
      clearTimeout(alarm);
      setAllowed(false);
      setBlock({ kind, text });
    };
    const offline = () => {
      ++serial;
      deny('Sin conexión. Reconecta para verificar tu licencia.');
    };
    const check = async () => {
      const id = ++serial;
      const started = performance.now();
      try {
        if (!navigator.onLine) {
          offline();
          return;
        }
        const { data, error } = await client
          .rpc('studio_check_access')
          .abortSignal(AbortSignal.timeout(9000));
        if (!alive || id !== serial) return;
        if (error) throw error;
        if (data?.status !== 'active') {
          deny(
            data?.status === 'expired'
              ? 'Tu licencia ha vencido.'
              : data?.status === 'suspended'
                ? 'Cuenta suspendida.'
                : 'Cuenta sin licencia.',
            data?.status === 'expired'
              ? 'expired'
              : data?.status === 'suspended'
                ? 'suspended'
                : 'none',
          );
          return;
        }
        const remaining =
          Date.parse(data.expires_at) - Date.parse(data.server_at) - (performance.now() - started);
        if (!Number.isFinite(remaining) || remaining <= 0) {
          deny('Tu licencia ha vencido.', 'expired');
          return;
        }
        setUntil(new Date(data.expires_at).toLocaleString());
        setAllowed(true);
        clearTimeout(alarm);
        alarm = setTimeout(
          () => deny('Es necesario volver a verificar la licencia.'),
          Math.min(remaining, 45000),
        );
      } catch {
        if (alive && serial === id)
          deny('No se pudo verificar la licencia. Comprueba la conexión.');
      }
    };
    void check();
    const timer = setInterval(check, 30000);
    window.addEventListener('offline', offline);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    return () => {
      alive = false;
      clearTimeout(alarm);
      clearInterval(timer);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
    };
  }, [user, attempt]);
  if (user === null) return <LoginScreen />;
  if (user && allowed)
    return (
      <>
        <App key={user} />
        <aside className="fixed bottom-1 right-2 z-50 pointer-events-none bg-black/80 text-white text-xs px-2">
          Acceso hasta {until}
        </aside>
      </>
    );
  const content = licenseBlockContent(block.kind);
  return (
    <main className="min-h-screen grid place-items-center bg-slate-950 p-4 text-white">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center shadow-2xl sm:p-8">
        <div
          aria-hidden="true"
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-indigo-500/40 bg-indigo-600/20"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-7 w-7 text-indigo-300"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.8}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"
            />
          </svg>
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{content.title}</h1>
          <p className="text-slate-300">{content.body ?? block.text}</p>
        </div>
        {content.showContact && (
          <div className="space-y-2">
            <a
              className="block rounded bg-emerald-600 px-4 py-3 font-semibold text-white hover:bg-emerald-500"
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
            >
              Contactar por WhatsApp
            </a>
            <p className="text-sm text-slate-400">WhatsApp: {SUPPORT_WHATSAPP_DISPLAY}</p>
          </div>
        )}
        {user && (
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="rounded border border-indigo-500 bg-indigo-700 px-3 py-2 hover:bg-indigo-600"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Volver a comprobar
            </button>
            <button
              type="button"
              className="rounded border border-slate-600 bg-slate-800 px-3 py-2 hover:bg-slate-700"
              onClick={() => void supabase?.auth.signOut({ scope: 'local' })}
            >
              Cambiar de cuenta
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
