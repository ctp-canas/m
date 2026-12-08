import type {State,Student} from './domain';

export type StudentChange=Omit<Student,'photo'>&{photo?:string|null};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function changed<T extends {id:string}>(next:T[],previous:T[]){
  const before=new Map(previous.map(item=>[item.id,item]));
  return next.filter(item=>!equal(item,before.get(item.id)));
}

export function applicationChanges(next:State,previous:State){
  const before=new Map(previous.students.map(student=>[student.id,student]));
  const students:StudentChange[]=[];
  for(const student of next.students){
    const old=before.get(student.id);
    const {photo,...details}=student;
    const {photo:oldPhoto,...oldDetails}=old??{};
    if(old&&photo===oldPhoto&&equal(details,oldDetails))continue;
    // Absent photo means preserve it; explicit null means remove it.
    students.push(old&&photo===oldPhoto?details:{...details,photo:photo??null});
  }
  return {
    studentIds:next.students.map(student=>student.id),
    enrollmentIds:next.enrollments.map(enrollment=>enrollment.id),
    groupIds:next.groups.map(group=>group.id),
    students,enrollments:changed(next.enrollments,previous.enrollments),
    groups:changed(next.groups,previous.groups),years:next.years,
    settings:next.settings,reportTemplates:next.reportTemplates,
  };
}


// Baselines are separate from student details and never contain photographs.
export function concurrentApplicationChanges(next:State,previous:State){
  if(!previous.recordVersions)throw Error('Actualice la información antes de guardar. Sus cambios siguen en el formulario.');
  const changes=applicationChanges(next,previous);
  const touched=new Set([...changes.students.map(student=>student.id),...changes.enrollments.map(enrollment=>enrollment.studentId)]);
  const removed=<T>(before:T[],after:T[],key:(item:T)=>string)=>before.filter(item=>!after.some(current=>key(current)===key(item))).map(key);
  const {studentIds:_students,enrollmentIds:_enrollments,groupIds:_groups,...payload}=changes;
  return {
    ...payload,
    years:next.years.filter(year=>!equal(year,previous.years.find(old=>old.year===year.year))),
    baselines:{
      students:Object.fromEntries([...touched].map(id=>[id,{
        version:previous.recordVersions!.students[id]??null,
        enrollments:Object.fromEntries(previous.enrollments.filter(enrollment=>enrollment.studentId===id).map(enrollment=>{
          const version=previous.recordVersions!.enrollments[enrollment.id];
          if(version===undefined)throw Error('Actualice la información antes de guardar. Sus cambios siguen en el formulario.');
          return [enrollment.id,version];
        })),
      }])),
      groups:Object.fromEntries(changes.groups.map(group=>[group.id,previous.groups.find(old=>old.id===group.id)??null])),
      years:Object.fromEntries(next.years.filter(year=>!equal(year,previous.years.find(old=>old.year===year.year))).map(year=>[year.year,previous.years.find(old=>old.year===year.year)??null])),
      settings:previous.settings,reportTemplates:previous.reportTemplates,
    },
    removedRecords:{
      students:removed(previous.students,next.students,item=>item.id),
      enrollments:removed(previous.enrollments,next.enrollments,item=>item.id),
      groups:removed(previous.groups,next.groups,item=>item.id),
      years:removed(previous.years,next.years,item=>String(item.year)),
    },
  };
}
