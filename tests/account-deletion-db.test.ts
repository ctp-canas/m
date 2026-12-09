import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import {afterAll,beforeAll,expect,it} from 'vitest';
let pg:PGlite;
const admin='00000000-0000-4000-8000-000000000091',staff='00000000-0000-4000-8000-000000000092',target='00000000-0000-4000-8000-000000000093';
beforeAll(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;
    create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,name text,owner uuid,owner_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,service_role;grant select,insert,update on storage.objects to authenticated;grant select,update on storage.objects to service_role;`);
  for(const file of readdirSync('supabase/migrations').filter(file=>file.endsWith('.sql')).sort())await pg.exec(readFileSync('supabase/migrations/'+file,'utf8'));
  await pg.exec(`insert into auth.users(id,email) values('${admin}','admin@example.invalid'),('${staff}','staff@example.invalid'),('${target}','target@example.invalid');
    insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
    values('${admin}','DELETEADMIN','admin@example.invalid','Administrador ficticio',false,array['*']),
    ('${staff}','DELETESTAFF','staff@example.invalid','Operador ficticio',false,array['students.read','medical.read','configuration.read']),
    ('${target}','DELETETARGET','target@example.invalid','Usuario ficticio',false,array['students.read','medical.read','configuration.read']);
    insert into auth.sessions values(gen_random_uuid(),'${target}');
    insert into private.bootstrap_admin values('target@example.invalid','DELETETARGET');
    insert into storage.objects(bucket_id,name,owner,owner_id) values('student-photos','fotografia-ficticia.jpg','${target}','${target}');
    insert into public.academic_years values(2027,'Abierto');
    insert into public.students(identification,id_type,name,surname1) values('DELETESTUDENT','Prueba','Estudiante ficticio','Prueba');
    insert into public.enrollments(student_id,year,status,confirmed_by) select id,2027,'Inactivo','${target}' from public.students;
    insert into public.administrative_notes(enrollment_id,note,actor) select id,'Nota ficticia que debe conservarse','${target}' from public.enrollments;
    insert into public.report_templates(name,columns,owner) values('Plantilla ficticia',array['name'],'${target}');
    insert into public.audit_log(actor,action,table_name,record_id) values('${target}','Registro anterior','students','ficticio');
    update public.academic_years set status='Cerrado' where year=2027;`);
},30000);
afterAll(async()=>{await pg?.close()});
async function prepare(actor=admin,who=target,confirmation='DELETETARGET'){
  await pg.exec('set role service_role');
  try{return await pg.query('select public.prepare_account_deletion($1,$2,$3)',[actor,who,confirmation])}finally{await pg.exec('reset role')}
}
it('niega acceso directo a clientes y comprueba el administrador en el servidor',async()=>{
  await pg.exec('set role authenticated');
  try{await expect(pg.query('select public.prepare_account_deletion($1,$2,$3)',[admin,target,'DELETETARGET'])).rejects.toThrow(/permission denied/)}finally{await pg.exec('reset role')}
  await expect(prepare(staff)).rejects.toThrow(/Solo el administrador/);
  await expect(prepare(admin,admin,'DELETEADMIN')).rejects.toThrow(/propia cuenta/);
  await expect(prepare(admin,target,'OTRA CEDULA')).rejects.toThrow(/confirmación no coincide/);
  expect((await pg.query('select active from private.accounts where user_id=$1',[target])).rows).toEqual([{active:true}]);
});
it('elimina la autorización y las sesiones al borrar Auth, preservando matrículas cerradas, notas, auditoría y archivos',async()=>{
  const enrollmentBefore=(await pg.query('select to_jsonb(e) enrollment from public.enrollments e')).rows;
  const studentsBefore=(await pg.query('select to_jsonb(s) student from public.students s')).rows;
  await prepare();
  expect((await pg.query('select active from private.accounts where user_id=$1',[target])).rows).toEqual([{active:false}]);
  const photo=(await pg.query('select name,owner,owner_id from storage.objects')).rows[0];
  expect(photo).toEqual({name:'fotografia-ficticia.jpg',owner:admin,owner_id:admin});
  expect((await pg.query('select * from private.bootstrap_admin')).rows).toEqual([]);
  // Local model of the Auth Admin hard delete and its cascading session cleanup.
  await pg.query('delete from auth.users where id=$1',[target]);
  expect((await pg.query('select * from private.accounts where user_id=$1',[target])).rows).toEqual([]);
  expect((await pg.query('select * from auth.sessions where user_id=$1',[target])).rows).toEqual([]);
  expect((await pg.query('select to_jsonb(e) enrollment from public.enrollments e')).rows).toEqual(enrollmentBefore);
  expect((await pg.query('select to_jsonb(s) student from public.students s')).rows).toEqual(studentsBefore);
  expect((await pg.query('select actor from public.administrative_notes')).rows).toEqual([{actor:target}]);
  expect((await pg.query('select owner from public.report_templates')).rows).toEqual([{owner:target}]);
  expect((await pg.query('select actor from public.audit_log where action=\'Registro anterior\'')).rows).toEqual([{actor:target}]);
  await pg.exec(`set role authenticated;set request.jwt.claim.sub='${target}'`);
  try{expect((await pg.query('select private.can(\'students.read\') allowed')).rows).toEqual([{allowed:false}]);await expect(pg.query('select public.load_application()')).rejects.toThrow(/Acceso denegado/)}finally{await pg.exec('reset role')}
  expect((await pg.query('select count(*)::int remaining from auth.users')).rows).toEqual([{remaining:2}]);
});
