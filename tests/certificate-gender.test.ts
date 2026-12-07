import {readFileSync,writeFileSync} from 'node:fs';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {buildStudentSheet,studentSheetFields} from '../src/enrollment-certificate';
import {rows,sectionLabel,type Row} from '../src/domain';
import {seed} from '../src/seed';
import {buildReportPdf} from '../src/reports';
import {originColumns,originTitle,seventhGradeRows} from '../src/origin-report';
import {scopedGenderStatistics} from '../src/statistics-page';
import {transferPdf} from '../src/transfer-report';
import {exitPermitColumns,exitPermitRows,exitPermitTitle} from '../src/departure-permissions';
import {reportValue} from '../src/reports';
const {downloadPhoto}=vi.hoisted(()=>({downloadPhoto:vi.fn()}));
vi.mock('../src/lib/student-photos',()=>({downloadStudentPhoto:downloadPhoto}));

// Exercise the actual packaged fonts and loader, without external network access.
beforeAll(()=>vi.stubGlobal('fetch',vi.fn(async (url:unknown)=>new Response(new Uint8Array(readFileSync(
  String(url).includes('-Bold')?'src/assets/fonts/LibreBaskerville-Bold.ttf':'src/assets/fonts/LibreBaskerville-Regular.ttf'
))))));
afterAll(()=>vi.unstubAllGlobals());

function expectTwelvePointText(doc:Awaited<ReturnType<typeof buildStudentSheet>>){
  const pages=(doc.internal as unknown as {pages:string[][]}).pages;
  const sizes=pages.flat().join('\n').matchAll(/\/F\d+ ([\d.]+) Tf/g);
  expect([...sizes].map(match=>Number(match[1]))).not.toHaveLength(0);
  expect([...pages.flat().join('\n').matchAll(/\/F\d+ ([\d.]+) Tf/g)].every(match=>Number(match[1])===12)).toBe(true);
  expect(doc.getFont().fontName).toBe('Libre Baskerville');
}

describe('Hoja de datos del estudiante',()=>{
  const crest=new Uint8Array(readFileSync('public/assets/escudo.jpeg'));
  const options={institution:'Colegio Técnico Profesional de Cañas',issuedOn:'2027-02-12',artwork:{
    header:new Uint8Array(readFileSync('public/assets/encabezado.png')),
    footer:new Uint8Array(readFileSync('public/assets/pie.png')),
  }};
  const active=rows(seed(),2027).find(r=>r.enrollment.status==='Activo')!;
  it('imprime el permiso Sí/No por sección y lo incluye en la identificación del estudiante',async()=>{
    const db=seed();
    const all=rows(db,2027),sample=all.find(r=>r.enrollment.status==='Activo')!;
    sample.student.exitPermit=true;
    expect(studentSheetFields(sample).identification.find(field=>field.label==='Permiso de salida')?.value).toBe('Sí');
    const selected=exitPermitRows(all,{year:2027,grade:String(sample.enrollment.grade),section:sectionLabel(sample.enrollment),status:'Activo',permit:''});
    expect(selected.some(r=>reportValue(r,'exitPermit')==='Sí')).toBe(true);
    expect(selected.some(r=>reportValue(r,'exitPermit')==='No')).toBe(true);
    const doc=await buildReportPdf(selected,exitPermitColumns,exitPermitTitle,2027,db,false,{},options.artwork);
    expectTwelvePointText(doc);
    if(process.env.QA_EXIT_PDF)writeFileSync(process.env.QA_EXIT_PDF,Buffer.from(doc.output('arraybuffer')));
  });
  it('genera el PDF carta vertical y coloca el marco sin fotografía cuando falta',async()=>{
    const doc=await buildStudentSheet(active,options);
    expectTwelvePointText(doc);
    expect(doc.internal.pageSize.getWidth()).toBe(612);
    expect(doc.internal.pageSize.getHeight()).toBe(792);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(doc.output().match(/\/Subtype \/Image\b/g)).toHaveLength(2);
  });
  it('incrusta la fotografía que viene en el expediente',async()=>{
    const student={...active.student,photo:`data:image/jpeg;base64,${Buffer.from(crest).toString('base64')}`};
    const doc=await buildStudentSheet({...active,student},options);
    expect(doc.output().match(/\/Subtype \/Image\b/g)).toHaveLength(3);
    if(process.env.QA_CERTIFICATE_PDF)writeFileSync(process.env.QA_CERTIFICATE_PDF,Buffer.from(doc.output('arraybuffer')));
  });
  it('incrusta la fotografía privada sin depender del vencimiento de la vista previa',async()=>{
    const path=active.student.id+'/'+crypto.randomUUID()+'.jpg';
    downloadPhoto.mockResolvedValue(`data:image/jpeg;base64,${Buffer.from(crest).toString('base64')}`);
    const student={...active.student,photoPath:path,photo:'https://prueba.invalid/vista-vencida'};
    const doc=await buildStudentSheet({...active,student},options);
    expect(downloadPhoto).toHaveBeenCalledWith(path);
    expect(doc.output().match(/\/Subtype \/Image\b/g)).toHaveLength(3);
  });
  it('genera una continuación legible para datos extensos',async()=>{
    const student={...active.student,address:'Dirección extensa de prueba. '.repeat(900)};
    const doc=await buildStudentSheet({...active,student},options);
    expectTwelvePointText(doc);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  });
  it('pagina el informe de procedencia con nombres largos y recursos institucionales',async()=>{
    const db=seed();
    const sample=seventhGradeRows(rows(db,2027),2027,'').map(row=>({...row,student:{...row.student,
      previousSchool:'Escuela Experimental de Enseñanza Primaria y Desarrollo Integral de la Comunidad de Cañas, Guanacaste',
    }}));
    const doc=await buildReportPdf(sample,originColumns,originTitle,2027,db,false,{cedula:true},options.artwork);
    if(process.env.QA_LIST_PDF)writeFileSync(process.env.QA_LIST_PDF,Buffer.from(doc.output('arraybuffer')));
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expectTwelvePointText(doc);
    expect(doc.output().match(/\/Subtype \/Image\b/g)).toHaveLength(2);
  });

  it('repite ambas imágenes y las columnas en todas las páginas del informe de traslados',async()=>{
    const filters={year:2027,start:'2027-02-01',end:'2027-03-31',grade:'8',section:'1'};
    const events=Array.from({length:100},(_,i)=>({
      id:String(i),enrollmentId:String(i),year:2027,date:'2027-03-12',grade:8,section:'1',
      name:'María José Núñez Cañas',identification:`QATRANS${i}`,
    }));
    const custom={header:crest,footer:options.artwork.footer};
    const doc=await transferPdf(events,filters,options.institution,true,custom);
    expectTwelvePointText(doc);
    expect(doc.internal.pageSize.getWidth()).toBe(612);
    expect(doc.internal.pageSize.getHeight()).toBe(792);
    const pages=doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
    expect(doc.output().match(/\/Subtype \/Image\b/g)).toHaveLength(2);
    expect(doc.output().match(/\/I[01] Do/g)).toHaveLength(pages*2);
    const hidden=await transferPdf(events.slice(0,1),filters,options.institution,true,{header:null,footer:null});
    expect(hidden.output()).not.toMatch(/\/Subtype \/Image\b/);
    if(process.env.QA_TRANSFER_PDF)writeFileSync(process.env.QA_TRANSFER_PDF,Buffer.from(doc.output('arraybuffer')));
  });
});

describe('Género por sección',()=>{
  const db=seed();
  const all=rows(db,2027);
  const filters={grade:'',section:'',specialty:'',status:'Activo'};
  it('coincide con las matrículas activas, incluso con subgrupos y filas duplicadas',()=>{
    const stats=scopedGenderStatistics([...all,...all,...rows(db,2026)],db,2027,filters);
    const active=all.filter(r=>r.enrollment.status==='Activo');
    expect(stats.sections).toHaveLength(24);
    expect(stats.totals.total).toBe(active.length);
    for(const section of stats.sections){
      expect(section.total).toBe(active.filter(r=>sectionLabel(r.enrollment)===section.name).length);
    }
  });
  it('prioriza matrículas activas aunque el filtro pida inactivas',()=>{
    const stats=scopedGenderStatistics(all,db,2027,{...filters,grade:'7',section:'7-1',status:'Inactivo'});
    const expected=all.filter(r=>r.enrollment.status==='Activo'&&sectionLabel(r.enrollment)==='7-1').length;
    expect(stats.sections.map(({name,total})=>[name,total])).toEqual([['7-1',expected]]);
    const empty=scopedGenderStatistics([],db,2027,{...filters,grade:'8'});
    expect(empty.sections).toHaveLength(4);
    expect(empty.totals.total).toBe(0);
  });
  it('separa Otro de No especificado y reconoce solo categorías admitidas',()=>{
    const template=all.find(r=>r.enrollment.status==='Activo')!;
    const records=['Otro','','No indicado',' desconocido ','  femenino '].map((gender,i):Row=>({
      enrollment:{...template.enrollment,studentId:`fake-${i}`},
      student:{...template.student,id:`fake-${i}`,gender},
    }));
    expect(scopedGenderStatistics(records,db,2027,filters).totals).toEqual({male:0,female:1,other:1,unspecified:3,total:5});
  });
});
