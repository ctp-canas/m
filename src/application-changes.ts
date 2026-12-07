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
