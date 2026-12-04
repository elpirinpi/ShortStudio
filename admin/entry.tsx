import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OwnerPanel } from '../src/components/OwnerPanel';
import { LoginScreen } from '../src/components/LoginScreen';
import { supabase } from '../src/lib/supabase';
import '../src/index.css';
function Admin() {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    const sub = supabase?.auth.onAuthStateChange((_e, s) => setEmail(s?.user.email ?? null));
    return () => sub?.data.subscription.unsubscribe();
  }, []);
  if (!supabase)
    return <main>Falta la configuración pública de ShortStudio. Reinstala el administrador.</main>;
  if (!email) return <LoginScreen />;
  return (
    <main className="min-h-screen bg-slate-950 text-white p-8 space-y-4">
      <h1 className="text-2xl">ShortStudio Admin</h1>
      <p>Sesión: {email}</p>
      <p>Si tienes permiso, aparecerá el botón «Administrar licencias».</p>
      <button onClick={() => void supabase?.auth.signOut({ scope: 'local' })}>Cerrar sesión</button>
      <OwnerPanel />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Admin />);
