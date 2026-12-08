import {normalize,type State,type Student} from './domain';

export const recordConflictMessage='Otra persona modificó este expediente mientras usted lo editaba. Sus cambios siguen en el formulario. Abra el expediente actualizado en otra pestaña para revisar las diferencias antes de guardar.';
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const studentValue=(student?:Student)=>{
  if(!student)return undefined;
  const {photo,...details}=student;
  // A renewed signed URL does not mean that the stored photo was changed.
  return {...details,photo:student.photoPath&&!photo?.startsWith('data:')?undefined:photo};
};

export function isRevisionConflict(error?:{message?:string}|null){
  return Boolean(error?.message?.includes('Los datos cambiaron en otra computadora.'));
}

function mergeRecords<T>(before:T[],intended:T[],latest:T[],key:(record:T)=>string,compare:(a:T|undefined,b:T|undefined)=>boolean=equal){
  const base=new Map(before.map(record=>[key(record),record]));
  const ours=new Map(intended.map(record=>[key(record),record]));
  const result=new Map(latest.map(record=>[key(record),record]));
  for(const id of base.keys())if(!ours.has(id))throw Error('No se permite eliminar expedientes ni grupos desde un guardado.');
  for(const [id,record] of ours){
    if(compare(record,base.get(id)))continue;
    if(!compare(result.get(id),base.get(id))&&!compare(result.get(id),record)){
      throw Error('La información que está editando cambió en otra computadora. Sus cambios siguen en el formulario. Revise la versión actual antes de guardar.');
    }
    result.set(id,record);
  }
  return [...result.values()];
}

function mergeValue<T>(before:T,intended:T,latest:T):T{
  if(equal(before,intended)||equal(intended,latest))return latest;
  if(equal(before,latest))return intended;
  throw Error('La configuración cambió en otra computadora. Sus cambios siguen en el formulario. Revise la configuración actual antes de guardar.');
}

export function rebaseApplicationChanges(before:State,intended:State,latest:State):State{
  const touched=new Set<string>();
  const beforeStudents=new Map(before.students.map(student=>[student.id,student]));
  const currentStudents=new Map(latest.students.map(student=>[student.id,student]));
  for(const student of intended.students){
    if(!equal(studentValue(student),studentValue(beforeStudents.get(student.id))))touched.add(student.id);
    if(!beforeStudents.has(student.id)&&latest.students.some(current=>current.id!==student.id&&normalize(current.identification)===normalize(student.identification))){
      throw Error('Otra persona ya registró un estudiante con esta identificación. Sus datos siguen en el formulario; revise el expediente existente.');
    }
  }
  const beforeEnrollments=new Map(before.enrollments.map(enrollment=>[enrollment.id,enrollment]));
  for(const enrollment of intended.enrollments){
    if(!equal(enrollment,beforeEnrollments.get(enrollment.id)))touched.add(enrollment.studentId);
  }
  for(const id of touched){
    const byId=(state:State)=>state.enrollments.filter(enrollment=>enrollment.studentId===id).sort((a,b)=>a.id.localeCompare(b.id));
    if(!equal(studentValue(beforeStudents.get(id)),studentValue(currentStudents.get(id)))||!equal(byId(before),byId(latest))){
      throw Error(recordConflictMessage);
    }
  }
  return {
    ...latest,
    students:mergeRecords(before.students,intended.students,latest.students,student=>student.id,(a,b)=>equal(studentValue(a),studentValue(b))),
    enrollments:mergeRecords(before.enrollments,intended.enrollments,latest.enrollments,enrollment=>enrollment.id),
    groups:mergeRecords(before.groups,intended.groups,latest.groups,group=>group.id),
    years:mergeRecords(before.years,intended.years,latest.years,year=>String(year.year)),
    settings:mergeValue(before.settings,intended.settings,latest.settings),
    reportTemplates:mergeValue(before.reportTemplates,intended.reportTemplates,latest.reportTemplates),
  };
}
