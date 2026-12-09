import {afterEach,expect,it,vi} from 'vitest';
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('../src/lib/supabase',()=>({institutionalClient:()=>({rpc})}));
import {persist} from '../src/store';
import {seed} from '../src/seed';
import {applicationChanges,concurrentApplicationChanges} from '../src/application-changes';
afterEach(()=>{vi.unstubAllEnvs();rpc.mockReset()});

it('el guardado institucional utiliza la nueva operación y envía solo los cambios',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous);next.students[0].phone='88887777';
  rpc.mockResolvedValue({data:{...next,revision:previous.revision+1},error:null});
  const saved=await persist(next,previous.revision,previous);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('save_application_changes',{
    next_state:applicationChanges(next,previous),expected_revision:previous.revision,
  });
  expect(saved.revision).toBe(previous.revision+1);
});

it('un error no sobrescribe el estado ni reintenta la escritura automáticamente',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous);next.students[0].phone='88887777';
  const snapshot=structuredClone(next);
  rpc.mockResolvedValue({data:null,error:{code:'57014'}});
  await expect(persist(next,previous.revision,previous)).rejects.toThrow('Sus cambios siguen en el formulario');
  expect(next).toEqual(snapshot);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('consulta la revisión actual y vuelve a guardar únicamente cuando los expedientes editados no cambiaron',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous),latest=structuredClone(previous);
  next.students[0].phone='88881111';latest.students[1].phone='88882222';latest.revision++;
  const saved={...latest,students:latest.students.map((student,index)=>index===0?next.students[0]:student),revision:latest.revision+1};
  rpc.mockResolvedValueOnce({data:null,error:{message:'Los datos cambiaron en otra computadora. Actualice la información antes de guardar.'}})
    .mockResolvedValueOnce({data:latest,error:null}).mockResolvedValueOnce({data:saved,error:null});
  expect(await persist(next,previous.revision,previous)).toEqual(saved);
  expect(rpc.mock.calls.map(call=>call[0])).toEqual(['save_application_changes','load_application','save_application_changes']);
  expect(rpc.mock.calls[2][1].expected_revision).toBe(latest.revision);
  expect(rpc.mock.calls[2][1].next_state.students.map((student:{id:string})=>student.id)).toEqual([next.students[0].id]);
  expect(latest.students[0].phone).toBe(previous.students[0].phone);
});

it('conserva los datos del formulario y no vuelve a escribir cuando cambia el mismo expediente',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous),latest=structuredClone(previous);
  next.students[0].phone='88881111';latest.students[0].phone='88882222';latest.revision++;
  rpc.mockResolvedValueOnce({data:null,error:{message:'Los datos cambiaron en otra computadora.'}}).mockResolvedValueOnce({data:latest,error:null});
  await expect(persist(next,previous.revision,previous)).rejects.toThrow('Otra persona modificó este expediente');
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(next.students[0].phone).toBe('88881111');
});

it('limita los reintentos ante actividad simultánea continua',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed(),next=structuredClone(previous);next.students[0].phone='88881111';
  rpc.mockImplementation(async(name:string)=>name==='load_application'
    ?{data:{...previous,revision:previous.revision+1},error:null}
    :{data:null,error:{message:'Los datos cambiaron en otra computadora.'}});
  await expect(persist(next,previous.revision,previous)).rejects.toThrow('Hay guardados simultáneos');
  expect(rpc.mock.calls.filter(call=>call[0]==='save_application_changes')).toHaveLength(3);
});

it('con versiones de registros guarda directamente sin reintentar por revisiones generales antiguas',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed();previous.recordVersions={students:Object.fromEntries(previous.students.map(student=>[student.id,1])),enrollments:Object.fromEntries(previous.enrollments.map(enrollment=>[enrollment.id,1]))};
  const next=structuredClone(previous);next.students[0].phone='88887770';
  rpc.mockResolvedValue({data:{...next,revision:previous.revision+6},error:null});
  expect((await persist(next,previous.revision,previous)).revision).toBe(previous.revision+6);
  expect(rpc).toHaveBeenCalledExactlyOnceWith('save_application_concurrent',{
    next_state:{...concurrentApplicationChanges(next,previous),compactSave:true},expected_revision:previous.revision,
  });
  expect(rpc.mock.calls[0][1].next_state).not.toHaveProperty('studentIds');
});

it('reintenta una contención transaccional revertida y no recarga todo el padrón dentro del guardado',async()=>{
  vi.stubEnv('MODE','production');
  const previous=seed();previous.recordVersions={students:Object.fromEntries(previous.students.map(student=>[student.id,1])),enrollments:Object.fromEntries(previous.enrollments.map(enrollment=>[enrollment.id,1]))};
  const next=structuredClone(previous);next.students[0].phone='88880009';
  const receipt={saved:true,revision:previous.revision+1,students:[{...next.students[0],version:2}],enrollments:[],groups:next.groups,years:next.years,settings:next.settings,reportTemplates:next.reportTemplates};
  rpc.mockResolvedValueOnce({data:null,error:{code:'55P03',message:'canceling statement due to lock timeout'}}).mockResolvedValueOnce({data:receipt,error:null});
  const saved=await persist(next,previous.revision,previous);
  expect(saved.students[0].phone).toBe('88880009');expect(saved.syncRevision).toBe(previous.revision);
  expect(rpc.mock.calls.map(call=>call[0])).toEqual(['save_application_concurrent','save_application_concurrent']);
});
