import {exitPermitLabel,normalizeDepartureRoles} from './departure-permissions';
import {institutionalPdf,pdfText,type Artwork} from './institutional-pdf';
import {PDF_FONT_SIZE,PDF_LINE_HEIGHT} from './pdf-fonts';
import {age, fullName, sectionLabel, today, type Row} from './domain';
import {downloadStudentPhoto} from './lib/student-photos';

type CertificateRow = Row & {student:Row['student'] & {nationality?:string; phone?:string; email?:string}};
type Field = {label:string; value:string; full?:boolean};
type SheetOptions = {institution:string; artwork?:Artwork; issuedOn?:string; official?:{name?:string; position?:string}};
export const studentPhoto=(photo?:string)=>photo&&/^data:image\/(?:jpeg|png|webp);base64,/i.test(photo)?photo:undefined;
export const studentSheetTitle='Hoja de datos del estudiante';

function dateLabel(value?:string) {
  if(!value)return '';
  const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value}T12:00:00Z`:value);
  if(!Number.isFinite(date.getTime()))return '';
  return new Intl.DateTimeFormat('es-CR',{timeZone:'America/Costa_Rica',day:'2-digit',month:'2-digit',year:'numeric'}).format(date);
}
function field(label:string,value?:string,full=false):Field {
  return {label,value:value?.trim()??'',full};
}
function fieldRows(fields:Field[],columns:number) {
  const rows:Field[][]=[];
  let pending:Field[]=[];
  for(const entry of fields.filter(f=>f.value)){
    if(entry.full){
      if(pending.length)rows.push(pending);
      pending=[];
      rows.push([entry]);
    } else {
      pending.push(entry);
      if(pending.length===columns){rows.push(pending);pending=[]}
    }
  }
  if(pending.length)rows.push(pending);
  return rows;
}

export async function buildStudentSheet(row:CertificateRow,{institution,artwork,issuedOn=today(),official}:SheetOptions) {
  const {enrollment:e}=row;
  let s=row.student;
  if(s.photoPath){
    try{s={...s,photo:await downloadStudentPhoto(s.photoPath)}}catch{s={...s,photo:undefined}}
  }
  const {doc,w,margin,width,top,bottom:limit,finish}=await institutionalPdf({
    title:studentSheetTitle,year:e.year,institution,detail:`Expediente estudiantil · ${fullName(s)} · ${s.identification}`,
  },artwork);
  const lineHeight=PDF_LINE_HEIGHT;
  let y=top;
  const textStyle=(bold=false,gray=25)=>pdfText(doc,bold,gray);
  const rule=(x:number,top:number,length:number)=>{
    doc.setDrawColor(164);
    doc.setLineWidth(0.5);
    doc.line(x,top,x+length,top);
  };
  const newPage=()=>{doc.addPage();y=top};
  const sectionHeading=(title:string,boxWidth:number)=>{
    doc.setFillColor(244,244,244);
    doc.setDrawColor(164);
    doc.setLineWidth(0.5);
    doc.rect(margin,y,boxWidth,21,'FD');
    textStyle(true);
    doc.text(title,margin+8,y+15);
    y+=21;
  };
  const writeSection=(title:string,fields:Field[],boxWidth=width,columns=2)=>{
    const bands=fieldRows(fields,columns);
    if(!bands.length)return;
    if(y+21+3*lineHeight+18>limit)newPage();
    sectionHeading(title,boxWidth);
    for(const band of bands){
      const cellWidth=boxWidth/band.length;
      textStyle();
      const content=band.map(entry=>({...entry,lines:doc.splitTextToSize(entry.value,cellWidth-16) as string[]}));
      const count=Math.max(...content.map(entry=>entry.lines.length));
      let start=0;
      while(start<count){
        textStyle(true,66);
        const labels=content.map(entry=>doc.splitTextToSize(start?`${entry.label} (continuación)`:entry.label,cellWidth-16) as string[]);
        const labelHeight=Math.max(...labels.map(lines=>lines.length))*lineHeight;
        const take=Math.floor((limit-y-18-labelHeight)/lineHeight);
        if(take<1){
          newPage();sectionHeading(`${title} (continuación)`,boxWidth);
          continue;
        }
        const lines=Math.min(take,count-start);
        const height=18+labelHeight+lines*lineHeight;
        content.forEach((entry,i)=>{
          const x=margin+i*cellWidth;
          doc.setDrawColor(176);
          doc.setLineWidth(0.45);
          doc.rect(x,y,cellWidth,height);
          if(entry.lines.length<=start)return;
          textStyle(true,66);
          doc.text(labels[i],x+8,y+7+PDF_FONT_SIZE,{lineHeightFactor:lineHeight/PDF_FONT_SIZE});
          textStyle();
          doc.text(entry.lines.slice(start,start+lines),x+8,y+10+labelHeight+PDF_FONT_SIZE,{lineHeightFactor:lineHeight/PDF_FONT_SIZE});
        });
        y+=height;
        start+=lines;
      }
    }
    y+=9;
  };
  const photoWidth=95,photoHeight=117;
  const drawPhoto=(top:number)=>{
    const x=w-margin-photoWidth;
    doc.setDrawColor(153);
    doc.setLineWidth(0.6);
    doc.rect(x,top,photoWidth,photoHeight);
    const source=studentPhoto(s.photo);
    if(source){
      try{
        const photo=doc.getImageProperties(source);
        const scale=Math.min((photoWidth-8)/photo.width,(photoHeight-8)/photo.height);
        const imageWidth=photo.width*scale,imageHeight=photo.height*scale;
        doc.addImage(source,photo.fileType,x+(photoWidth-imageWidth)/2,top+(photoHeight-imageHeight)/2,imageWidth,imageHeight);
        return;
      }catch{/* An unreadable legacy photo should not prevent printing. */}
    }
    textStyle(false,90);
    doc.text(['Fotografía','no disponible'],x+photoWidth/2,top+photoHeight/2-1,{align:'center'});
  };

  const photoTop=y;
  drawPhoto(photoTop);
  const {identification,sections}=studentSheetFields(row,issuedOn);
  writeSection('Identificación del estudiante',identification,width-photoWidth-12);
  y=Math.max(y,photoTop+photoHeight+10);
  sections.forEach(([title,fields,columns])=>writeSection(title,fields,width,columns));

  const officialLabel=[official?.name,official?.position].filter(Boolean).join(' · ');
  textStyle();
  const officialLines=officialLabel?doc.splitTextToSize(officialLabel,width-180) as string[]:[];
  const validationHeight=105+officialLines.length*lineHeight;
  if(y+validationHeight>limit)newPage();
  y=Math.max(y,limit-validationHeight);
  sectionHeading('Validación institucional',width);
  doc.setDrawColor(164);
  doc.rect(margin,y,width,validationHeight-21);
  textStyle();
  doc.text(`Fecha de impresión: ${dateLabel(issuedOn)}`,margin+9,y+18);
  if(officialLines.length)doc.text(officialLines,margin+9,y+37,{lineHeightFactor:lineHeight/PDF_FONT_SIZE});
  const signatureY=y+validationHeight-50;
  rule(margin+9,signatureY,width-174);
  doc.text('Firma de la persona funcionaria autorizada',margin+9,signatureY+18);
  doc.setDrawColor(164);
  doc.rect(w-margin-144,y+6,133,validationHeight-34);
  doc.text('Sello institucional',w-margin-77.5,y+validationHeight-37,{align:'center'});

  return finish();
}

export function studentSheetFields({student:s,enrollment:e}:CertificateRow,issuedOn=today()){
  const birthDate=dateLabel(s.birthdate),studentAge=birthDate?age(s.birthdate,issuedOn):null;
  const identification=[
    field('Nombre completo',fullName(s),true),field('Identificación',s.identification),field('Tipo de identificación',s.idType),
    field('Fecha de nacimiento',birthDate),field('Edad',studentAge!==null&&Number.isFinite(studentAge)&&studentAge>=0?`${studentAge} años`:''),
    field('Género',s.gender==='No indicado'?'':s.gender),field('Nacionalidad',s.nationality),field('Permiso de salida',exitPermitLabel(s)),
  ];
  const sections:[string,Field[],number?][]=[['Información de matrícula',[
    field('Nivel académico',`${e.grade}°`),field('Sección',e.section?sectionLabel(e):''),
    field('Subgrupo',e.section?e.subgroup:''),field('Especialidad técnica',e.specialty),
    field('Fecha de matrícula',dateLabel(e.confirmedAt)),field('Condición académica',e.condition),
    field('Fecha efectiva del movimiento',dateLabel(e.effectiveDate)),
    field('Educación Religiosa',typeof e.religion==='boolean'?(e.religion?'Sí':'No'):''),
    field('Autorización de fotografías',e.photoConsent),field('Número de póliza',e.policy),
    field('Vencimiento de la póliza',dateLabel(e.policyExpiry)),field('Centro educativo de procedencia',s.previousSchool,true),
  ],3],['Domicilio y contacto del estudiante',[
    field('Provincia, cantón y distrito',[s.province,s.canton,s.district].filter(Boolean).join(', '),true),
    field('Dirección de residencia',s.address,true),field('Teléfono',s.phone),field('Correo electrónico',s.email),
  ]]];
  const addContact=(contact:Row['student']['guardians'][number],title:string)=>{
    sections.push([title,[
      field('Nombre completo',contact.name,true),field('Identificación',contact.identification),field('Parentesco',contact.relationship),
      field('Teléfono',contact.phone),field('Correo electrónico',contact.email),
      field('Autorizado para salida','Sí'),field('Encargado principal',contact.primary?'Sí':'No'),
    ]]);
  };
  const normalized=normalizeDepartureRoles(s);
  const guardians=[...normalized.guardians].sort((a,b)=>Number(b.primary)-Number(a.primary));
  guardians.forEach((contact,i)=>addContact(contact,contact.primary?'Persona encargada principal':`Persona encargada ${i+1}`));
  normalized.departureContacts.forEach((contact,i)=>addContact(contact,`Persona autorizada para salida ${i+1}`));

  return {identification,sections};
}
