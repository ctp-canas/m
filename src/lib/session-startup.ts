import type {AuthChangeEvent,Session} from '@supabase/supabase-js';

export const ACCESS_WAIT_MS=15_000;
export const sessionWaitMessage='La comprobación de su sesión tardó demasiado. Reintente el acceso o restablezca el acceso en este navegador.';
type SessionAuth={
  getSession:()=>Promise<{data:{session:Session|null};error:unknown}>;
  onAuthStateChange:(callback:(event:AuthChangeEvent,session:Session|null)=>void)=>{data:{subscription:{unsubscribe:()=>void}}};
};

// Both SDK entry points can settle first. Never let an older getSession result
// replace a newer sign-in/sign-out event, or update an unmounted screen.
export function observeSession(auth:SessionAuth,onSession:(session:Session|null)=>void,onError:(message:string)=>void,timeout=ACCESS_WAIT_MS){
  let active=true,version=0;
  const timer=setTimeout(()=>{if(active){version++;onError(sessionWaitMessage)}},timeout);
  const deliver=(session:Session|null)=>{
    if(!active)return;
    version++;clearTimeout(timer);onSession(session);
  };
  const {data:{subscription}}=auth.onAuthStateChange((_event,session)=>deliver(session));
  const requestedAt=version;
  void Promise.resolve().then(()=>auth.getSession()).then(({data,error})=>{
    if(!active||version!==requestedAt)return;
    if(error)throw error;
    deliver(data.session);
  }).catch(()=>{
    if(active&&version===requestedAt){version++;clearTimeout(timer);onError('No se pudo comprobar su sesión. Revise la conexión y reintente el acceso.')}
  });
  return ()=>{active=false;clearTimeout(timer);subscription.unsubscribe()};
}

// Use only for access reads. Timeouts abort the read and prevent late results
// from installing permissions after a retry or a local sign-out.
export async function readAccess<T>(read:(signal:AbortSignal)=>PromiseLike<T>,timeout=ACCESS_WAIT_MS,message='La consulta de sus permisos tardó demasiado. Reintente el acceso.'):Promise<T>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([
      Promise.resolve().then(()=>read(controller.signal)),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>{
        controller.abort();reject(Error(message));
      },timeout)}),
    ]);
  }finally{clearTimeout(timer)}
}
