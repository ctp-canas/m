import {afterEach,expect,it,vi} from 'vitest';
import {authTimeoutFetch,loginBusyMessage,requestInstitutionalLogin} from '../src/lib/login-request';
import {reportRights,adoptReportClient,clearReportSession,getReportSession} from '../src/lib/report-backend';
const session={access_token:'token-ficticio',refresh_token:'refresh-ficticio'};
afterEach(()=>{vi.useRealTimers();clearReportSession()});

it('un ingreso sin respuesta se cancela y no instala una sesión que llegue después',async()=>{
  vi.useFakeTimers();let signal!:AbortSignal,resolve!:(value:{data:{session:typeof session};error:null})=>void;
  const install=vi.fn();
  const result=requestInstitutionalLogin({invoke:(_body,current)=>{signal=current;return new Promise(complete=>{resolve=complete})},install},'QATEST01','Contraseña ficticia');
  const rejected=expect(result).rejects.toThrow(loginBusyMessage);
  await vi.advanceTimersByTimeAsync(20_000);await rejected;expect(signal.aborted).toBe(true);
  resolve({data:{session},error:null});await vi.advanceTimersByTimeAsync(0);expect(install).not.toHaveBeenCalled();
});
it('distingue saturación del servidor y credenciales rechazadas sin reintentar solicitudes',async()=>{
  const install=vi.fn(),invoke=vi.fn().mockResolvedValue({data:null,error:{context:new Response(null,{status:503})}});
  await expect(requestInstitutionalLogin({invoke,install},'QATEST01','Prueba')).rejects.toThrow(loginBusyMessage);
  expect(invoke).toHaveBeenCalledOnce();expect(install).not.toHaveBeenCalled();
  invoke.mockResolvedValue({data:null,error:{context:new Response(null,{status:401})}});
  await expect(requestInstitutionalLogin({invoke,install},'QATEST01','Prueba')).rejects.toThrow('Verifique su cédula y contraseña');
});
it('establece únicamente una sesión recibida correctamente',async()=>{
  const install=vi.fn().mockResolvedValue({error:null});
  await requestInstitutionalLogin({invoke:async()=>({data:{session},error:null}),install},'QATEST01','Prueba');
  expect(install).toHaveBeenCalledExactlyOnceWith(session);
});
it('los accesos de Auth tienen un tiempo máximo y las otras solicitudes conservan su señal',async()=>{
  vi.useFakeTimers();let authSignal!:AbortSignal;
  const request=vi.fn<typeof fetch>((_input,init)=>{authSignal=init!.signal!;return new Promise((_resolve,reject)=>{authSignal.addEventListener('abort',()=>reject(new DOMException('Cancelado','AbortError')))})});
  const fetcher=authTimeoutFetch('https://prueba.supabase.co',request);
  const response=fetcher('https://prueba.supabase.co/auth/v1/user');const rejected=expect(response).rejects.toThrow('Cancelado');
  await vi.advanceTimersByTimeAsync(10_000);await rejected;expect(authSignal.aborted).toBe(true);
  const supplied=new AbortController();request.mockResolvedValue(new Response('{}'));
  await fetcher('https://prueba.supabase.co/rest/v1/students',{signal:supplied.signal});
  expect(request.mock.calls.at(-1)![1]!.signal).toBe(supplied.signal);
});
it('los permisos de informes coinciden con las reglas del servidor, incluyendo el administrador',()=>{
  expect(reportRights([])).toEqual({artwork:false,editArtwork:false,transfers:false});
  expect(reportRights(['students.read'])).toEqual({artwork:true,editArtwork:false,transfers:false});
  expect(reportRights(['students.read','reports.read'])).toEqual({artwork:true,editArtwork:false,transfers:true});
  expect(reportRights(['*'])).toEqual({artwork:true,editArtwork:true,transfers:true});
});
it('reutiliza permisos recién verificados sin otra consulta ni permitir una cuenta sin derechos',async()=>{
  const rpc=vi.fn(),client={rpc,auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe:vi.fn()}}})}} as unknown as Parameters<typeof adoptReportClient>[0];
  await adoptReportClient(client,()=>true,undefined,['students.read']);
  expect(rpc).not.toHaveBeenCalled();expect(getReportSession()?.artwork).toBe(true);clearReportSession();
  await expect(adoptReportClient(client,()=>true,undefined,[])).rejects.toThrow('La cuenta no tiene acceso');
  expect(getReportSession()).toBeNull();
});
