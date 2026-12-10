import type {State,Student,Enrollment} from '../domain';
import {readAccess} from './session-startup';
type ReadClient={rpc:(name:string,args?:Record<string,unknown>)=>{abortSignal:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>}};
type Page<T>={items:{record:T;version:number}[];nextCursor:string|null};
export async function readInstitutionalState(client:ReadClient,signal?:AbortSignal,onProgress?:(message:string)=>void):Promise<State>{
  const request=async<T>(name:string,args?:Record<string,unknown>)=>readAccess(async timeoutSignal=>{
    signal?.throwIfAborted();
    const {data,error}=await client.rpc(name,args).abortSignal(signal?AbortSignal.any([signal,timeoutSignal]):timeoutSignal);
    if(error||!data)throw Error('No se pudo consultar la matrícula institucional. Intente nuevamente.');
    return data as T;
  },35_000,'La lectura de la matrícula tardó demasiado. Intente nuevamente.');
  const state=await request<State>('load_application_metadata');
  const versions:NonNullable<State['recordVersions']>={students:{},enrollments:{}};
  const count={students:0,enrollments:0};
  async function collection<T extends Student|Enrollment>(name:'students'|'enrollments'){
    const records=new Map<string,T>();let cursor:string|null=null;
    do{
      const page:Page<T>=await request<Page<T>>('load_application_page',{collection:name,after_id:cursor,page_size:100});
      for(const {record,version} of page.items){records.set(record.id,record);versions[name][record.id]=version}
      count[name]=records.size;
      onProgress?.(`Estudiantes: ${count.students} · Matrículas: ${count.enrollments}`);
      if(page.nextCursor&&(!page.items.length||page.nextCursor===cursor))throw Error('No se pudo continuar la lectura de la matrícula. Intente nuevamente.');
      cursor=page.nextCursor;
    }while(cursor);
    return [...records.values()];
  }
  const [students,enrollments]=await Promise.all([collection<Student>('students'),collection<Enrollment>('enrollments')]);
  signal?.throwIfAborted();
  // Preserve the metadata's starting revision: a later revision check picks up
  // records inserted/changed while the cursor pages were being read.
  return {...state,students,enrollments,recordVersions:versions};
}
