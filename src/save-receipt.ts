import type {Enrollment,State,Student} from './domain';
import type {StudentChange} from './application-changes';
type StudentReceipt=Pick<Student,'id'|'identification'|'idType'|'name'|'surname1'|'surname2'|'birthdate'|'gender'|'previousSchool'|'createdAt'>&{version:number};
type EnrollmentReceipt=Pick<Enrollment,'id'|'studentId'|'year'|'status'|'effectiveDate'|'updatedAt'|'confirmedAt'>&{version:number};
export type SaveReceipt={saved:true;revision:number;students:StudentReceipt[];enrollments:EnrollmentReceipt[];groups:State['groups'];years:State['years'];settings:State['settings'];reportTemplates:State['reportTemplates']};
export function applySaveReceipt(desired:State,before:State,receipt:SaveReceipt,uploaded:StudentChange[]):State{
  const students=new Map(desired.students.map(student=>[student.id,student]));
  const enrollments=new Map(desired.enrollments.map(enrollment=>[enrollment.id,enrollment]));
  const versions={students:{...before.recordVersions?.students},enrollments:{...before.recordVersions?.enrollments}};
  for(const upload of uploaded){
    const current=students.get(upload.id);if(!current)continue;
    // Storage returns the persisted path; the preview is hydrated separately.
    if(upload.photoPath)students.set(upload.id,{...current,photoPath:upload.photoPath});
  }
  for(const {version,...record} of receipt.students){
    const current=students.get(record.id);if(!current)throw Error('Falta el expediente que acaba de guardarse.');
    students.set(record.id,{...current,...record});versions.students[record.id]=version;
  }
  for(const {version,...record} of receipt.enrollments){
    const current=enrollments.get(record.id);if(!current)throw Error('Falta la matrícula que acaba de guardarse.');
    enrollments.set(record.id,{...current,...record});versions.enrollments[record.id]=version;
  }
  return {...desired,revision:receipt.revision,syncRevision:before.syncRevision??before.revision,recordVersions:versions,
    students:[...students.values()],enrollments:[...enrollments.values()],groups:receipt.groups,years:receipt.years,
    settings:receipt.settings,reportTemplates:receipt.reportTemplates};
}
export function applyApplicationUpdates(before:State,updates:State):State{
  const students=new Map(before.students.map(record=>[record.id,record]));
  const enrollments=new Map(before.enrollments.map(record=>[record.id,record]));
  updates.students.forEach(record=>students.set(record.id,record));
  updates.enrollments.forEach(record=>enrollments.set(record.id,record));
  return {...before,...updates,students:[...students.values()],enrollments:[...enrollments.values()],syncRevision:updates.revision};
}
