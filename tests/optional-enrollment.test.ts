import {expect,it} from 'vitest';
import {activate,insurance,readiness,requiredVerificationSteps,rows,validateStudent,verificationSteps} from '../src/domain';
import {seed} from '../src/seed';

function pendingPolicy(){
  const db=seed();
  const row=rows(db,2027).find(r=>r.enrollment.status==='Inactivo')!;
  row.student.guardians.forEach(g=>g.email='');
  row.enrollment.policy='';row.enrollment.policyExpiry='';
  row.enrollment.verified=[...requiredVerificationSteps];
  row.enrollment.documents.forEach(d=>d.status='Verificado');
  row.enrollment.photoConsent='No autorizado';row.enrollment.medical.state='No posee';
  return {db,row};
}

it('confirma una matrícula sin correo ni póliza y sin marcar su verificación',()=>{
  const {db,row}=pendingPolicy();
  expect(validateStudent(row.student,db)).toEqual([]);
  expect(insurance(row.enrollment)).toEqual({label:'Pendiente',tone:'gray',days:null});
  expect(readiness(row,db)).toMatchObject({ready:true,errors:[]});
  expect(readiness(row,db).warnings.join()).toMatch(/Póliza pendiente/);
  expect(activate(db,[row.enrollment.id]).activated).toEqual([row.enrollment.id]);
  expect(row.enrollment.policy).toBe('');
  expect(row.enrollment.verified).not.toContain('Póliza');
  expect(row.student.guardians.every(g=>g.email==='')).toBe(true);
});

it('la póliza es la única verificación opcional y las demás siguen bloqueando',()=>{
  expect(verificationSteps.filter(step=>!requiredVerificationSteps.includes(step))).toEqual(['Póliza']);
  for(const step of requiredVerificationSteps){
    const {db,row}=pendingPolicy();
    row.enrollment.verified=row.enrollment.verified.filter(value=>value!==step);
    expect(readiness(row,db).ready,step).toBe(false);
  }
});

it('conserva los datos parciales de póliza para completarlos posteriormente',()=>{
  const {db,row}=pendingPolicy();
  row.enrollment.policy='POLIZA-DE-PRUEBA';
  expect(insurance(row.enrollment).label).toBe('Pendiente');
  expect(readiness(row,db).ready).toBe(true);
  expect(activate(db,[row.enrollment.id]).activated).toHaveLength(1);
  expect(row.enrollment.policy).toBe('POLIZA-DE-PRUEBA');
  row.enrollment.policyExpiry='2090-12-31';
  expect(insurance(row.enrollment).label).toBe('Vigente');
});
