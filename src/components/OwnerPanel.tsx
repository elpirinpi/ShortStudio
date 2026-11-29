import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

type Account = { account_id: string; email: string; state: string; expires_at: string | null };
const labels: Record<string,string> = { none:'Sin licencia', waiting:'Prueba pendiente de primer acceso', expired:'Vencida', suspended:'Suspendida', trial:'En prueba', paid:'Licencia activa' };
const control = 'rounded bg-slate-800 border border-slate-600 px-3 py-2 disabled:opacity-50';

export function OwnerPanel() {
  const [owner,setOwner] = useState(false);
  const [open,setOpen] = useState(false);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let generation = 0; let disposed = false; let timer: ReturnType<typeof setTimeout>;
    const { data } = client.auth.onAuthStateChange((_event,session) => {
      const check = ++generation; clearTimeout(timer);
      if (!session) { setOwner(false); setOpen(false); return; }
      // Run outside the auth listener so the RPC can acquire its session lock.
      timer = setTimeout(async () => {
        const { data: allowed,error } = await client.rpc('studio_is_owner');
        if (!disposed && check===generation) { setOwner(!error && allowed===true); if (error || allowed!==true) setOpen(false); }
      },0);
    });
    return () => { disposed=true; clearTimeout(timer); data.subscription.unsubscribe(); };
  },[]);
  if (!owner) return null;
  if (!open) return <button className="fixed top-2 right-2 z-50 rounded bg-indigo-700 text-white px-3 py-2" onClick={()=>setOpen(true)}>Administrar licencias</button>;
  return <Panel close={()=>setOpen(false)} />;
}

function Panel({close}:{close:()=>void}) {
  const [query,setQuery]=useState(''); const [rows,setRows]=useState<Account[]>([]);
  const [selected,select]=useState<Account|null>(null); const [loading,setLoading]=useState(false);
  const [msg,message]=useState(''); const [error,setError]=useState(''); const [revision,refresh]=useState(0);
  const [qty,setQty]=useState('2'); const [unit,setUnit]=useState(60); const [months,setMonths]=useState(1);
  const [busy,setBusy]=useState(false); const lock=useRef(false);
  const retry=useRef<{key:string;id:string}|null>(null);
  useEffect(()=>{ let alive=true; setLoading(true); setError(''); const timer=setTimeout(async()=>{
    const result=await supabase!.rpc('studio_panel_accounts',{search_text:query});
    if(!alive)return; setLoading(false); if(result.error){setRows([]);setError('No se pudieron cargar las cuentas. Comprueba tu conexión y permiso.');} else setRows(result.data ?? []);
  },200); return ()=>{alive=false;clearTimeout(timer);}; },[query,revision]);
  const minutes=Number(qty)*unit;
  async function change(action:string,amount:number,description:string){
    if(!selected || lock.current || !window.confirm(`${description}\nCuenta: ${selected.email}`))return;
    lock.current=true; setBusy(true); message(''); setError('');
    const key=JSON.stringify([selected.account_id,action,amount]);
    try {
      if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID()};
      const result=await supabase!.rpc('studio_panel_change',{request_id:retry.current.id,target:selected.account_id,action,amount});
      if(result.error)throw result.error;
      retry.current=null; message(`Cambio guardado para ${selected.email}.`); select(null); refresh(x=>x+1);
    } catch {setError('No se pudo confirmar el cambio. Reintenta la misma acción o actualiza la lista para comprobar el estado.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <main aria-label="Administración de licencias" className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950 text-white p-6"><div className="max-w-3xl mx-auto space-y-4"><header className="flex justify-between items-center"><h1 className="text-2xl font-bold">Administrar licencias</h1><button className={control} disabled={busy} onClick={close}>Cerrar panel</button></header>
    <label className="block">Buscar por correo<input className={control+' block w-full'} disabled={busy} value={query} placeholder="Escribe un correo" onChange={e=>{setQuery(e.target.value);select(null);}} /></label>
    <button className={control} disabled={busy} onClick={()=>{select(null);refresh(x=>x+1);}}>Actualizar lista</button>
    {msg && <p role="status">{msg}</p>}{error && <p role="alert" className="text-amber-300">{error}</p>}
    {loading?<p>Cargando…</p>:<ul>{rows.map(a=><li key={a.account_id}><button className={control+' w-full text-left my-1'} disabled={busy} onClick={()=>{select(a);message('');setError('');}}>{a.email} — {labels[a.state] ?? a.state}{a.expires_at && ` · Vencimiento: ${new Date(a.expires_at).toLocaleString()}`}</button></li>)}</ul>}
    {!loading && !error && rows.length===0 && <p>No se encontraron cuentas.</p>}{rows.length===50 && <p>Se muestran hasta 50 cuentas. Escribe un correo más específico.</p>}
    {selected && <fieldset disabled={busy} className="rounded border border-slate-600 p-4 space-y-4"><legend>{selected.email}</legend>
      {selected.state==='none' && <div className="flex flex-wrap gap-2 items-center"><label>Duración de prueba <input className={control+' w-20'} type="number" min={1} value={qty} onChange={e=>setQty(e.target.value)}/></label><select aria-label="Unidad" className={control} value={unit} onChange={e=>setUnit(Number(e.target.value))}><option value={1}>minutos</option><option value={60}>horas</option><option value={1440}>días</option></select><button className={control} disabled={!Number.isInteger(Number(qty)) || minutes<1 || minutes>525600} onClick={()=>void change('trial',minutes,`¿Dar una prueba de ${qty} ${unit===1?'minutos':unit===60?'horas':'días'} desde el primer acceso?`)}>Dar prueba</button></div>}
      <div className="flex gap-2"><select aria-label="Meses" className={control} value={months} onChange={e=>setMonths(Number(e.target.value))}>{[1,2,3,6].map(n=><option key={n} value={n}>{n} {n===1?'mes':'meses'}</option>)}</select><button className={control} onClick={()=>void change('renew',months,`¿Añadir ${months} mes(es) a la licencia?`)}>Dar o renovar licencia</button></div>
      {selected.state!=='none' && <button className={control} onClick={()=>void change(selected.state==='suspended'?'resume':'suspend',0,selected.state==='suspended'?'¿Quitar la suspensión sin modificar el vencimiento?':'¿Suspender el acceso sin borrar los proyectos?')}>{selected.state==='suspended'?'Quitar suspensión':'Suspender acceso'}</button>}
    </fieldset>}
  </div></main>;
}
