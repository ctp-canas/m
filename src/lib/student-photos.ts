import type {State} from '../domain';
import type {StudentChange} from '../application-changes';
import {institutionalClient} from './supabase';

type Client=ReturnType<typeof institutionalClient>;
const bucket='student-photos';
const maxBytes=8*1024*1024;
const uploads=new Map<string,{source:string;path:string}>();
const pathPattern=/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp)$/i;
const imagePattern=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/;

function photoBlob(source:string){
  const match=source.match(imagePattern);
  if(!match)throw Error('La fotografía debe ser JPG, PNG o WebP, con un máximo de 8 MB.');
  let binary:string;
  try{binary=atob(match[2])}catch{throw Error('No se pudo leer la fotografía seleccionada.')}
  if(binary.length>maxBytes)throw Error('La fotografía supera 8 MB.');
  const bytes=Uint8Array.from(binary,character=>character.charCodeAt(0));
  return new Blob([bytes],{type:match[1]});
}

export async function uploadStudentPhotos(students:StudentChange[],client:Client){
  const result:StudentChange[]=[];
  for(const student of students){
    if(typeof student.photo==='string'&&student.photo.startsWith('data:')){
      let cached=uploads.get(student.id);
      if(cached?.source!==student.photo){
        const file=photoBlob(student.photo);
        const extension=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp';
        const path=`${student.id}/${crypto.randomUUID()}.${extension}`;
        const {error}=await client.storage.from(bucket).upload(path,file,{contentType:file.type,upsert:false,cacheControl:'3600'}).catch(()=>({error:true}));
        if(error)throw Error('No se pudo cargar la fotografía. Sus cambios siguen en el formulario. Verifique la conexión y los permisos de su cuenta.');
        cached={source:student.photo,path};uploads.set(student.id,cached);
        if(uploads.size>5)uploads.delete(uploads.keys().next().value!);
      }
      result.push({...student,photo:null,photoPath:cached.path});
    }else if(student.photoPath){
      // Signed preview URLs are temporary and must never be written to a record.
      const {photo,...details}=student;
      result.push(photo===undefined?details:{...details,photo:null});
    }else result.push(student);
  }
  return result;
}

export function releaseStudentPhotoUploads(students:StudentChange[]){
  students.forEach(student=>uploads.delete(student.id));
}

export async function hydrateStudentPhotos(state:State,client:Client):Promise<State>{
  const paths=[...new Set(state.students.filter(student=>student.photoPath?.startsWith(student.id+'/')&&pathPattern.test(student.photoPath)).map(student=>student.photoPath!))];
  if(!paths.length)return state;
  const urls=new Map<string,string>();
  // A preview failure must not turn an already committed save into a failed save.
  try{
    for(let start=0;start<paths.length;start+=100){
      const {data}=await client.storage.from(bucket).createSignedUrls(paths.slice(start,start+100),3600);
      for(const entry of data??[])if(entry.path&&entry.signedUrl)urls.set(entry.path,entry.signedUrl);
    }
  }catch{/* Keep the stored reference and show the existing photo placeholder. */}
  return {...state,students:state.students.map(student=>student.photoPath?{...student,photo:urls.get(student.photoPath)}:student)};
}

export async function downloadStudentPhoto(path:string){
  if(!pathPattern.test(path))return undefined;
  const {data,error}=await institutionalClient().storage.from(bucket).download(path);
  if(error||!data)return undefined;
  const bytes=new Uint8Array(await data.arrayBuffer());
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  return `data:${data.type};base64,${btoa(binary)}`;
}
