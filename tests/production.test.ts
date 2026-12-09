import {rebaseApplicationChanges} from '../src/concurrent-save';
import {randomBytes,createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import {afterAll,beforeAll,expect,it} from 'vitest';
import {blankEnrollment,blankStudent,requiredVerificationSteps,type State} from '../src/domain';
import {exitPermitLabel,normalizeDepartureRoles} from '../src/departure-permissions';
import {applicationChanges,concurrentApplicationChanges} from '../src/application-changes';
import {uploadStudentPhotos,hydrateStudentPhotos,releaseStudentPhotoUploads} from '../src/lib/student-photos';
let pg:PGlite;
const admin='00000000-0000-4000-8000-000000000051';
const outsider='00000000-0000-4000-8000-000000000052';
async function acting(id:string,query:string,params:unknown[]=[]){
  await pg.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`);
  try{return await pg.query<{state:State}>(query,params)}finally{await pg.exec('reset role')}
}
async function load(){return(await acting(admin,'select public.load_application() as state')).rows[0].state}
async function save(state:State,revision=state.revision){
  return(await acting(admin,'select public.save_application($1::jsonb,$2::integer) as state',[JSON.stringify(state),revision])).rows[0].state;
}
beforeAll(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,service_role;
    grant execute on function auth.uid() to authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,name text,owner uuid,owner_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,update on storage.objects to authenticated;
    grant usage on schema storage to service_role;grant select,update on storage.objects to service_role;`);
  for(const file of readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')).sort()){
    await pg.exec(readFileSync('supabase/migrations/'+file,'utf8'));
  }
  await pg.exec(`insert into auth.users(id) values('${admin}'),('${outsider}');
    insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
    values('${admin}','PRODADMIN','admin@example.invalid','Administrador de pruebas',false,array['*']);`);
},30000);

afterAll(async()=>{await pg?.close()});

it('configura 8 MB solo para fotografías y conserva la privacidad y permisos al repetir la migración',async()=>{
  const metadata=()=>pg.query('select prosecdef,proconfig,proacl from pg_proc where oid=\'public.save_application(jsonb,integer)\'::regprocedure');
  const before=(await metadata()).rows;
  await pg.exec(readFileSync('supabase/migrations/20261207165144_student_photo_limit_8mb.sql','utf8'));
  expect((await metadata()).rows).toEqual(before);
  const buckets=await pg.query<{id:string;public:boolean;file_size_limit:number;allowed_mime_types:string[]}>('select id,public,file_size_limit,allowed_mime_types from storage.buckets');
  expect(buckets.rows.find(bucket=>bucket.id==='student-photos')).toMatchObject({public:false,file_size_limit:8*1024*1024,allowed_mime_types:['image/jpeg','image/png','image/webp']});
  expect(buckets.rows.filter(bucket=>['student-documents','medical-documents'].includes(bucket.id)).every(bucket=>!bucket.public&&bucket.file_size_limit===5*1024*1024)).toBe(true);
});

it('inicia sin estudiantes ni especialidades y conserva los grupos con cupo 17',async()=>{
  const state=await load();
  expect(state.students).toEqual([]);
  expect(state.enrollments).toEqual([]);
  expect(state.settings.specialties).toEqual([]);
  expect(state.years).toEqual([]);
  expect(state.groups).toEqual([]);
  expect(state.groups.every(g=>g.capacity===17)).toBe(true);
});
it('impide consultas de usuarios sin autorización',async()=>{
  await expect(acting(outsider,'select public.load_application()')).rejects.toThrow(/Acceso denegado/);
  expect((await acting(outsider,'select * from public.application_control')).rows).toEqual([]);
});
it('guarda configuración, rechaza versiones antiguas y no permite borrar expedientes',async()=>{
  const state=await load();
  state.settings.specialties=['Especialidad creada por usuario'];
  state.years.push({year:2027,status:'Abierto'});
  state.groups.push(...['A','B'].map(subgroup=>({id:crypto.randomUUID(),year:2027,grade:8,section:'1',subgroup,specialty:'',capacity:17})));
  const saved=await save(state);
  expect(saved.settings.specialties).toEqual(state.settings.specialties);
  await expect(save(state)).rejects.toThrow(/otra computadora/);
});
it('bloquea el alumno 18 del subgrupo y permite 34 entre A y B',async()=>{
  let state=await load();
  const groupA=state.groups.find(g=>g.grade===8&&g.section==='1'&&g.subgroup==='A')!;
  function add(group:typeof groupA,n:number){
    const student={...blankStudent(),identification:`QAPROD${n}`,name:'Persona',surname1:'Ficticia'};
    const e={...blankEnrollment(student.id,2027,[]),grade:group.grade,section:group.section,subgroup:group.subgroup,status:'Activo' as const};
    state.students.push(student);state.enrollments.push(e);
  }
  for(let n=0;n<17;n++)add(groupA,n);
  state=await save(state);
  add(groupA,17);
  await expect(save(state)).rejects.toThrow(/subgrupo.*17/);
  state=await load();
  const groupB=state.groups.find(g=>g.grade===8&&g.section==='1'&&g.subgroup==='B')!;
  for(let n=17;n<34;n++)add(groupB,n);
  state=await save(state);
  expect(state.enrollments.filter(e=>e.grade===8&&e.section==='1')).toHaveLength(34);
  state.groups.push({...groupA,id:crypto.randomUUID(),subgroup:'C'});
  add(state.groups.at(-1)!,34);
  await expect(save(state)).rejects.toThrow(/sección.*34/);
  state=await load();
  expect(state.students).toHaveLength(34);
  const revision=state.revision;
  state.students.pop();
  await expect(save(state)).rejects.toThrow(/eliminar expedientes/);
  expect((await load()).revision).toBe(revision);
});

it('un operador puede guardar expedientes sin cambiar configuración institucional',async()=>{
  const staff='00000000-0000-4000-8000-000000000053';
  await pg.exec(`insert into auth.users(id) values('${staff}');
    insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
    values('${staff}','PRODSTAFF','staff@example.invalid','Personal de matrícula',false,
    array['students.read','students.write','medical.read','medical.write','configuration.read','reports.read','audit.read']);`);
  const state=(await acting(staff,'select public.load_application() as state')).rows[0].state;
  const editedId=state.students[0].id;
  state.students[0].address='Nueva dirección ficticia';
  const {rows}=await acting(staff,'select public.save_application($1::jsonb,$2::integer) as state',[JSON.stringify(state),state.revision]);
  expect(rows[0].state.students.find(student=>student.id===editedId)?.address).toBe('Nueva dirección ficticia');
  const changed=rows[0].state;
  changed.settings.phone='88881111';
  await expect(acting(staff,'select public.save_application($1::jsonb,$2::integer) as state',[JSON.stringify(changed),changed.revision])).rejects.toThrow(/permiso.*configuración/);
});

it('limita a 17 una especialidad aunque se reparta en subgrupos de la misma sección',async()=>{
  let state=await load();
  const specialty=state.settings.specialties[0];
  const a={id:crypto.randomUUID(),year:2027,grade:10,section:'1',subgroup:'A',specialty,capacity:17};
  const b={...a,id:crypto.randomUUID(),subgroup:'B'};
  state.groups.push(a,b);
  for(let n=0;n<17;n++){
    const st={...blankStudent(),identification:`QASPECIAL${n}`,name:'Persona',surname1:'Ficticia'};
    state.students.push(st);
    state.enrollments.push({...blankEnrollment(st.id,2027,[]),grade:10,section:'1',subgroup:n<9?'A':'B',specialty,status:'Activo'});
  }
  state=await save(state);
  const st={...blankStudent(),identification:'QASPECIAL18',name:'Persona',surname1:'Ficticia'};
  state.students.push(st);
  state.enrollments.push({...blankEnrollment(st.id,2027,[]),grade:10,section:'1',subgroup:'B',specialty,status:'Activo'});
  await expect(save(state)).rejects.toThrow(/especialidad.*17/);
});

it('guarda, consulta y elimina el teléfono opcional sin cambiar encargados ni matrícula',async()=>{
  // Normalize optional metadata from the records inserted by preceding tests.
  let state=await save(await load());
  const id=state.students[0].id;
  const guardians=structuredClone(state.students[0].guardians);
  const enrollments=structuredClone(state.enrollments);
  state.students[0].phone='+506 8888-0000';
  await save(state);
  state=await load();
  expect(state.students.find(s=>s.id===id)?.phone).toBe('+506 8888-0000');
  expect(state.students.find(s=>s.id===id)?.guardians).toEqual(guardians);
  expect(state.enrollments).toEqual(enrollments);
  expect((await pg.query<{phone:string}>('select details->>\'phone\' as phone from public.students where id=$1',[id])).rows[0].phone).toBe('+506 8888-0000');
  state.students.find(s=>s.id===id)!.phone='';
  await save(state);
  expect((await load()).students.find(s=>s.id===id)?.phone).toBe('');
});

it('persiste y confirma sin correo ni póliza, conservando las demás verificaciones',async()=>{
  let state=await load();
  const group={id:crypto.randomUUID(),year:2027,grade:9,section:'4',subgroup:'A',specialty:'',capacity:17};
  state.groups.push(group);
  const student={...blankStudent(),identification:'QAOPTIONAL01',name:'Persona',surname1:'Ficticia',
    birthdate:'2012-01-01',address:'Domicilio de prueba',guardians:[{id:crypto.randomUUID(),
      name:'Persona encargada',identification:'QAGUARDIAN01',phone:'88880000',email:'',relationship:'Madre',primary:true,departure:true}]};
  const enrollment={...blankEnrollment(student.id,2027,[]),grade:9,section:'4',subgroup:'A',photoConsent:'No autorizado'};
  enrollment.medical.state='No posee';enrollment.verified=[...requiredVerificationSteps];
  state.students.push(student);state.enrollments.push(enrollment);
  state=await save(state);
  const pending=state.enrollments.find(e=>e.id===enrollment.id)!;
  pending.status='Activo';pending.verified=pending.verified.filter(step=>step!=='Identificación');
  await expect(save(state)).rejects.toThrow(/verificación de matrícula/);
  state=await load();
  const complete=state.enrollments.find(e=>e.id===enrollment.id)!;
  state.students.find(s=>s.id===student.id)!.address='Domicilio actualizado antes de confirmar';
  complete.status='Activo';
  state=await save(state);
  const saved=state.enrollments.find(e=>e.id===enrollment.id)!;
  expect(saved.status).toBe('Activo');expect(saved.confirmedAt).toBeTruthy();
  expect(saved.policy).toBe('');expect(saved.policyExpiry).toBe('');
  expect(saved.verified).not.toContain('Póliza');
  expect(state.students.find(s=>s.id===student.id)?.guardians[0].email).toBe('');
  expect(state.students.find(s=>s.id===student.id)?.address).toBe('Domicilio actualizado antes de confirmar');
  const before=structuredClone(saved);
  saved.policy='POLIZA-ACTUALIZADA';saved.policyExpiry='2090-12-31';
  state=await save(state);
  expect(state.enrollments.find(e=>e.id===saved.id)).toMatchObject({...before,policy:'POLIZA-ACTUALIZADA',policyExpiry:'2090-12-31',updatedAt:expect.any(String)});
});

it('conserva permisos y roles de salida al guardar un expediente existente, sin alterar su matrícula',async()=>{
  let state=await load();
  const student=state.students[0],id=student.id;
  expect(id).toBeTruthy();
  const enrollments=structuredClone(state.enrollments);
  delete student.exitPermit;
  expect(exitPermitLabel(student)).toBe('No');
  student.guardians=[{id:crypto.randomUUID(),name:'Encargado legal ficticio',identification:'QAGUARD001',phone:'88880000',email:'',relationship:'Madre',primary:true,departure:false}];
  student.departureContacts=[{id:crypto.randomUUID(),name:'Contacto de salida ficticio',identification:'QAEXTRA001',phone:'88880001',email:'',relationship:'Abuelo/Abuela',primary:true,departure:false}];
  state.students[0]={...normalizeDepartureRoles(student),exitPermit:false};
  state=await save(state);
  expect(state.students.find(s=>s.id===id)?.exitPermit).toBe(false);
  expect(state.students.find(s=>s.id===id)?.guardians[0]).toMatchObject({primary:true,departure:true});
  expect(state.students.find(s=>s.id===id)?.departureContacts[0]).toMatchObject({primary:false,departure:true});
  state.students.find(s=>s.id===id)!.exitPermit=true;
  state=await save(state);
  expect(exitPermitLabel(state.students.find(s=>s.id===id)!)).toBe('Sí');
  expect((await pg.query<{permit:boolean}>('select (details->>\'exitPermit\')::boolean as permit from public.students where id=$1',[id])).rows[0].permit).toBe(true);
  expect(state.enrollments).toEqual(enrollments);
  state.students.find(s=>s.id===id)!.exitPermit=false;
  state=await save(state);
  expect(exitPermitLabel(state.students.find(s=>s.id===id)!)).toBe('No');
});

it('guarda una fotografía de exactamente 8 MB y rechaza 8 MB más un byte sin alterar el expediente',async()=>{
  let state=await load();
  const student=state.students[0],id=student.id;
  const previousPhoto=student.photo;
  const photo=(bytes:number)=>'data:image/jpeg;base64,'+Buffer.alloc(bytes,0).toString('base64');
  const atLimit=photo(8*1024*1024);
  const overLimit=photo(8*1024*1024+1);
  // Equal encoded lengths ensure the database checks file bytes, including padding.
  expect(atLimit.length).toBe(overLimit.length);
  student.photo=photo(4*1024*1024);
  state=await save(state);
  expect(state.students.find(s=>s.id===id)?.photo).toBe(student.photo);
  state.students.find(s=>s.id===id)!.photo=atLimit;
  state=await save(state);
  expect(state.students.find(s=>s.id===id)?.photo).toBe(atLimit);
  const persisted=structuredClone(state);
  state.students.find(s=>s.id===id)!.photo=overLimit;
  await expect(save(state)).rejects.toThrow('La fotografía supera 8 MB');
  expect(await load()).toEqual(persisted);
  const unchanged=structuredClone(persisted.students.find(s=>s.id===id)!);
  unchanged.photo=previousPhoto;
  state=persisted;state.students[state.students.findIndex(s=>s.id===id)]=unchanged;
  await save(state);
},20000);

it('conserva la protección contra omitir estudiantes, matrículas o grupos en el guardado',async()=>{
  const saved=await load();
  for(const collection of ['students','enrollments','groups'] as const){
    const changed=structuredClone(saved);
    expect(changed[collection].length).toBeGreaterThan(0);
    changed[collection].pop();
    await expect(save(changed)).rejects.toThrow('No se permite eliminar expedientes ni grupos desde un guardado');
    expect(await load()).toEqual(saved);
  }
});

it('guarda un padrón de 689 estudiantes con varias fotografías grandes sin alterar las demás matrículas',async()=>{
  let state=await load();
  while(state.students.length<689){
    state.students.push({...blankStudent(),identification:`QAVOLUME${state.students.length}`,name:'Persona ficticia',surname1:'Prueba'});
  }
  // Synthetic bytes only. Match the production row count and include the largest
  // supported upload as well as two photos similar in size to existing uploads.
  const photo=(bytes:number)=>'data:image/jpeg;base64,'+randomBytes(bytes).toString('base64');
  state.students[0].photo=photo(2_800_000);
  state.students[1].photo=photo(2_800_000);
  state.students[2].photo=photo(8*1024*1024);
  const editedId=state.students[2].id,expectedPhoto=state.students[2].photo;
  const enrollments=structuredClone(state.enrollments);
  state=await save(state);

  state.students.find(student=>student.id===editedId)!.phone='88887777';
  const expectedStudents=structuredClone(state.students);


  state=await save(state);
  expect(state.students).toHaveLength(689);
  expect(state.students.find(student=>student.id===editedId)?.phone).toBe('88887777');
  expect(state.students.find(student=>student.id===editedId)?.photo===expectedPhoto).toBe(true);
  const byId=(students:typeof state.students)=>students.map(student=>({...student,photo:student.photo?createHash('sha256').update(student.photo).digest('hex'):undefined})).sort((a,b)=>a.id.localeCompare(b.id));
  expect(byId(state.students)).toEqual(byId(expectedStudents));
  expect(state.enrollments).toEqual(enrollments);

  const metadata=()=>pg.query('select prosecdef,proconfig,proacl from pg_proc where oid=\'public.save_application(jsonb,integer)\'::regprocedure');
  const before=(await metadata()).rows;
  await pg.exec(readFileSync('supabase/migrations/20261207175341_optimize_application_save_photo_timeout.sql','utf8'));
  expect((await metadata()).rows).toEqual(before);
},30000);

it('guarda cambios individuales con 689 estudiantes sin reenviar ni alterar sus fotografías',async()=>{
  const previous=await load(),next=structuredClone(previous);
  const student=next.students.find(item=>item.photo)!;
  expect(student).toBeTruthy();
  const originalPhoto=student.photo;
  student.phone='88886666';
  const payload=applicationChanges(next,previous);
  expect(payload.students).toHaveLength(1);
  expect(payload.students[0]).not.toHaveProperty('photo');
  expect(JSON.stringify(payload).length).toBeLessThan(80_000);
  const {rows}=await acting(admin,'select public.save_application_changes($1::jsonb,$2::integer) as state',[JSON.stringify(payload),previous.revision]);
  const saved=rows[0].state;
  expect(saved.students.find(item=>item.id===student.id)?.photo===originalPhoto).toBe(true);
  expect(saved.students.find(item=>item.id===student.id)?.phone).toBe('88886666');
  expect(saved.enrollments).toEqual(previous.enrollments);
  await expect(acting(admin,'select public.save_application_changes($1::jsonb,$2::integer)',[JSON.stringify(payload),previous.revision])).rejects.toThrow(/otra computadora/);
  await expect(acting(outsider,'select public.save_application_changes($1::jsonb,$2::integer)',[JSON.stringify(payload),saved.revision])).rejects.toThrow(/Sin permiso/);
  for(const key of ['studentIds','enrollmentIds','groupIds']){
    const missing={...applicationChanges(saved,saved),[key]:[]};
    await expect(acting(admin,'select public.save_application_changes($1::jsonb,$2::integer)',[JSON.stringify(missing),saved.revision])).rejects.toThrow(/eliminar expedientes/);
  }
},20000);

it('reemplaza y elimina una foto solo cuando se solicita explícitamente en el guardado de cambios',async()=>{
  let previous=await load(),next=structuredClone(previous);
  const id=previous.students[0].id;
  next.students[0].photo='data:image/jpeg;base64,'+randomBytes(8*1024*1024).toString('base64');
  const photo=next.students[0].photo;
  const update=async()=>{
    const payload=applicationChanges(next,previous);
    return (await acting(admin,'select public.save_application_changes($1::jsonb,$2::integer) as state',[JSON.stringify(payload),previous.revision])).rows[0].state;
  };
  let saved=await update();
  expect(saved.students.find(item=>item.id===id)?.photo===photo).toBe(true);
  previous=saved;next=structuredClone(saved);
  next.students.find(item=>item.id===id)!.photo='data:image/jpeg;base64,'+Buffer.alloc(8*1024*1024+1).toString('base64');
  await expect(update()).rejects.toThrow(/supera 8 MB/);
  expect((await load()).revision).toBe(saved.revision);
  next=structuredClone(saved);delete next.students.find(item=>item.id===id)!.photo;
  saved=await update();
  expect(saved.students.find(item=>item.id===id)?.photo??null).toBeNull();
  const {rows:[metadata]}=await pg.query<{prosecdef:boolean}>('select prosecdef from pg_proc where oid=\'public.save_application_changes(jsonb,integer)\'::regprocedure');
  expect(metadata.prosecdef).toBe(false);
},20000);

it('carga una foto de 8 MB fuera del registro y guarda solo su referencia privada con permisos del operador',async()=>{
  const staff='00000000-0000-4000-8000-000000000053';
  const previous=await load(),next=structuredClone(previous),student=next.students[0];
  student.photo='data:image/jpeg;base64,'+Buffer.alloc(8*1024*1024,37).toString('base64');
  let path='';
  const client={storage:{from:()=>({
    upload:async(objectPath:string,file:Blob)=>{
      expect(file.size).toBe(8*1024*1024);path=objectPath;
      await acting(staff,'insert into storage.objects(bucket_id,name) values($1,$2)',['student-photos',path]);
      return {error:null};
    },
    createSignedUrls:async()=>({data:[{path,signedUrl:'https://prueba.supabase.co/foto-privada?token=temporal'}],error:null}),
  })}} as unknown as Parameters<typeof uploadStudentPhotos>[1];
  const changes=applicationChanges(next,previous);
  changes.students=await uploadStudentPhotos(changes.students,client);
  expect(JSON.stringify(changes).length).toBeLessThan(80_000);
  const {rows}=await acting(staff,'select public.save_application_changes($1::jsonb,$2::integer) as state',[JSON.stringify(changes),previous.revision]);
  const saved=rows[0].state;
  expect(saved.students.find(item=>item.id===student.id)?.photoPath).toBe(path);
  expect(saved.students.find(item=>item.id===student.id)?.photo??null).toBeNull();
  const preview=await hydrateStudentPhotos(saved,client);
  expect(preview.students.find(item=>item.id===student.id)?.photo).toContain('token=temporal');
  expect((await acting(outsider,"select * from storage.objects where bucket_id='student-photos'")).rows).toEqual([]);
  expect(saved.enrollments).toEqual(previous.enrollments);
  releaseStudentPhotoUploads(changes.students);
},20000);

it('permite registrar una matrícula como operadora tras un guardado concurrente del administrador',async()=>{
  const staff='00000000-0000-4000-8000-000000000054';
  await pg.exec(`insert into auth.users(id) values('${staff}');
    insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
    values('${staff}','QACONCURRENTSTAFF','concurrent@example.invalid','Operadora de matrícula de pruebas',false,
    array['students.read','students.write','medical.read','medical.write','configuration.read','reports.read','audit.read','enrollments.confirm']);`);
  let setup=await load();
  if(!setup.groups.some(group=>group.grade===9&&group.section==='2'&&group.subgroup==='A')){
    setup.groups.push({id:crypto.randomUUID(),year:2027,grade:9,section:'2',subgroup:'A',specialty:'',capacity:17});
    setup=await save(setup);
  }
  const initial=(await acting(staff,'select public.load_application() as state')).rows[0].state;
  const administrator=structuredClone(initial),operator=structuredClone(initial);
  administrator.students[0].phone='88885551';
  const student={...blankStudent(),identification:'QACONCURRENT01',name:'Persona ficticia',surname1:'Prueba concurrente'};
  operator.students.push(student);
  const enrollment={...blankEnrollment(student.id,2027,[]),grade:9,section:'2',subgroup:'A',status:'Activo' as const};
  operator.enrollments.push(enrollment);
  const submit=async(id:string,next:State,before:State)=>(await acting(id,'select public.save_application_changes($1::jsonb,$2::integer) as state',[JSON.stringify(applicationChanges(next,before)),before.revision])).rows[0].state;
  await submit(admin,administrator,initial);
  await expect(submit(staff,operator,initial)).rejects.toThrow(/otra computadora/);
  const latest=(await acting(staff,'select public.load_application() as state')).rows[0].state;
  const merged=rebaseApplicationChanges(initial,operator,latest);
  const result=await submit(staff,merged,latest);
  expect(result.students.find(item=>item.id===administrator.students[0].id)?.phone).toBe('88885551');
  expect(result.students.find(item=>item.id===student.id)?.identification).toBe('QACONCURRENT01');
  expect(result.enrollments.find(item=>item.id===enrollment.id)?.status).toBe('Activo');
  expect(result.students).toHaveLength(initial.students.length+1);
},20000);

const concurrentSave=async(id:string,next:State,before:State)=>(await acting(id,
  'select public.save_application_concurrent($1::jsonb,$2::integer) as state',
  [JSON.stringify(concurrentApplicationChanges(next,before)),before.revision])).rows[0].state;

it('permite seis sesiones con la misma revisión, altas y ediciones distintas sin reintentos ni pérdida de registros',async()=>{
  const initial=await load();
  expect(Object.keys(initial.recordVersions!.students)).toHaveLength(initial.students.length);
  const accounts=Array.from({length:6},(_,index)=>`00000000-0000-4000-8000-${String(61+index).padStart(12,'0')}`);
  for(const [index,id] of accounts.entries()){
    await pg.exec(`insert into auth.users(id) values('${id}');
      insert into private.accounts(user_id,identification,auth_email,display_name,must_change_password,permissions)
      values('${id}','QAMULTI${index}','multi${index}@example.invalid','Operador de pruebas ${index}',false,
      array['students.read','students.write','medical.read','medical.write','configuration.read','reports.read','audit.read','enrollments.confirm']);`);
  }
  const drafts=accounts.map((_,index)=>{
    const student={...blankStudent(),identification:`QAMULTISTUDENT${index}`,name:'Persona ficticia',surname1:`Prueba ${index}`};
    const enrollment={...blankEnrollment(student.id,2027,[]),grade:9,section:'2',subgroup:'A',status:'Activo' as const};
    return {...initial,students:[...initial.students.map((item,i)=>i===index?{...item,phone:`8888000${index}`}:item),student],enrollments:[...initial.enrollments,enrollment]};
  });
  let result=initial;
  // Each session retains its ORIGINAL revision, even after five other commits.
  for(const [index,id] of accounts.entries())result=await concurrentSave(id,drafts[index],initial);
  expect(result.students).toHaveLength(initial.students.length+6);
  expect(result.enrollments).toHaveLength(initial.enrollments.length+6);
  expect(result.revision).toBe(initial.revision+6);
  for(let index=0;index<6;index++){
    expect(result.students.find(student=>student.id===initial.students[index].id)?.phone).toBe(`8888000${index}`);
    expect(result.enrollments.find(enrollment=>enrollment.id===drafts[index].enrollments.at(-1)!.id)?.status).toBe('Activo');
  }
},30000);

it('rechaza cambios simultáneos del mismo expediente aunque uno edite datos personales y otro la matrícula',async()=>{
  const initial=await load(),first=structuredClone(initial),second=structuredClone(initial);
  const target=initial.students[2];
  first.students.find(student=>student.id===target.id)!.phone='88884444';
  second.enrollments.find(enrollment=>enrollment.studentId===target.id)!.notes='Borrador de otra sesión';
  const result=await concurrentSave(admin,first,initial);
  await expect(concurrentSave(admin,second,initial)).rejects.toThrow(/Otra persona modificó este expediente/);
  const saved=await load();
  expect(saved.revision).toBe(result.revision);
  expect(saved.enrollments.find(enrollment=>enrollment.studentId===target.id)!.notes).not.toBe('Borrador de otra sesión');
  expect(second.enrollments.find(enrollment=>enrollment.studentId===target.id)!.notes).toBe('Borrador de otra sesión');
  // The enrollment version also protects a later personal-data edit.
  const a=structuredClone(saved),b=structuredClone(saved);
  a.enrollments.find(enrollment=>enrollment.studentId===target.id)!.notes='Cambio confirmado de matrícula';
  b.students.find(student=>student.id===target.id)!.address='Otro borrador';
  await concurrentSave(admin,a,saved);
  await expect(concurrentSave(admin,b,saved)).rejects.toThrow(/Otra persona modificó este expediente/);
},20000);

it('conserva la configuración y cursos nuevos de otro usuario y detecta conflictos de configuración',async()=>{
  const initial=await load(),configuration=structuredClone(initial),operator=structuredClone(initial);
  configuration.settings.phone='88883331';configuration.years.push({year:2029,status:'Preparación'});
  configuration.reportTemplates.push({name:'Plantilla de prueba simultánea',columns:['name'],report:'Listado'});
  operator.students[4].phone='88883332';
  await concurrentSave(admin,configuration,initial);
  const result=await concurrentSave('00000000-0000-4000-8000-000000000061',operator,initial);
  expect(result.settings.phone).toBe('88883331');
  expect(result.years).toContainEqual({year:2029,status:'Preparación'});
  expect(result.reportTemplates).toEqual(configuration.reportTemplates);
  const conflicting=structuredClone(initial);conflicting.settings.phone='88883333';
  await expect(concurrentSave(admin,conflicting,initial)).rejects.toThrow(/configuración cambió/);
  const closed=structuredClone(result),other=structuredClone(result);
  closed.years.find(year=>year.year===2029)!.status='Cerrado';
  other.years.find(year=>year.year===2029)!.status='Abierto';
  await concurrentSave(admin,closed,result);
  await expect(concurrentSave(admin,other,result)).rejects.toThrow(/curso lectivo cambió/);
},20000);

it('respeta permisos, no permite borrar ni guardar sin las versiones del expediente',async()=>{
  const initial=await load(),next=structuredClone(initial);next.students[5].phone='88882221';
  await expect(concurrentSave(outsider,next,initial)).rejects.toThrow(/Sin permiso/);
  const withoutVersions=concurrentApplicationChanges(next,initial);withoutVersions.baselines.students={};
  await expect(acting(admin,'select public.save_application_concurrent($1::jsonb,$2::integer)',[JSON.stringify(withoutVersions),initial.revision])).rejects.toThrow(/Falta la versión/);
  const deleted=structuredClone(initial);deleted.students.pop();
  await expect(concurrentSave(admin,deleted,initial)).rejects.toThrow(/No se permite eliminar/);
  const settings=structuredClone(initial);settings.reportTemplates=[];
  await expect(concurrentSave('00000000-0000-4000-8000-000000000061',settings,initial)).rejects.toThrow(/Sin permiso para editar configuración/);
  const metadata=await pg.query<{prosecdef:boolean;anon_execute:boolean}>(`select prosecdef,has_function_privilege('anon',oid,'EXECUTE') anon_execute from pg_proc where oid='public.save_application_concurrent(jsonb,integer)'::regprocedure`);
  expect(metadata.rows[0]).toEqual({prosecdef:false,anon_execute:false});
  expect((await load()).revision).toBe(initial.revision);
},20000);

it('dos sesiones que solicitan el último cupo no superan 17 por subgrupo ni dejan una matrícula parcial',async()=>{
  let setup=await load();
  setup.groups.push({id:crypto.randomUUID(),year:2027,grade:9,section:'3',subgroup:'A',specialty:'',capacity:17});
  for(let index=0;index<16;index++){
    const student={...blankStudent(),identification:`QALASTSLOT${index}`,name:'Persona ficticia',surname1:'Prueba de cupo'};
    setup.students.push(student);setup.enrollments.push({...blankEnrollment(student.id,2027,[]),grade:9,section:'3',subgroup:'A',status:'Activo'});
  }
  setup=await save(setup);
  const draft=(identification:string)=>{
    const student={...blankStudent(),identification,name:'Persona ficticia',surname1:'Último cupo'};
    return {...setup,students:[...setup.students,student],enrollments:[...setup.enrollments,{...blankEnrollment(student.id,2027,[]),grade:9,section:'3',subgroup:'A',status:'Activo' as const}]};
  };
  const first=draft('QALASTSLOTWIN'),second=draft('QALASTSLOTWAIT');
  const saved=await concurrentSave('00000000-0000-4000-8000-000000000061',first,setup);
  await expect(concurrentSave('00000000-0000-4000-8000-000000000062',second,setup)).rejects.toThrow(/cupo|17/i);
  const result=await load();
  expect(result.enrollments.filter(enrollment=>enrollment.grade===9&&enrollment.section==='3'&&enrollment.subgroup==='A'&&enrollment.status==='Activo')).toHaveLength(17);
  expect(result.students.some(student=>student.identification==='QALASTSLOTWAIT')).toBe(false);
  expect(result.revision).toBe(saved.revision);
},20000);

it('confirma un guardado compacto sin consultar el padrón completo ni devolver fotografías ajenas',async()=>{
  const previous=await load(),next=structuredClone(previous);
  next.students[5].phone='88881119';
  const definition=(await pg.query<{definition:string}>("select pg_get_functiondef('public.load_application()'::regprocedure) definition")).rows[0].definition;
  await pg.exec("create or replace function public.load_application() returns jsonb language plpgsql stable security invoker set search_path='' as $$begin raise exception 'No debe recargarse todo el padrón dentro de un guardado compacto';end$$");
  try{
    const payload={...concurrentApplicationChanges(next,previous),compactSave:true};
    const result=(await acting(admin,'select public.save_application_concurrent($1::jsonb,$2::integer) as state',[JSON.stringify(payload),previous.revision])).rows[0].state as unknown as import('../src/save-receipt').SaveReceipt;
    expect(result.saved).toBe(true);expect(result.students).toHaveLength(1);
    expect(result.students[0].id).toBe(next.students[5].id);
    expect(result.students[0].version).toBe(previous.recordVersions!.students[next.students[5].id]+1);
    expect(JSON.stringify(result).length).toBeLessThan(50_000);
    expect(result.students[0]).not.toHaveProperty('photo');expect(result.students[0]).not.toHaveProperty('details');
  }finally{await pg.exec(definition)}
  expect((await load()).students.find(student=>student.id===next.students[5].id)?.phone).toBe('88881119');
},20000);

it('sincroniza solamente los expedientes cambiados, conservando permisos y todos los metadatos de versiones',async()=>{
  const before=await load(),next=structuredClone(before);next.students[6].phone='88881118';
  await concurrentSave(admin,next,before);
  const {rows}=await acting(admin,'select public.load_application_updates($1::jsonb) as state',[JSON.stringify(before.recordVersions)]);
  expect(rows[0].state.students.map(student=>student.id)).toEqual([next.students[6].id]);
  expect(rows[0].state.enrollments).toEqual([]);
  expect(rows[0].state.recordVersions!.students[next.students[6].id]).toBe(before.recordVersions!.students[next.students[6].id]+1);
  const current=await load();
  expect(rows[0].state.recordVersions).toEqual(current.recordVersions);
  expect((await acting(admin,'select public.load_application_updates($1::jsonb) as state',[JSON.stringify(current.recordVersions)])).rows[0].state.students).toEqual([]);
  await expect(acting(outsider,'select public.load_application_updates($1::jsonb)',[JSON.stringify(current.recordVersions)])).rejects.toThrow(/Acceso denegado/);
},20000);

it('el guardado compacto omite las listas globales pero rechaza cualquier intención de eliminación',async()=>{
  const before=await load(),next=structuredClone(before);next.students[7].phone='88881117';
  const payload={...concurrentApplicationChanges(next,before),compactSave:true};
  expect(payload).not.toHaveProperty('studentIds');
  const bad={...payload,removedRecords:{...payload.removedRecords,students:[before.students[8].id]}};
  await expect(acting(admin,'select public.save_application_concurrent($1::jsonb,$2::integer)',[JSON.stringify(bad),before.revision])).rejects.toThrow(/No se permite eliminar/);
  await expect(acting(admin,'select public.save_application_changes($1::jsonb,$2::integer)',[JSON.stringify(bad),before.revision])).rejects.toThrow(/No se permite eliminar/);
  const saved=(await acting(admin,'select public.save_application_concurrent($1::jsonb,$2::integer) as state',[JSON.stringify(payload),before.revision])).rows[0].state as unknown as {saved:boolean};
  expect(saved.saved).toBe(true);expect((await load()).students).toHaveLength(before.students.length);
},20000);

it('la lectura inicial por páginas conserva el padrón, las fotografías y las versiones originales',async()=>{
  const original=await load();
  const metadata=(await acting(admin,'select public.load_application_metadata() as state')).rows[0].state;
  expect(metadata.students).toEqual([]);expect(metadata.enrollments).toEqual([]);
  expect(metadata.groups).toEqual(original.groups);expect(metadata.transferEvents).toEqual(original.transferEvents);
  for(const collection of ['students','enrollments'] as const){
    const records:unknown[]=[],versions:Record<string,number>={};let cursor:string|null=null;
    do{
      const {rows}=await acting(admin,'select public.load_application_page($1,$2::uuid,3) as state',[collection,cursor]);
      const page=rows[0].state as unknown as {items:{record:{id:string};version:number}[];nextCursor:string|null};expect(page.items.length).toBeLessThanOrEqual(3);
      for(const {record,version} of page.items){records.push(record);versions[record.id]=version}
      cursor=page.nextCursor;
    }while(cursor);
    expect(records).toEqual([...original[collection]].sort((a,b)=>a.id.localeCompare(b.id)));
    expect(versions).toEqual(original.recordVersions![collection]);
  }
},20000);

it('las páginas iniciales conservan las restricciones de acceso y el límite de lectura',async()=>{
  await expect(acting(outsider,'select public.load_application_metadata()')).rejects.toThrow(/Acceso denegado/);
  await expect(acting(outsider,"select public.load_application_page('students')")).rejects.toThrow(/Acceso denegado/);
  await expect(acting(admin,"select public.load_application_page('students',null,101)")).rejects.toThrow(/entre 1 y 100/);
  await expect(acting(admin,"select public.load_application_page('otra')")).rejects.toThrow(/colección/);
},20000);
