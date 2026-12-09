import {expect,it} from 'vitest';
import {applyApplicationUpdates,applySaveReceipt,type SaveReceipt} from '../src/save-receipt';
import {seed} from '../src/seed';

it('aplica valores autoritativos y versiones sin perder cambios locales ni marcar el padrón como sincronizado',()=>{
  const before=seed(),desired=structuredClone(before),student=desired.students[0];
  before.recordVersions={students:{[student.id]:1},enrollments:{}};
  student.phone='88889999';student.photo='data:image/jpeg;base64,cHJ1ZWJh';
  const receipt:SaveReceipt={saved:true,revision:before.revision+8,students:[{...student,name:'Nombre normalizado',version:2}],enrollments:[],groups:before.groups,years:before.years,settings:before.settings,reportTemplates:before.reportTemplates};
  const saved=applySaveReceipt(desired,before,receipt,[{...student,photo:null,photoPath:student.id+'/foto.jpg'}]);
  expect(saved.students[0].name).toBe('Nombre normalizado');expect(saved.students[0].phone).toBe('88889999');
  expect(saved.students[0].photoPath).toBe(student.id+'/foto.jpg');expect(saved.students[0].photo).toBe(student.photo);
  expect(saved.recordVersions!.students[student.id]).toBe(2);expect(saved.syncRevision).toBe(before.revision);
  expect(saved.revision).toBe(receipt.revision);expect(saved.students[1]).toEqual(before.students[1]);
  expect(desired.students[0]).not.toHaveProperty('photoPath');
});
it('integra cambios ajenos después del acuse sin omitir el expediente propio ni los demás registros',()=>{
  const previous=seed(),updates=structuredClone(previous);
  previous.students[0].phone='88889999';updates.students=[{...updates.students[1],phone:'88887777'}];updates.enrollments=[];updates.revision+=10;
  const saved=applyApplicationUpdates(previous,updates);
  expect(saved.students[0].phone).toBe('88889999');expect(saved.students[1].phone).toBe('88887777');
  expect(saved.students).toHaveLength(previous.students.length);expect(saved.enrollments).toEqual(previous.enrollments);
  expect(saved.syncRevision).toBe(updates.revision);
});
