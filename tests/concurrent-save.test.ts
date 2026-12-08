import {expect,it} from 'vitest';
import {blankStudent} from '../src/domain';
import {seed} from '../src/seed';
import {rebaseApplicationChanges,recordConflictMessage} from '../src/concurrent-save';

it('conserva el trabajo de dos computadoras sobre expedientes diferentes sin modificar los borradores',()=>{
  const before=seed(),ours=structuredClone(before),latest=structuredClone(before);
  ours.students[0].phone='88881111';const ownEnrollment=ours.enrollments.find(item=>item.studentId===ours.students[0].id)!;ownEnrollment.notes='Cambio de la segunda computadora';
  latest.students[1].phone='88882222';const remoteEnrollment=latest.enrollments.find(item=>item.studentId===latest.students[1].id)!;remoteEnrollment.notes='Cambio ya guardado';latest.revision++;
  const snapshot=structuredClone(ours),merged=rebaseApplicationChanges(before,ours,latest);
  expect(merged.students[0].phone).toBe('88881111');
  expect(merged.students[1].phone).toBe('88882222');
  expect(merged.enrollments.find(item=>item.id===ownEnrollment.id)?.notes).toBe('Cambio de la segunda computadora');
  expect(merged.enrollments.find(item=>item.id===remoteEnrollment.id)?.notes).toBe('Cambio ya guardado');
  expect(merged.revision).toBe(latest.revision);
  expect(ours).toEqual(snapshot);
});

it('detiene el guardado si otra persona modificó el mismo expediente, incluidos datos de matrícula',()=>{
  const before=seed(),ours=structuredClone(before),latest=structuredClone(before);
  ours.students[0].phone='88881111';latest.students[0].address='Dirección modificada por otra persona';
  expect(()=>rebaseApplicationChanges(before,ours,latest)).toThrow(recordConflictMessage);
  const other=structuredClone(before);
  const enrollment=other.enrollments.find(item=>item.studentId===ours.students[0].id)!;
  enrollment.notes='Información de matrícula actualizada';
  expect(()=>rebaseApplicationChanges(before,ours,other)).toThrow(recordConflictMessage);
});

it('incorpora nuevas altas y configuración ajenas sin reemplazarlas con datos antiguos',()=>{
  const before=seed(),ours=structuredClone(before),latest=structuredClone(before);
  ours.students[0].phone='88881111';
  const remote={...blankStudent(),identification:'QAREMOTE01',name:'Persona',surname1:'Prueba'};
  latest.students.push(remote);latest.settings.phone='88883333';latest.years.push({year:2028,status:'Preparación'});
  const merged=rebaseApplicationChanges(before,ours,latest);
  expect(merged.students).toContainEqual(remote);
  expect(merged.settings.phone).toBe('88883333');
  expect(merged.years).toContainEqual({year:2028,status:'Preparación'});
  const duplicate={...remote,id:crypto.randomUUID()};ours.students.push(duplicate);
  expect(()=>rebaseApplicationChanges(before,ours,latest)).toThrow(/ya registró un estudiante/);
});

it('ignora cambios de enlaces temporales, pero protege un reemplazo real de la fotografía',()=>{
  const before=seed();before.students[0].photoPath=before.students[0].id+'/'+crypto.randomUUID()+'.jpg';
  before.students[0].photo='https://prueba.invalid/foto?token=anterior';
  const ours=structuredClone(before),latest=structuredClone(before);
  ours.students[0].phone='88881111';latest.students[0].photo='https://prueba.invalid/foto?token=nuevo';
  expect(rebaseApplicationChanges(before,ours,latest).students[0].phone).toBe('88881111');
  latest.students[0].photoPath=latest.students[0].id+'/'+crypto.randomUUID()+'.jpg';
  expect(()=>rebaseApplicationChanges(before,ours,latest)).toThrow(recordConflictMessage);
});

it('no omite registros ni reemplaza configuración modificada por otra persona',()=>{
  const before=seed(),ours=structuredClone(before),latest=structuredClone(before);
  ours.students.pop();
  expect(()=>rebaseApplicationChanges(before,ours,latest)).toThrow(/No se permite eliminar/);
  ours.students=structuredClone(before.students);ours.settings.phone='88881111';latest.settings.phone='88882222';
  expect(()=>rebaseApplicationChanges(before,ours,latest)).toThrow(/configuración cambió/);
});
