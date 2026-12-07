import {expect,it} from 'vitest';
import {blankStudent} from '../src/domain';
import {seed} from '../src/seed';
import {applicationChanges} from '../src/application-changes';

it('envía solo los expedientes modificados y omite fotografías que no cambiaron',()=>{
  const previous=seed();previous.students=Array.from({length:689},(_,index)=>({...blankStudent(),name:'Prueba',surname1:'Carga',identification:`QACHANGE${index}`}));
  previous.students[0].photo='data:image/jpeg;base64,'+'A'.repeat(11_184_812);
  const next=structuredClone(previous);next.students[0].phone='88887777';
  const payload=applicationChanges(next,previous);
  expect(payload.students).toHaveLength(1);
  expect(payload.students[0].id).toBe(next.students[0].id);
  expect(payload.students[0]).not.toHaveProperty('photo');
  expect(payload.studentIds).toHaveLength(689);
  expect(payload.enrollments).toEqual([]);
  expect(payload.groups).toEqual([]);
  expect(JSON.stringify(payload).length).toBeLessThan(80_000);
  expect(previous.students[0].phone).toBe('');
});

it('distingue una fotografía nueva de su eliminación explícita',()=>{
  const previous=seed();previous.students[0].photo='data:image/png;base64,ANTERIOR';
  const next=structuredClone(previous);next.students[0].photo='data:image/png;base64,NUEVA';
  expect(applicationChanges(next,previous).students[0].photo).toBe(next.students[0].photo);
  delete next.students[0].photo;
  expect(applicationChanges(next,previous).students[0]).toHaveProperty('photo',null);
});

it('incluye altas, movimientos y listas completas de identificadores para proteger los registros',()=>{
  const previous=seed(),next=structuredClone(previous);
  const student={...blankStudent(),identification:'QANEW001',name:'Persona',surname1:'Prueba'};
  next.students.push(student);next.enrollments[0].notes='Observación actualizada';
  next.students.splice(0,1);
  const payload=applicationChanges(next,previous);
  expect(payload.students.map(item=>item.id)).toEqual([student.id]);
  expect(payload.studentIds).not.toContain(previous.students[0].id);
  expect(payload.enrollments).toEqual([next.enrollments[0]]);
  expect(payload.enrollmentIds).toHaveLength(next.enrollments.length);
});
