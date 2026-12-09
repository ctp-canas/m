import {afterEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {transformWithEsbuild} from 'vite';
let serial=0;
afterEach(()=>vi.unstubAllGlobals());
async function setup(gate:{data:unknown;error:unknown},auth={data:{session:{access_token:'token-ficticio',refresh_token:'refresh-ficticio'}},error:null as null|{status:number}}){
  let handler!:(request:Request)=>Promise<Response>;
  const rpc=vi.fn().mockResolvedValue(gate),signInWithPassword=vi.fn().mockResolvedValue(auth),createClient=vi.fn(()=>({rpc,auth:{signInWithPassword}}));
  const environment:Record<string,string>={SUPABASE_URL:'https://prueba.supabase.co',SUPABASE_ANON_KEY:'publica-ficticia',SUPABASE_SERVICE_ROLE_KEY:'privada-ficticia'};
  const runtime={env:{get:(name:string)=>environment[name]},serve:(serve:typeof handler)=>{handler=serve}};
  vi.stubGlobal('__ctpEdgeFixture',{createClient,runtime});
  const cors=readFileSync('supabase/functions/_shared/cors.ts','utf8').replace('export function cors','function cors');
  const source=readFileSync('supabase/functions/login-by-id/index.ts','utf8').replace(/^import .*;\n/gm,'');
  const compiled=await transformWithEsbuild(`const {createClient,runtime:Deno}=globalThis.__ctpEdgeFixture;\n${cors}\n${source}\n// test ${serial++}`,'login-fixture.ts',{loader:'ts',target:'es2022'});
  await import(/* @vite-ignore */ 'data:text/javascript;base64,'+Buffer.from(compiled.code).toString('base64')+'#'+serial);
  const request=(body:unknown,origin='https://ctp-canas.github.io')=>handler(new Request('https://prueba.supabase.co/functions/v1/login-by-id',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  return {request,rpc,signInWithPassword,createClient};
}
it('el servicio responde 503 a un error de base de datos sin presentarlo como contraseña incorrecta',async()=>{
  const test=await setup({data:null,error:{message:'statement timeout'}});
  const response=await test.request({identification:'QATEST01',password:'Prueba'});
  expect(response.status).toBe(503);expect(response.headers.get('Retry-After')).toBe('60');
  expect((await response.json()).error).toContain('saturado');expect(test.signInWithPassword).not.toHaveBeenCalled();
});
it('el servicio mantiene el rechazo y control de intentos sin consultar una contraseña cuando la puerta lo deniega',async()=>{
  const test=await setup({data:[{allowed:false,email:'operador@example.invalid'}],error:null});
  expect((await test.request({identification:'QATEST01',password:'Prueba'})).status).toBe(401);
  expect(test.rpc).toHaveBeenCalledExactlyOnceWith('login_gate',{identity_number:'QATEST01'});expect(test.signInWithPassword).not.toHaveBeenCalled();
});
it('el servicio mantiene CORS y valida los datos antes de consultar la base',async()=>{
  const test=await setup({data:[],error:null});
  expect((await test.request({identification:'QATEST01',password:'Prueba'},'https://otro.example.invalid')).status).toBe(403);
  expect((await test.request({identification:'!',password:'Prueba'})).status).toBe(401);expect(test.rpc).not.toHaveBeenCalled();
});
it('el servicio devuelve solamente tokens después de autenticar una cuenta habilitada',async()=>{
  const test=await setup({data:[{allowed:true,email:'operador@example.invalid'}],error:null});
  const response=await test.request({identification:'QATEST01',password:'Prueba'});
  expect(response.status).toBe(200);expect(await response.json()).toEqual({session:{access_token:'token-ficticio',refresh_token:'refresh-ficticio'}});
  expect(test.signInWithPassword).toHaveBeenCalledExactlyOnceWith({email:'operador@example.invalid',password:'Prueba'});
});
