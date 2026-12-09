import {afterEach,expect,it,vi} from 'vitest';
import {createClient,type Session,type AuthChangeEvent} from '@supabase/supabase-js';
import {observeSession,readAccess,sessionWaitMessage} from '../src/lib/session-startup';
import {authStorageKey,createSessionStorage} from '../src/lib/session-logout';

const session={user:{id:'00000000-0000-4000-8000-000000000099'}} as Session;
function setup(getSession=()=>Promise.resolve({data:{session:null as Session|null},error:null as unknown})){
  let emit!:(event:AuthChangeEvent,session:Session|null)=>void;
  const unsubscribe=vi.fn(),onSession=vi.fn(),onError=vi.fn();
  const auth={getSession,onAuthStateChange:(callback:typeof emit)=>{emit=callback;return {data:{subscription:{unsubscribe}}}}};
  const stop=observeSession(auth,onSession,onError);
  return {emit,stop,unsubscribe,onSession,onError};
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

it('muestra el ingreso cuando no hay sesión y cancela la espera inicial',async()=>{
  vi.useFakeTimers();const check=setup();await vi.advanceTimersByTimeAsync(15_000);
  expect(check.onSession).toHaveBeenCalledExactlyOnceWith(null);expect(check.onError).not.toHaveBeenCalled();check.stop();
});
it('acepta un evento de sesión aunque getSession no responda y descarta su respuesta anterior',async()=>{
  vi.useFakeTimers();let resolve!:(value:{data:{session:Session|null};error:null})=>void;
  const check=setup(()=>new Promise(complete=>{resolve=complete}));
  await vi.advanceTimersByTimeAsync(0);check.emit('SIGNED_IN',session);
  resolve({data:{session:null},error:null});await vi.advanceTimersByTimeAsync(15_000);
  expect(check.onSession).toHaveBeenCalledExactlyOnceWith(session);expect(check.onError).not.toHaveBeenCalled();check.stop();
});
it('informa errores de comprobación en lugar de dejar Verificando su sesión indefinidamente',async()=>{
  vi.useFakeTimers();const check=setup(()=>Promise.reject(Error('Sin conexión')));await vi.advanceTimersByTimeAsync(0);
  expect(check.onError).toHaveBeenCalledWith(expect.stringContaining('reintente'));expect(check.onSession).not.toHaveBeenCalled();check.stop();
});
it('limita la espera y descarta un getSession tardío después del tiempo máximo',async()=>{
  vi.useFakeTimers();let resolve!:(value:{data:{session:Session|null};error:null})=>void;
  const check=setup(()=>new Promise(complete=>{resolve=complete}));
  await vi.advanceTimersByTimeAsync(14_999);expect(check.onError).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);expect(check.onError).toHaveBeenCalledExactlyOnceWith(sessionWaitMessage);
  resolve({data:{session},error:null});await vi.advanceTimersByTimeAsync(0);
  expect(check.onSession).not.toHaveBeenCalled();check.stop();
});
it('la limpieza de StrictMode o un cierre de sesión impide aplicar eventos y respuestas anteriores',async()=>{
  vi.useFakeTimers();const check=setup();check.stop();check.emit('SIGNED_IN',session);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(check.unsubscribe).toHaveBeenCalledOnce();expect(check.onSession).not.toHaveBeenCalled();expect(check.onError).not.toHaveBeenCalled();
});
it('aborta una lectura de permisos detenida y no concede acceso mediante su respuesta tardía',async()=>{
  vi.useFakeTimers();let signal!:AbortSignal,resolve!:(value:string)=>void;
  const result=readAccess(current=>{signal=current;return new Promise<string>(complete=>{resolve=complete})});
  const rejected=expect(result).rejects.toThrow('La consulta de sus permisos tardó demasiado');
  await vi.advanceTimersByTimeAsync(15_000);await rejected;expect(signal.aborted).toBe(true);
  resolve('Permiso que llegó tarde');await vi.advanceTimersByTimeAsync(0);
});
it('devuelve permisos recibidos a tiempo sin dejar un temporizador pendiente',async()=>{
  vi.useFakeTimers();expect(await readAccess(async()=>({active:true}))).toEqual({active:true});expect(vi.getTimerCount()).toBe(0);
});
it('el SDK real renueva una sesión vencida al iniciar y notifica la sesión sin bloqueos compartidos',async()=>{
  const url='https://matricula-auth-test.supabase.co',key=authStorageKey(url),values=new Map<string,string>();
  const storage=createSessionStorage(key,()=>({getItem:name=>values.get(name)??null,setItem:(name,value)=>{values.set(name,value)},removeItem:name=>{values.delete(name)}}));
  const now=Math.floor(Date.now()/1000),user={id:session.user.id,aud:'authenticated',email:'operador@example.invalid'};
  const token=(expiry:number)=>`${btoa(JSON.stringify({alg:'HS256',typ:'JWT'}))}.${btoa(JSON.stringify({sub:user.id,exp:expiry,iat:now,aud:'authenticated',role:'authenticated'}))}.cHJ1ZWJh`;
  storage.setItem(key,JSON.stringify({access_token:token(now-30),refresh_token:'refresh-ficticio',expires_at:now-30,expires_in:3600,token_type:'bearer',user}));
  const request=vi.fn(async()=>new Response(JSON.stringify({access_token:token(now+3600),refresh_token:'refresh-ficticio-renovado',expires_at:now+3600,expires_in:3600,token_type:'bearer',user}),{status:200,headers:{'Content-Type':'application/json'}}));
  const client=createClient(url,'clave-publica-de-prueba',{auth:{storage,storageKey:key,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:request}});
  let stop=()=>{};
  try{
    const result=await new Promise<Session|null>((resolve,reject)=>{stop=observeSession(client.auth,resolve,reject,2000)});
    expect(result?.user.id).toBe(user.id);expect(request).toHaveBeenCalledOnce();
    expect(JSON.parse(storage.getItem(key)!).refresh_token).toBe('refresh-ficticio-renovado');
  }finally{stop();client.auth.dispose()}
});
