import {expect,it,vi} from 'vitest';
import {readInstitutionalState} from '../src/lib/application-reader';
import {seed} from '../src/seed';

it('reúne todas las páginas sin duplicados y conserva datos, fotografías, versiones y revisión inicial',async()=>{
  const original=seed();original.revision=7;original.students=original.students.slice(0,3);original.enrollments=original.enrollments.slice(0,3);
  original.students[0].photo='data:image/jpeg;base64,Zm90by1maWN0aWNpYQ==';
  const progress=vi.fn();
  const rpc=vi.fn((name:string,args?:Record<string,unknown>)=>({abortSignal:async()=>{
    if(name==='load_application_metadata')return {data:{...original,students:[],enrollments:[],recordVersions:{students:{},enrollments:{}}},error:null};
    const records=original[args!.collection as 'students'|'enrollments'];
    const start=args!.after_id?2:0,items=records.slice(start,start+2).map(record=>({record,version:3}));
    return {data:{items,nextCursor:start===0?items.at(-1)!.record.id:null},error:null};
  }}));
  const result=await readInstitutionalState({rpc},undefined,progress);
  expect(result.students).toEqual(original.students);expect(result.enrollments).toEqual(original.enrollments);
  expect(result.groups).toEqual(original.groups);expect(result.audit).toEqual(original.audit);expect(result.revision).toBe(7);
  expect(result.recordVersions!.students).toEqual(Object.fromEntries(original.students.map(student=>[student.id,3])));
  expect(result.recordVersions!.enrollments).toEqual(Object.fromEntries(original.enrollments.map(enrollment=>[enrollment.id,3])));
  expect(rpc.mock.calls.filter(call=>call[0]==='load_application_page')).toHaveLength(4);expect(progress).toHaveBeenCalled();
});
it('no presenta un padrón parcial como si se hubiera completado cuando falla una página',async()=>{
  const original=seed();
  const rpc=(name:string)=>({abortSignal:async()=>name==='load_application_metadata'?{data:{...original,students:[],enrollments:[]},error:null}:{data:null,error:{message:'Sin conexión'}}});
  await expect(readInstitutionalState({rpc})).rejects.toThrow('No se pudo consultar la matrícula');
});
it('una pantalla desmontada no inicia lecturas ni aplica la respuesta de otra sesión',async()=>{
  const controller=new AbortController();controller.abort();const rpc=vi.fn();
  await expect(readInstitutionalState({rpc},controller.signal)).rejects.toThrow();expect(rpc).not.toHaveBeenCalled();
});
