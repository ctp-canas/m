import {expect,it,vi} from 'vitest';
import {deleteManagedAccount} from '../supabase/functions/_shared/delete-account';
const actor='00000000-0000-4000-8000-000000000001',target='00000000-0000-4000-8000-000000000002';
const client=()=>({rpc:vi.fn().mockResolvedValue({error:null}),auth:{admin:{deleteUser:vi.fn().mockResolvedValue({error:null})}}});
it('autoriza la eliminación en el servidor antes de borrar físicamente las credenciales',async()=>{
  const admin=client();
  expect(await deleteManagedAccount(admin,actor,{id:target,confirmation:' DEMO00002 '})).toEqual({status:200,ok:true});
  expect(admin.rpc).toHaveBeenCalledWith('prepare_account_deletion',{actor_id:actor,target_id:target,confirmation:'DEMO00002'});
  expect(admin.auth.admin.deleteUser).toHaveBeenCalledExactlyOnceWith(target,false);
  expect(admin.rpc.mock.invocationCallOrder[0]).toBeLessThan(admin.auth.admin.deleteUser.mock.invocationCallOrder[0]);
});
it('rechaza el borrado propio, identificadores inválidos y confirmaciones vacías',async()=>{
  for(const body of [{id:actor,confirmation:'ADMIN'},{id:'invalido',confirmation:'DEMO'},{id:target,confirmation:''}]){
    const admin=client();expect((await deleteManagedAccount(admin,actor,body)).status).toBe(400);
    expect(admin.rpc).not.toHaveBeenCalled();expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  }
});
it('no ejecuta Auth si el permiso o la confirmación se rechazan en PostgreSQL',async()=>{
  const admin=client();admin.rpc.mockResolvedValue({error:{message:'Solo el administrador puede eliminar usuarios'}});
  expect((await deleteManagedAccount(admin,actor,{id:target,confirmation:'DEMO'})).error).toContain('Solo el administrador');
  expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
});
it('informa una eliminación incompleta y deja la cuenta sin acceso si Auth falla',async()=>{
  const admin=client();admin.auth.admin.deleteUser.mockResolvedValue({error:{message:'Servicio temporalmente no disponible'}});
  const result=await deleteManagedAccount(admin,actor,{id:target,confirmation:'DEMO'});
  expect(result.status).toBe(500);expect(result.error).toContain('quedó deshabilitada');expect(admin.rpc).toHaveBeenCalledTimes(1);
});
