import {expect,it} from 'vitest';
import {blankEnrollment,blankStudent,type Guardian,type Row} from '../src/domain';
import {authorizedDepartureContacts,exitPermitLabel,exitPermitRows,normalizeDepartureRoles} from '../src/departure-permissions';
import {reportValue} from '../src/reports';

const contact=(name:string,identification:string,primary=false):Guardian=>({id:crypto.randomUUID(),name,identification,primary,departure:false,phone:'88880000',email:'',relationship:'Persona encargada'});
function record(id:string,grade=7,permit?:boolean,status:'Activo'|'Inactivo'='Activo',year=2027):Row{
  const student={...blankStudent(),identification:id,name:'Persona',surname1:id,exitPermit:permit};
  return {student,enrollment:{...blankEnrollment(student.id,year,[]),grade,section:'1',subgroup:'A',status}};
}

it('marca No por defecto y distingue el permiso del estudiante de la autorización de sus encargados',()=>{
  const student=blankStudent();expect(student.exitPermit).toBe(false);
  delete student.exitPermit;student.guardians=[contact('Encargado legal','QAGUARD01',true)];
  expect(exitPermitLabel(student)).toBe('No');
  expect(authorizedDepartureContacts(student)).toHaveLength(1);
  student.exitPermit=true;expect(exitPermitLabel(student)).toBe('Sí');
});

it('autoriza automáticamente a todos los encargados y mantiene los adicionales fuera del rol principal',()=>{
  const student=blankStudent();
  student.guardians=[contact('Principal','QAPRINC01',true),contact('Segundo encargado','QASECUND01')];
  student.departureContacts=[contact('Solo salida','QAEXTRA01',true)];
  const original=structuredClone(student),normalized=normalizeDepartureRoles(student);
  expect(normalized.guardians.map(g=>[g.primary,g.departure])).toEqual([[true,true],[false,true]]);
  expect(normalized.departureContacts.map(g=>[g.primary,g.departure])).toEqual([[false,true]]);
  expect(normalized.departureContacts[0].identification).toBe('QAEXTRA01');
  expect(student).toEqual(original);
});

it('incluye encargados y adicionales en el informe de salida, sin duplicar identidades',()=>{
  const row=record('QALIST01');
  row.student.guardians=[contact('Principal','QAPRINC01',true),contact('Segundo encargado','QASECUND01')];
  row.student.departureContacts=[contact('Solo salida','QAEXTRA01',true),contact('Duplicado','qaprinc01')];
  expect(authorizedDepartureContacts(row.student).map(g=>g.name)).toEqual(['Principal','Segundo encargado','Solo salida']);
  expect(reportValue(row,'departure')).toContain('Principal');
  expect(reportValue(row,'departure')).toContain('Solo salida');
  expect(reportValue(row,'guardian')).toBe('Principal');
  expect(reportValue(row,'exitPermit')).toBe('No');
});

it('filtra permisos por curso, nivel, sección completa y estado sin duplicar estudiantes',()=>{
  const yes=record('QAYES01',7,true),no=record('QANO01',7,false),legacy=record('QAOLD01',7),other=record('QAOTHER01',8,true);
  const inactive=record('QAINACTIVE01',7,true,'Inactivo');
  const history={student:yes.student,enrollment:{...yes.enrollment,id:crypto.randomUUID(),year:2026}};
  const input=[yes,no,legacy,other,inactive,history,yes];
  const scope={year:2027,grade:'',section:'7-1',status:'Activo',permit:'' as const};
  expect(exitPermitRows(input,scope).map(r=>r.student.identification)).toEqual(['QANO01','QAOLD01','QAYES01']);
  expect(exitPermitRows(input,{...scope,permit:'yes'})).toEqual([yes]);
  expect(exitPermitRows(input,{...scope,permit:'no'})).toEqual([no,legacy]);
  expect(exitPermitRows(input,{...scope,grade:'8'})).toEqual([]);
  expect(exitPermitRows(input,{...scope,status:'Inactivo'})).toEqual([inactive]);
  expect(exitPermitRows(input,{...scope,section:'8-1'})).toEqual([other]);
  expect(exitPermitRows(input,{...scope,year:2026})).toEqual([history]);
});
