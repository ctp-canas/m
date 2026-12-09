import {cors} from '../_shared/cors.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';

// No credentials, identifiers or request bodies are logged.
const backendFetch:typeof fetch=async(input,init)=>{
  const timeout=AbortSignal.timeout(8000);
  return fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,timeout]):timeout});
};
Deno.serve(async request=>{
  const {headers,allowed}=cors(request);
  if(!allowed)return new Response(null,{status:403});
  if(request.method==='OPTIONS')return new Response(null,{headers});
  if(request.method!=='POST')return new Response(null,{status:405,headers});
  const deny=()=>new Response(JSON.stringify({error:'No se pudo iniciar sesión. Verifique los datos o inténtelo más tarde.'}),{status:401,headers});
  const unavailable=()=>new Response(JSON.stringify({error:'El servicio de acceso se encuentra temporalmente saturado. Espere unos minutos antes de intentar nuevamente.'}),{status:503,headers:{...headers,'Retry-After':'60'}});
  if(Number(request.headers.get('content-length')||0)>4096)return deny();
  let body;
  try{body=await request.json()}catch{return deny()}
  if(typeof body?.identification!=='string'||! /^[a-zA-Z0-9-]{5,25}$/.test(body.identification)||typeof body.password!=='string'||body.password.length>128)return deny();
  try{
    const url=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_ANON_KEY')!,secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:backendFetch}};
    const admin=createClient(url,secret,options);
    const {data:gate,error}=await admin.rpc('login_gate',{identity_number:body.identification});
    if(error)return unavailable();
    if(!gate?.[0]?.allowed)return deny();
    const client=createClient(url,key,options);
    const {data,error:authError}=await client.auth.signInWithPassword({email:gate[0].email,password:body.password});
    if(authError)return !authError.status||authError.status>=500?unavailable():deny();
    if(!data.session)return deny();
    return new Response(JSON.stringify({session:{access_token:data.session.access_token,refresh_token:data.session.refresh_token}}),{headers});
  }catch{return unavailable()}
});
