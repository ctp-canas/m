import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import pg from 'pg';
import {createServer} from 'vite';

// This test may only run on a disposable local database, never on Supabase.
const connectionString=process.env.TEST_DATABASE_URL;
assert(connectionString,'Defina TEST_DATABASE_URL para una base local de pruebas.');
const url=new URL(connectionString);
assert(['localhost','127.0.0.1','postgres'].includes(url.hostname)&&url.pathname==='/ctp_concurrency_test','La prueba requiere una base local llamada ctp_concurrency_test.');
const clients=[];
const connect=async()=>{const client=new pg.Client({connectionString});await client.connect();clients.push(client);return client};
const vite=await createServer();
let admin;
try{
  const {concurrentApplicationChanges}=await vite.ssrLoadModule('/src/application-changes.ts');
  const {blankStudent,blankEnrollment}=await vite.ssrLoadModule('/src/domain.ts');
  admin=await connect();
  assert.equal((await admin.query("select to_regclass('public.students') present")).rows[0].present,null,'La base debe estar vacía.');
  await admin.query(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
    create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,name text,owner uuid,owner_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,service_role;grant select,insert,update on storage.objects to authenticated;grant select,update on storage.objects to service_role;`);
  for(const file of (await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql')).sort())await admin.query(await readFile('supabase/migrations/'+file,'utf8'));
  const actors=Array.from({length:12},()=>randomUUID());
  for(const [index,id] of actors.entries()){
    await admin.query('insert into auth.users(id,email) values($1,$2)',[id,`operator${index}@example.invalid`]);
    await admin.query(`insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
      values($1,$2,$3,'Operador ficticio',false,$4)`,[id,`QAPARALLEL${index}`,`operator${index}@example.invalid`,index===0?['*']:['students.read','students.write','medical.read','medical.write','configuration.read','audit.read','enrollments.confirm']]);
  }
  await admin.query("select set_config('request.jwt.claim.sub',$1,false)",[actors[0]]);
  await admin.query("insert into public.academic_years values(2027,'Abierto');insert into public.academic_groups(year,grade,section,subgroup,capacity) values(2027,8,1,'A',17),(2027,8,1,'B',17)");
  const fixturePhoto='data:image/jpeg;base64,'+randomBytes(1024*1024).toString('base64');
  await admin.query(`insert into public.students(identification,id_type,name,surname1,birthdate,details)
    select 'QAFIXTURE'||n,'Prueba','Estudiante ficticio','Prueba '||n,'2012-01-01',jsonb_build_object('phone','','guardians','[]'::jsonb,'departureContacts','[]'::jsonb,'photo',case when n=1 then $1 else null end)
    from generate_series(1,691) n`,[fixturePhoto]);
  await admin.query(`insert into public.enrollments(student_id,year,group_id,details)
    select s.id,2027,g.id,jsonb_build_object('studentId',s.id,'year',2027,'grade',8,'section','1','subgroup','A','specialty','','status','Inactivo','condition','Regular','religion',true,'photoConsent','Pendiente','policy','','policyExpiry','','accommodation','NP','notes','','verified','[]'::jsonb,'documents','[]'::jsonb,'medical',jsonb_build_object('state','Sin información'))
    from public.students s cross join public.academic_groups g where g.grade=8 and g.subgroup='A'`);
  const sessions=await Promise.all(actors.map(async id=>{
    const client=await connect();await client.query('set role authenticated');await client.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await client.query("set statement_timeout='8s'");return client;
  }));
  const initial=(await sessions[0].query('select public.load_application() state')).rows[0].state;
  const originalDefinition=(await admin.query("select pg_get_functiondef('public.load_application()'::regprocedure) definition")).rows[0].definition;
  await admin.query("create or replace function public.load_application() returns jsonb language plpgsql stable security invoker set search_path='' as $$begin raise exception 'Una escritura compacta no debe consultar todo el padrón';end$$");
  const submit=async(client,desired,before,hold=0)=>{
    const payload={...concurrentApplicationChanges(desired,before),compactSave:true};
    for(let attempt=0;attempt<6;attempt++){
      await client.query('begin');
      try{
        const result=(await client.query('select public.save_application_concurrent($1::jsonb,$2::integer) receipt',[JSON.stringify(payload),before.revision])).rows[0].receipt;
        if(hold)await client.query('select pg_sleep($1)',[hold]);
        await client.query('commit');assert.equal(result.saved,true);assert(JSON.stringify(result).length<50_000);return result;
      }catch(error){await client.query('rollback');if(['55P03','40P01','40001'].includes(error.code)&&attempt<5){await new Promise(resolve=>setTimeout(resolve,150+attempt*100));continue;}throw error}
    }
  };
  const drafts=actors.map((_,index)=>{
    const desired=structuredClone(initial);desired.students[index].phone=`888800${String(index).padStart(2,'0')}`;
    const student={...blankStudent(),identification:`QANEWPARALLEL${index}`,name:'Alta ficticia',surname1:`Prueba ${index}`};
    desired.students.push(student);desired.enrollments.push({...blankEnrollment(student.id,2027,[]),grade:8,section:'1',subgroup:'A',status:'Activo'});return desired;
  });
  const started=performance.now();
  await Promise.all(sessions.map((client,index)=>submit(client,drafts[index],initial,0.04)));
  const elapsed=performance.now()-started;
  let current=(await sessions[0].query("select public.load_application_updates('{}') state")).rows[0].state;
  assert.equal(current.students.length,703);assert.equal(current.enrollments.length,703);assert.equal(current.revision,initial.revision+12);
  for(let index=0;index<12;index++){
    assert.equal(current.students.find(student=>student.id===initial.students[index].id).phone,`888800${String(index).padStart(2,'0')}`);
    assert.equal(current.enrollments.find(enrollment=>enrollment.id===drafts[index].enrollments.at(-1).id).status,'Activo');
  }
  console.log(`Correcto: 12 conexiones simultáneas, 12 ediciones y 12 altas, ${Math.round(elapsed)} ms en total, respuestas menores de 50 KB.`);
  const left=structuredClone(current),right=structuredClone(current);left.students[20].phone='88883331';right.students[20].phone='88883332';
  const conflict=await Promise.allSettled([submit(sessions[0],left,current),submit(sessions[1],right,current)]);
  assert.equal(conflict.filter(result=>result.status==='fulfilled').length,1);
  const rejected=conflict.find(result=>result.status==='rejected');assert.equal(rejected.reason.code,'PT409');
  console.log('Correcto: dos conexiones sobre el mismo expediente conservan el primer guardado y rechazan el segundo.');
  await admin.query("insert into public.academic_groups(year,grade,section,subgroup,capacity) values(2027,9,2,'A',17)");
  await admin.query(`insert into public.students(identification,id_type,name,surname1) select 'QACUPOS'||n,'Prueba','Persona ficticia','Último cupo' from generate_series(1,16) n;
    insert into public.enrollments(student_id,year,group_id,status,registration_origin,details)
    select s.id,2027,g.id,'Activo','manual',jsonb_build_object('studentId',s.id,'year',2027,'grade',9,'section','2','subgroup','A','specialty','','status','Activo','condition','Regular','religion',true,'photoConsent','Pendiente')
    from public.students s cross join public.academic_groups g where s.identification like 'QACUPOS%' and g.grade=9`);
  current=(await sessions[0].query("select public.load_application_updates('{}') state")).rows[0].state;
  const lastSlot=Array.from({length:2},(_,index)=>{
    const desired=structuredClone(current),student={...blankStudent(),identification:`QALASTPARALLEL${index}`,name:'Persona ficticia',surname1:'Último cupo'};
    desired.students.push(student);desired.enrollments.push({...blankEnrollment(student.id,2027,[]),grade:9,section:'2',subgroup:'A',status:'Activo'});return desired;
  });
  const capacity=await Promise.allSettled(lastSlot.map((desired,index)=>submit(sessions[index],desired,current)));
  assert.equal(capacity.filter(result=>result.status==='fulfilled').length,1);
  assert.match(capacity.find(result=>result.status==='rejected').reason.message,/17|cupo/i);
  assert.equal((await admin.query("select count(*)::int n from public.enrollments e join public.academic_groups g on g.id=e.group_id where g.grade=9 and e.status='Activo'")).rows[0].n,17);
  assert.equal((await admin.query("select count(*)::int n from public.students where identification like 'QALASTPARALLEL%'")).rows[0].n,1);
  console.log('Correcto: dos solicitudes simultáneas del último cupo admiten una sola matrícula y no dejan un alta parcial.');
  await admin.query(originalDefinition);
}finally{
  await Promise.allSettled(clients.map(client=>client.end()));await vite.close();
}
