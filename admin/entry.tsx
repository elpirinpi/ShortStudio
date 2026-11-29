import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OwnerPanel } from '../src/components/OwnerPanel';
import { LoginScreen } from '../src/components/LoginScreen';
import { supabase } from '../src/lib/supabase';
import { Directory } from './Directory';
import '../src/index.css';
import './directory.css';
function Admin(){
 const [uid,user]=useState<string|null>(null); const [permit,setPermit]=useState<'loading'|'denied'|'owner'>('loading'); const [refresh,retry]=useState(0); const [licenses,tab]=useState(false);
 useEffect(()=>{const sub=supabase?.auth.onAuthStateChange((_e,s)=>user(s?.user.id??null));return ()=>sub?.data.subscription.unsubscribe();},[]);
 useEffect(()=>{let alive=true;setPermit('loading');tab(false);if(uid)supabase?.rpc('studio_is_owner').then(({data,error})=>{if(alive)setPermit(!error&&data===true?'owner':'denied');});return ()=>{alive=false;};},[uid,refresh]);
 if(!supabase)return <p>Falta la configuración del proyecto.</p>; if(!uid)return <LoginScreen/>;
 return <main className="directory"><header><div><small>SHORTSTUDIO / ADMINISTRACIÓN</small><h1>Centro de cuentas</h1></div><button onClick={()=>void supabase?.auth.signOut({scope:'local'})}>Cerrar sesión</button></header>{permit==='owner'?<><nav><button aria-pressed={!licenses} onClick={()=>tab(false)}>Cuentas</button><button aria-pressed={licenses} onClick={()=>tab(true)}>Licencias y pruebas</button></nav>{licenses?<section><h2>Licencias y pruebas</h2><OwnerPanel/></section>:<Directory key={uid}/>}</>:<section role="status">{permit==='loading'?'Verificando permisos…':'No se pudo autorizar esta sesión.'} <button onClick={()=>retry(n=>n+1)}>Reintentar</button></section>}</main>;
}
createRoot(document.getElementById('root')!).render(<Admin/>);
