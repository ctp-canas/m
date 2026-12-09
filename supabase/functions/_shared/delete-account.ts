type Failure={message?:string}|null;
type AdminClient={
  rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{error:Failure}>;
  auth:{admin:{deleteUser:(id:string,softDelete:boolean)=>Promise<{error:Failure}>}};
};
export async function deleteManagedAccount(admin:AdminClient,actorId:string,body:{id?:unknown;confirmation?:unknown}){
  if(typeof body.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)
    ||typeof body.confirmation!=='string'||!body.confirmation.trim()){
    return {status:400,error:'Seleccione un usuario y escriba su cédula para confirmar la eliminación.'};
  }
  if(body.id===actorId)return {status:400,error:'No puede eliminar su propia cuenta.'};
  const {error:prepareError}=await admin.rpc('prepare_account_deletion',{
    actor_id:actorId,target_id:body.id,confirmation:body.confirmation.trim(),
  });
  if(prepareError)return {status:400,error:prepareError.message||'No se pudo autorizar la eliminación.'};
  const {error}=await admin.auth.admin.deleteUser(body.id,false);
  if(error)return {status:500,error:'No se pudo completar la eliminación. La cuenta quedó deshabilitada; puede volver a intentarlo. Los archivos y expedientes se conservaron.'};
  return {status:200,ok:true};
}
