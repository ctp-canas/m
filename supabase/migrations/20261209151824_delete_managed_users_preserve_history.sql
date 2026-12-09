begin;

-- Attribution is historical: keep the original UUID after credentials are
-- removed, just as audit_log already does. Do not SET NULL on enrollments:
-- updating a closed/confirmed enrollment would rerun its business triggers.
do $migration$
declare entry record;
begin
 for entry in
   select conrelid::regclass as table_name,conname
   from pg_constraint
   where contype='f' and confrelid='auth.users'::regclass
     and conrelid in ('public.enrollments'::regclass,'public.accommodations'::regclass,
       'public.medical_records'::regclass,'public.student_documents'::regclass,
       'public.enrollment_verifications'::regclass,'public.enrollment_events'::regclass,
       'public.administrative_notes'::regclass,'public.import_batches'::regclass,
       'public.report_templates'::regclass)
 loop
   execute format('alter table %s drop constraint %I',entry.table_name,entry.conname);
 end loop;
end;
$migration$;
alter table private.accounts drop constraint accounts_user_id_fkey;
alter table private.accounts add constraint accounts_user_id_fkey foreign key(user_id) references auth.users(id) on delete cascade;

grant insert on public.audit_log to service_role;
grant usage,select on sequence public.audit_log_id_seq to service_role;

create function public.prepare_account_deletion(actor_id uuid,target_id uuid,confirmation text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare administrator private.accounts; account_to_delete private.accounts;
begin
 -- Service-only RPC: the Edge Function obtains actor_id from auth.getUser,
 -- never from a caller-supplied body. Serialize management operations here.
 lock table private.accounts in share row exclusive mode;
 select * into administrator from private.accounts where user_id=actor_id;
 if administrator.user_id is null or not administrator.active or administrator.must_change_password
   or not ('*'=any(administrator.permissions)) then
   raise exception 'Solo el administrador puede eliminar usuarios';
 end if;
 if actor_id=target_id then raise exception 'No puede eliminar su propia cuenta'; end if;
 select * into account_to_delete from private.accounts where user_id=target_id;
 if account_to_delete.user_id is null then raise exception 'Usuario no disponible'; end if;
 if confirmation is distinct from account_to_delete.identification then
   raise exception 'La cédula de confirmación no coincide';
 end if;
 if account_to_delete.active and '*'=any(account_to_delete.permissions)
   and not exists(select 1 from private.accounts where user_id<>target_id and active and not must_change_password and '*'=any(permissions)) then
   raise exception 'Debe permanecer al menos un administrador activo';
 end if;
 -- Withdraw data access before removing Auth credentials and sessions.
 update private.accounts set active=false where user_id=target_id;
 -- Supabase Auth refuses to delete the owner of stored objects. Reassign
 -- ownership metadata; keep every file, path, bucket and student reference.
 update storage.objects set owner=actor_id,owner_id=actor_id::text
   where owner=target_id or owner_id=target_id::text;
 delete from private.bootstrap_admin where lower(email)=lower(account_to_delete.auth_email);
 insert into public.audit_log(actor,action,table_name,record_id)
   values(actor_id,'Eliminación de usuario solicitada','accounts',target_id::text);
 return jsonb_build_object('id',target_id);
end $$;
revoke all on function public.prepare_account_deletion(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.prepare_account_deletion(uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
