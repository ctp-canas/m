import {applySaveReceipt,applyApplicationUpdates,type SaveReceipt} from './save-receipt';
import type {State} from './domain';
import {institutionalClient} from './lib/supabase';
import * as local from './store-local';
import {applicationChanges,concurrentApplicationChanges} from './application-changes';
import {uploadStudentPhotos,hydrateStudentPhotos,releaseStudentPhotoUploads} from './lib/student-photos';
import {isRevisionConflict,rebaseApplicationChanges} from './concurrent-save';
import {readInstitutionalState} from './lib/application-reader';

export function saveErrorMessage(error?:{code?:string;message?:string}|null){
  if(error?.code&&['55P03','40P01','40001'].includes(error.code))return 'Hay otros guardados en curso. Sus cambios siguen en el formulario. Intente guardar nuevamente.';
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
export async function loadUpdates(previous:State):Promise<State>{
  if(import.meta.env.MODE==='test')return local.loadState();
  const client=institutionalClient();
  const {data,error}=await client.rpc('load_application_updates',{known_versions:previous.recordVersions??{students:{},enrollments:{}}});
  if(error||!data)throw Error(error?.message||'No se pudo actualizar la consulta institucional.');
  const updates=await hydrateStudentPhotos(data as State,client);
  return applyApplicationUpdates(previous,updates);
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
  for(let attempt=0;attempt<6;attempt++){
    const concurrent=Boolean(base?.recordVersions);
    const changes=base?(concurrent?concurrentApplicationChanges(desired,base):applicationChanges(desired,base)):undefined;
    const students=changes?await uploadStudentPhotos(changes.students,client):[];
    const {data,error}=await client.rpc(concurrent?'save_application_concurrent':base?'save_application_changes':'save_application',{
      next_state:changes?{...changes,students,...(concurrent?{compactSave:true}:{})}:desired,expected_revision:revision,
    });
    // These PostgreSQL errors roll back the transaction, so retrying cannot
    // duplicate an enrollment. Never retry an unknown network/commit outcome.
    if(error&&concurrent&&['55P03','40P01','40001'].includes(error.code)&&attempt<5){
      await new Promise(resolve=>setTimeout(resolve,450+attempt*200+Math.floor(Math.random()*200)));
      continue;
    }
    if(error&&base&&isRevisionConflict(error)){
      if(attempt>=2)throw Error('Hay guardados simultáneos. Sus cambios siguen en el formulario. Intente guardar nuevamente.');
      const latest=await loadState();
      desired=rebaseApplicationChanges(base,desired,latest);
      base=latest;revision=latest.revision;
      continue;
    }
    if(error||!data)throw Error(saveErrorMessage(error));
    releaseStudentPhotoUploads(students);
    if((data as SaveReceipt).saved===true&&base){
      const saved=applySaveReceipt(desired,base,data as SaveReceipt,students);
      const touched=new Set([...students.map(student=>student.id),...(data as SaveReceipt).enrollments.map(enrollment=>enrollment.studentId)]);
      const changedPhotos=saved.students.filter(student=>student.photoPath&&touched.has(student.id));
      if(!changedPhotos.length)return saved;
      const previews=await hydrateStudentPhotos({...saved,students:changedPhotos},client);
      const byId=new Map(previews.students.map(student=>[student.id,student]));
      return {...saved,students:saved.students.map(student=>byId.get(student.id)??student)};
    }
    return hydrateStudentPhotos(data as State,client);
  }
  throw Error('Hay guardados simultáneos. Sus cambios siguen en el formulario. Intente guardar nuevamente.');
}
export async function initializeState(signal?:AbortSignal,onProgress?:(message:string)=>void){
  if(import.meta.env.MODE==='test')return local.loadState();
  const client=institutionalClient();
  return hydrateStudentPhotos(await readInstitutionalState(client,signal,onProgress),client);
}
