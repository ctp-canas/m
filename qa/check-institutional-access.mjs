import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const remote='https://matricula-auth-test.supabase.co';
const key='sb-matricula-auth-test-auth-token';
const user={id:'00000000-0000-4000-8000-000000000099',aud:'authenticated',role:'authenticated',email:'operador@example.invalid'};
const account={identification:'QAUSER01',name:'Operador ficticio',active:true,mustChangePassword:false,permissions:['students.read']};
function session(expired=false){
  const now=Math.floor(Date.now()/1000),exp=now+(expired?-30:3600);
  const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp,iat:now,aud:'authenticated',role:'authenticated'}].map(value=>Buffer.from(JSON.stringify(value)).toString('base64url')).join('.')+'.cHJ1ZWJh';
  return {access_token:token,refresh_token:'refresh-ficticio',expires_at:exp,expires_in:3600,token_type:'bearer',user};
}
const server=await createServer({mode:'test-access',server:{host:'127.0.0.1',port:0},define:{
  'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(remote),
  'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('clave-publica-de-prueba'),
}});
let browser;
try{
  await server.listen();browser=await chromium.launch();
  const fixture=new URL('qa/institutional-access.html',server.resolvedUrls.local[0]).href;
  async function open(options={}){
    const context=await browser.newContext({viewport:{width:390,height:700}}),page=await context.newPage();
    const state={refreshes:0,stallPermissions:!!options.stallPermissions};
    await context.route('https://**/*',async route=>{
      const target=new URL(route.request().url());
      assert.equal(target.origin,remote,'La prueba no puede contactar un backend real.');
      const fulfill=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body:JSON.stringify(body)});
      if(route.request().method()==='OPTIONS')return fulfill({});
      if(target.pathname==='/auth/v1/token'){
        state.refreshes++;if(options.stallRefresh)return;return fulfill(session());
      }
      if(target.pathname==='/auth/v1/user')return fulfill(user);
      if(target.pathname==='/auth/v1/logout')return fulfill({});
      if(target.pathname==='/functions/v1/login-by-id'){
        assert.equal(route.request().headers().authorization,undefined,'El ingreso nuevo no debe depender del token anterior.');
        if(options.stallLogin)return;
        if(options.busyLogin)return fulfill({error:'Servicio saturado'},503);
        const credentials=route.request().postDataJSON();
        return credentials.identification==='QAUSER01'&&credentials.password==='Contraseña ficticia 2027'
          ?fulfill({session:session()}):fulfill({error:'Acceso rechazado'},401);
      }
      if(target.pathname==='/rest/v1/rpc/current_account'){
        if(state.stallPermissions)return;return fulfill({...account,active:!options.denied});
      }
      if(target.pathname==='/rest/v1/rpc/report_permissions')return fulfill({artwork:true,editArtwork:false,transfers:true});
      throw Error('Solicitud inesperada en la prueba: '+target.pathname);
    });
    await page.addInitScript(({key,stored,holdLock})=>{
      if(!sessionStorage.getItem('qa-seeded')){
        sessionStorage.setItem('qa-seeded','true');localStorage.setItem('otra-aplicacion','conservar');
        if(stored)localStorage.setItem(key,JSON.stringify(stored));
      }
      if(holdLock)void navigator.locks.request('lock:'+key,()=>new Promise(()=>{}));
    },{key,stored:options.stored,holdLock:options.holdLock});
    if(options.clock)await page.clock.install();
    await page.goto(fixture);return {page,context,state};
  }
  const authorized=page=>page.getByRole('heading',{name:'Acceso de prueba autorizado'});

  let test=await open({holdLock:true});
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).waitFor();
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).fill('QAUSER01');
  await test.page.getByLabel('Contraseña',{exact:true}).fill('Contraseña incorrecta');
  await test.page.getByRole('button',{name:'Ingresar',exact:true}).click();
  await test.page.getByRole('alert').waitFor();assert.equal(await authorized(test.page).count(),0);
  await test.page.getByLabel('Contraseña',{exact:true}).fill('Contraseña ficticia 2027');
  await test.page.getByRole('button',{name:'Ingresar',exact:true}).click();
  await authorized(test.page).waitFor({timeout:5000});
  console.log('Correcto: un bloqueo Web Lock antiguo no detiene el inicio; credenciales incorrectas se rechazan y las válidas permiten entrar.');
  await test.context.close();

  test=await open({stallRefresh:true});
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).waitFor();
  // Another open tab can leave an expired session after the login form renders.
  // The new password request must not wait for that session's stalled refresh.
  await test.page.evaluate(({key,stored})=>localStorage.setItem(key,JSON.stringify(stored)),{key,stored:session(true)});
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).fill('QAUSER01');
  await test.page.getByLabel('Contraseña',{exact:true}).fill('Contraseña ficticia 2027');
  await test.page.getByRole('button',{name:'Ingresar',exact:true}).click();
  await authorized(test.page).waitFor({timeout:5000});
  assert.equal(test.state.refreshes,0);
  console.log('Correcto: una sesión anterior vencida no impide enviar un ingreso nuevo ni provoca una renovación previa.');
  await test.context.close();

  test=await open({stored:session(true),holdLock:true});
  await authorized(test.page).waitFor({timeout:5000});assert.equal(test.state.refreshes,1);
  await test.page.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).waitFor();
  assert.equal(await test.page.evaluate(key=>localStorage.getItem(key),key),null);
  assert.equal(await test.page.evaluate(()=>localStorage.getItem('otra-aplicacion')),'conservar');
  console.log('Correcto: una sesión vencida se renueva en StrictMode y se puede cerrar sin afectar otros sistemas.');
  await test.context.close();

  test=await open({stored:session(true),stallRefresh:true,clock:true});
  await test.page.getByText('Verificando su sesión…',{exact:true}).waitFor();
  await test.page.clock.runFor(15_100);
  await test.page.getByRole('button',{name:'Reintentar acceso',exact:true}).waitFor();
  assert.equal(await authorized(test.page).count(),0);
  await test.page.getByRole('button',{name:'Restablecer acceso en este navegador',exact:true}).click();
  await test.page.clock.runFor(4100);
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).waitFor();
  assert.equal(await test.page.evaluate(key=>localStorage.getItem(key),key),null);
  console.log('Correcto: una renovación sin respuesta ofrece recuperación a los 15 segundos y permite volver al ingreso.');
  await test.context.close();

  test=await open({stored:session(),stallPermissions:true,clock:true});
  await test.page.getByText('Consultando sus permisos…',{exact:true}).waitFor();
  await test.page.clock.runFor(15_100);
  await test.page.getByRole('button',{name:'Reintentar acceso',exact:true}).waitFor();
  assert.equal(await authorized(test.page).count(),0);test.state.stallPermissions=false;
  await test.page.getByRole('button',{name:'Reintentar acceso',exact:true}).click();
  await authorized(test.page).waitFor({timeout:5000});
  console.log('Correcto: los permisos detenidos no conceden acceso y pueden consultarse nuevamente sin borrar la sesión.');
  await test.context.close();

  test=await open({stored:session(),denied:true});
  await test.page.getByRole('alert').waitFor();assert.equal(await authorized(test.page).count(),0);
  console.log('Correcto: una cuenta no autorizada continúa bloqueada.');
  await test.context.close();

  test=await open({stallLogin:true,clock:true});
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).fill('QAUSER01');
  await test.page.getByLabel('Contraseña',{exact:true}).fill('Contraseña ficticia 2027');
  await test.page.getByRole('button',{name:'Ingresar',exact:true}).click();
  await test.page.getByRole('button',{name:'Procesando…',exact:true}).waitFor();
  await test.page.clock.runFor(20_100);
  await test.page.getByRole('alert').filter({hasText:'El servidor está tardando demasiado'}).waitFor();
  assert.equal(await test.page.getByRole('button',{name:'Ingresar',exact:true}).isEnabled(),true);
  assert.equal(await authorized(test.page).count(),0);
  console.log('Correcto: el ingreso sin respuesta deja de mostrar Procesando y permite recuperarse sin instalar una sesión tardía.');
  await test.context.close();

  test=await open({busyLogin:true});
  await test.page.getByRole('textbox',{name:'Cédula de usuario'}).fill('QAUSER01');
  await test.page.getByLabel('Contraseña',{exact:true}).fill('Contraseña ficticia 2027');
  await test.page.getByRole('button',{name:'Ingresar',exact:true}).click();
  await test.page.getByRole('alert').filter({hasText:'se encuentra saturado'}).waitFor();
  assert.equal(await test.page.getByRole('button',{name:'Ingresar',exact:true}).isEnabled(),true);
  console.log('Correcto: un servidor saturado muestra un error de servicio, sin atribuirlo a la contraseña.');
  await test.context.close();
}finally{await browser?.close();await server.close()}
