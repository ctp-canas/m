import {normalize,sortName,type Guardian,type Row,type Student} from './domain';

export const exitPermitTitle='Permiso de salida por sección';
export const exitPermitColumns=['identification','name','group','exitPermit'];
export type ExitPermitFilter=''|'yes'|'no';
export const exitPermitLabel=(student:Pick<Student,'exitPermit'>)=>student.exitPermit===true?'Sí':'No';

// Roles are determined by the contact list. Additional contacts never become the
// student's primary guardian, even if a legacy record has inconsistent flags.
export function normalizeDepartureRoles(student:Student):Student{
  return {...student,
    guardians:student.guardians.map(contact=>({...contact,departure:true})),
    departureContacts:student.departureContacts.map(contact=>({...contact,primary:false,departure:true})),
  };
}

export function authorizedDepartureContacts(student:Student):Guardian[]{
  const normalized=normalizeDepartureRoles(student);
  const seen=new Set<string>();
  return [...normalized.guardians.sort((a,b)=>Number(b.primary)-Number(a.primary)),...normalized.departureContacts].filter(contact=>{
    if(!contact.name?.trim())return false;
    const identity=contact.identification?.trim()||'';
    const key=identity?`id:${normalize(identity)}`:`person:${normalize(contact.name)}:${(contact.phone||'').replace(/\D/g,'')}`;
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
}

export function exitPermitRows(records:Row[],filters:{year:number;grade:string;section:string;status:string;permit:ExitPermitFilter}):Row[]{
  const unique=new Map<string,Row>();
  for(const row of records){
    const {student,enrollment}=row;
    if(enrollment.year!==filters.year||filters.grade&&enrollment.grade!==Number(filters.grade)
      ||filters.section&&`${enrollment.grade}-${enrollment.section}`!==filters.section
      ||filters.status&&enrollment.status!==filters.status
      ||filters.permit==='yes'&&student.exitPermit!==true
      ||filters.permit==='no'&&student.exitPermit===true)continue;
    const key=`${student.id}:${enrollment.year}`;
    if(!unique.has(key))unique.set(key,row);
  }
  return [...unique.values()].sort(sortName);
}
