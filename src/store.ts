import type {State} from './domain';
import {institutionalClient} from './lib/supabase';
import * as local from './store-local';
import {applicationChanges} from './application-changes';
import {uploadStudentPhotos,hydrateStudentPhotos,releaseStudentPhotoUploads} from './lib/student-photos';

export function saveErrorMessage(error?:{code?:string;message?:string}|null){
  if(error?.code==='57014'||/statement timeout/i.test(error?.message??'')){
    return 'El guardado tardó demasiado y se canceló. Sus cambios siguen en el formulario. Intente guardar nuevamente.';
  }
  return error?.message||'No se pudo guardar. Sus cambios siguen en el formulario.';
}

export async function loadState():Promise<State>{
  if(import.meta.env.MODE==='test')return local.loadState();
  const {data,error}=await institutionalClient().rpc('load_application');
  if(error||!data)throw Error(error?.message||'No se pudo consultar la matrícula institucional.');
  return hydrateStudentPhotos(data as State,institutionalClient());
}
export async function persist(next:State,expectedRevision:number,previous?:State):Promise<State>{
  if(import.meta.env.MODE==='test')return local.persist(next,expectedRevision);
  const client=institutionalClient();
  const changes=previous?applicationChanges(next,previous):undefined;
  const students=changes?await uploadStudentPhotos(changes.students,client):[];
  const {data,error}=await client.rpc(previous?'save_application_changes':'save_application',{
    next_state:changes?{...changes,students}:next,expected_revision:expectedRevision,
  });
  if(error||!data)throw Error(saveErrorMessage(error));
  releaseStudentPhotoUploads(students);
  return hydrateStudentPhotos(data as State,client);
}
export function initializeState(){return loadState()}
