import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {authStorageKey,createSessionStorage} from './session-logout';
import {authTimeoutFetch,publicLoginInvoke,requestInstitutionalLogin} from './login-request';

export const configured=Boolean(import.meta.env.VITE_SUPABASE_URL&&import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
export const institutionalStorageKey=configured?authStorageKey(import.meta.env.VITE_SUPABASE_URL):'matricula-no-configurada';
export const institutionalSessionStorage=createSessionStorage(institutionalStorageKey,()=>window.localStorage);
let client:SupabaseClient|undefined;
export function institutionalClient(){
  if(!configured)throw Error('La conexión con Supabase todavía no está configurada.');
  return client??=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:institutionalStorageKey,storage:institutionalSessionStorage},
    global:{fetch:authTimeoutFetch(import.meta.env.VITE_SUPABASE_URL)},
  });
}
export async function signInByIdentification(identification:string,password:string){
  const client=institutionalClient();
  await requestInstitutionalLogin({
    invoke:publicLoginInvoke(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY),
    install:session=>client.auth.setSession(session),
  },identification,password);
  return client;
}
export async function listInstitutionalStudents(client:ReturnType<typeof institutionalClient>,year:number){
  const {data,error}=await client.from('enrollments').select('*,students(*),academic_groups(*)').eq('year',year);
  if(error)throw error;
  return data;
}
export async function confirmInstitutionalEnrollments(client:ReturnType<typeof institutionalClient>,ids:string[]){
  const {data,error}=await client.rpc('confirm_enrollments',{enrollment_ids:ids});
  if(error)throw error;
  return data;
}
export async function registerInstitutionalStudent(client:ReturnType<typeof institutionalClient>,student:import('../domain').Student,enrollment:import('../domain').Enrollment){
  const {data,error}=await client.rpc('register_manual_enrollment',{student,enrollment});
  if(error)throw error;
  return data as string;
}
