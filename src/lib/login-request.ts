export const loginBusyMessage='El servidor está tardando demasiado o se encuentra saturado. Espere unos minutos antes de intentar ingresar nuevamente.';
type LoginSession={access_token:string;refresh_token:string};
type LoginPort={
  invoke:(body:{identification:string;password:string},signal:AbortSignal)=>PromiseLike<{data:{session?:LoginSession}|null;error:unknown}>;
  install:(session:LoginSession)=>PromiseLike<{error:unknown}>;
};
export async function requestInstitutionalLogin(port:LoginPort,identification:string,password:string,timeout=20_000){
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const result=await Promise.race([
      Promise.resolve().then(()=>port.invoke({identification,password},controller.signal)),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error(loginBusyMessage))},timeout)}),
    ]);
    if(controller.signal.aborted)throw Error(loginBusyMessage);
    if(result.error){
      const response=(result.error as {context?:unknown}).context;
      if(response instanceof Response&&(response.status===429||response.status>=500))throw Error(loginBusyMessage);
      if(response instanceof Response&&response.status===401)throw Error('No se pudo iniciar sesión. Verifique su cédula y contraseña. Si ya realizó varios intentos, espere 15 minutos.');
      throw Error('No se pudo conectar con el servidor. Espere unos minutos antes de intentar nuevamente.');
    }
    if(!result.data?.session)throw Error('No se pudo iniciar sesión. Verifique su cédula y contraseña.');
    clearTimeout(timer);
    const {error}=await port.install(result.data.session);
    if(error)throw Error('No se pudo establecer la sesión. Espere unos minutos antes de intentar nuevamente.');
  }finally{clearTimeout(timer)}
}

// Bound Auth's network requests too: installing a valid token performs a user
// lookup, which must not leave the form waiting when the service is saturated.
export function authTimeoutFetch(url:string,request:typeof fetch=globalThis.fetch,timeout=10_000):typeof fetch{
  const origin=new URL(url).origin;
  return async(input,init)=>{
    const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
    if(target.origin!==origin||!target.pathname.startsWith('/auth/v1/'))return request(input,init);
    const controller=new AbortController();
    const signal=init?.signal??(input instanceof Request?input.signal:undefined);
    const timer=setTimeout(()=>controller.abort(),timeout);
    try{return await request(input,{...init,signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal})}
    finally{clearTimeout(timer)}
  };
}
