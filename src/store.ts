import type {State} from './domain';
import {institutionalClient} from './lib/supabase';
import * as local from './store-local';
import {applicationChanges,concurrentApplicationChanges} from './application-changes';
import {uploadStudentPhotos,hydrateStudentPhotos,releaseStudentPhotoUploads} from './lib/student-photos';
import {isRevisionConflict,rebaseApplicationChanges} from './concurrent-save';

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
export async function loadRevision():Promise<number>{
  if(import.meta.env.MODE==='test')return (await local.loadState()).revision;
  const {data,error}=await institutionalClient().from('application_control').select('revision').eq('id',1).single();
  if(error||!data)throw Error('No se pudo comprobar la actualización de la matrícula.');
  return data.revision;
}
export async function persist(next:State,expectedRevision:number,previous?:State):Promise<State>{
  if(import.meta.env.MODE==='test')return local.persist(next,expectedRevision);
  const client=institutionalClient();
  let base=previous,desired=next,revision=expectedRevision;
  for(let attempt=0;attempt<3;attempt++){
    const concurrent=Boolean(base?.recordVersions);
    const changes=base?(concurrent?concurrentApplicationChanges(desired,base):applicationChanges(desired,base)):undefined;
    const students=changes?await uploadStudentPhotos(changes.students,client):[];
    const {data,error}=await client.rpc(concurrent?'save_application_concurrent':base?'save_application_changes':'save_application',{
      next_state:changes?{...changes,students}:desired,expected_revision:revision,
    });
    if(error&&base&&isRevisionConflict(error)){
      if(attempt===2)throw Error('Hay guardados simultáneos. Sus cambios siguen en el formulario. Intente guardar nuevamente.');
      const latest=await loadState();
      desired=rebaseApplicationChanges(base,desired,latest);
      base=latest;revision=latest.revision;
      continue;
    }
    if(error||!data)throw Error(saveErrorMessage(error));
    releaseStudentPhotoUploads(students);
    return hydrateStudentPhotos(data as State,client);
  }
  throw Error('Hay guardados simultáneos. Sus cambios siguen en el formulario. Intente guardar nuevamente.');
}
export function initializeState(){return loadState()}
