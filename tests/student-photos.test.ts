import {afterEach,expect,it,vi} from 'vitest';
import {blankStudent} from '../src/domain';
import {seed} from '../src/seed';
import {applicationChanges} from '../src/application-changes';
import {uploadStudentPhotos,hydrateStudentPhotos,releaseStudentPhotoUploads,downloadStudentPhoto} from '../src/lib/student-photos';
const {upload,sign,download}=vi.hoisted(()=>({upload:vi.fn(),sign:vi.fn(),download:vi.fn()}));
vi.mock('../src/lib/supabase',()=>({institutionalClient:()=>client}));
const client={storage:{from:vi.fn(()=>({upload,createSignedUrls:sign,download}))}} as unknown as Parameters<typeof uploadStudentPhotos>[1];
afterEach(()=>vi.clearAllMocks());
const photo=(bytes:number)=>'data:image/jpeg;base64,'+Buffer.alloc(bytes,37).toString('base64');

it('carga 8 MB como archivo privado y envía al guardado solo su referencia, sin alterar el formulario',async()=>{
  upload.mockResolvedValue({error:null});
  const student={...blankStudent(),photo:photo(8*1024*1024)};
  const changes=await uploadStudentPhotos([student],client);
  expect(upload).toHaveBeenCalledTimes(1);
  const [path,file,options]=upload.mock.calls[0];
  expect(file.size).toBe(8*1024*1024);
  expect(options).toMatchObject({contentType:'image/jpeg',upsert:false});
  expect(path.startsWith(student.id+'/')).toBe(true);
  expect(changes[0]).toMatchObject({photo:null,photoPath:path});
  expect(JSON.stringify(changes).length).toBeLessThan(2000);
  expect(student.photo.length).toBeGreaterThan(8*1024*1024);
  // A retry after a database error reuses the successful upload.
  expect(await uploadStudentPhotos([student],client)).toEqual(changes);
  expect(upload).toHaveBeenCalledTimes(1);
  releaseStudentPhotoUploads(changes);
});

it('rechaza exceso de tamaño y conserva los datos cuando falla la carga',async()=>{
  const student={...blankStudent(),photo:photo(8*1024*1024+1)};
  await expect(uploadStudentPhotos([student],client)).rejects.toThrow(/supera 8 MB/);
  expect(upload).not.toHaveBeenCalled();
  student.photo=photo(1024);upload.mockResolvedValue({error:{message:'Network error'}});
  await expect(uploadStudentPhotos([student],client)).rejects.toThrow(/Sus cambios siguen en el formulario/);
  expect(student.photo).toBe(photo(1024));
  upload.mockRejectedValue(Error('Failed to fetch'));
  await expect(uploadStudentPhotos([student],client)).rejects.toThrow(/No se pudo cargar la fotografía/);
});

it('carga vistas privadas y nunca guarda sus enlaces temporales',async()=>{
  const state=seed(),student=state.students[0];
  const path=student.id+'/'+crypto.randomUUID()+'.jpg';student.photoPath=path;student.photo=undefined;
  sign.mockResolvedValue({data:[{path,signedUrl:'https://prueba.supabase.co/storage/v1/object/sign/student-photos/'+path+'?token=temporal'}]});
  const hydrated=await hydrateStudentPhotos(state,client);
  expect(hydrated.students[0].photo).toContain('token=temporal');
  const edited=structuredClone(hydrated);edited.students[0].phone='88887777';
  const changes=await uploadStudentPhotos(applicationChanges(edited,hydrated).students,client);
  expect(JSON.stringify(changes)).not.toContain('token=temporal');
  expect(changes[0].photoPath).toBe(path);
  expect(upload).not.toHaveBeenCalled();
  sign.mockRejectedValue(Error('No network'));
  const unavailable=await hydrateStudentPhotos(state,client);
  expect(unavailable.students[0].photoPath).toBe(path);
  expect(unavailable.students[0].photo).toBeUndefined();
});

it('recupera el archivo original para incorporarlo al PDF, con acceso privado',async()=>{
  const path=crypto.randomUUID()+'/'+crypto.randomUUID()+'.png';
  download.mockResolvedValue({data:new Blob([Uint8Array.from([1,2,3,4])],{type:'image/png'}),error:null});
  expect(await downloadStudentPhoto(path)).toBe('data:image/png;base64,AQIDBA==');
  expect(download).toHaveBeenCalledWith(path);
});
