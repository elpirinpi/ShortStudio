// Privileged Auth calls are made only after a user-scoped identity and owner check.
const base=Deno.env.get('SUPABASE_URL');
const anon=Deno.env.get('SUPABASE_ANON_KEY');
const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(status,data)=>Response.json(data,{status,headers:cors});
Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{headers:cors});
  if(req.method!=='POST')return reply(405,{error:'Método no permitido'});
  const token=req.headers.get('Authorization'); if(!token?.startsWith('Bearer '))return reply(401,{error:'Inicia sesión'});
  try {
    const headers={apikey:anon,Authorization:token,'Content-Type':'application/json'};
    const user=await fetch(base+'/auth/v1/user',{headers}); if(!user.ok)return reply(401,{error:'Sesión no válida'});
    const caller=await user.json(); const owner=await fetch(base+'/rest/v1/rpc/studio_is_owner',{method:'POST',headers,body:'{}'});
    if(!owner.ok || await owner.json()!==true)return reply(403,{error:'Solo administración'});
    const b=await req.json(); const action=b?.action;
    const admin=(suffix,method='GET',body)=>fetch(base+'/auth/v1/admin/users'+suffix,{method,headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    if(action==='list'){
      const page=Number(b.page??1); if(!Number.isSafeInteger(page)||page<1||page>100000)return reply(400,{error:'Página no válida'});
      const result=await admin('?page='+page+'&per_page=50');if(!result.ok)return reply(502,{error:'No se pudo listar'});
      const {users}=await result.json();return reply(200,{users:users.map(u=>({id:u.id,email:u.email,banned:Date.parse(u.banned_until)>Date.now(),self:u.id===caller.id}))});
    }
    if(action==='create'){
      if(typeof b.email!=='string'||!/^\S+@\S+\.\S+$/.test(b.email)||typeof b.password!=='string'||b.password.length<12||b.password.length>128)return reply(400,{error:'Correo no válido o contraseña fuera de 12–128 caracteres'});
      const result=await admin('','POST',{email:b.email.trim(),password:b.password,email_confirm:true});return result.ok?reply(201,{ok:true}):reply(400,{error:'No se pudo crear. Comprueba el correo, duplicados y la política de contraseña.'});
    }
    if(!['ban','unban','delete'].includes(action)||typeof b.target!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b.target))return reply(400,{error:'Acción o cuenta no válida'});
    if(b.target.toLowerCase()===caller.id.toLowerCase())return reply(403,{error:'No puedes modificar tu propia cuenta desde aquí'});
    const path='/'+b.target; const lookup=await admin(path);if(!lookup.ok)return reply(404,{error:'Cuenta no disponible'});
    const target=await lookup.json(); if(!target.email||target.email!==b.confirmEmail)return reply(409,{error:'El correo no coincide; actualiza la lista'});
    const result=action==='delete'?await admin(path,'DELETE'):await admin(path,'PUT',{ban_duration:action==='ban'?'876000h':'none'});
    return result.ok?reply(200,{ok:true}):reply(409,{error:'Auth no pudo aplicar la operación. Actualiza antes de reintentar.'});
  } catch {return reply(400,{error:'No se pudo completar la petición'});}
});
