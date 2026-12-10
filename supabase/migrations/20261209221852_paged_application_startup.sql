begin;
-- Keep the institutional metadata and permission checks of the original load,
-- without aggregating every student/photo or traversing the same rows twice.
do $migration$
declare
 definition text:=pg_get_functiondef('public.load_application()'::regprocedure);
 first_at integer;last_at integer;
begin
 first_at:=strpos(definition,'''recordVersions'',');last_at:=strpos(definition,'''settings'',c.settings');
 if first_at=0 or last_at<=first_at then raise exception 'No se encontraron las versiones esperadas';end if;
 definition:=substring(definition from 1 for first_at-1)||$new$'recordVersions',jsonb_build_object('students','{}'::jsonb,'enrollments','{}'::jsonb),
 $new$||substring(definition from last_at);
 first_at:=strpos(definition,'''students'',(select');last_at:=strpos(definition,'''transferEvents'',');
 if first_at=0 or last_at<=first_at then raise exception 'No se encontró la lectura institucional esperada';end if;
 definition:=substring(definition from 1 for first_at-1)||$new$'students','[]'::jsonb,'enrollments','[]'::jsonb,
 $new$||substring(definition from last_at);
 definition:=replace(definition,'FUNCTION public.load_application()','FUNCTION public.load_application_metadata()');
 execute definition;
end;
$migration$;

create function public.load_application_page(collection text,after_id uuid default null,page_size integer default 100)
returns jsonb language plpgsql stable security invoker set search_path='' set jit=off as $$
declare items jsonb;
begin
 if not private.can('students.read') or not private.can('medical.read') or not private.can('configuration.read') then raise exception 'Acceso denegado';end if;
 if page_size is null or page_size<1 or page_size>100 then raise exception 'El bloque debe contener entre 1 y 100 registros';end if;
 if collection='students' then
  select coalesce(jsonb_agg(jsonb_build_object('record',s.details||jsonb_build_object(
    'id',s.id,'identification',s.identification,'idType',s.id_type,'name',s.name,'surname1',s.surname1,'surname2',s.surname2,
    'birthdate',coalesce(s.birthdate::text,''),'gender',s.gender,'previousSchool',coalesce(s.previous_school,''),'createdAt',s.created_at),
    'version',s.version) order by s.id),'[]') into items
  from (select * from public.students where after_id is null or id>after_id order by id limit page_size) s;
 elsif collection='enrollments' then
  select coalesce(jsonb_agg(jsonb_build_object('record',e.details||jsonb_build_object(
    'id',e.id,'studentId',e.student_id,'year',e.year,'status',e.status,'effectiveDate',e.effective_date,
    'updatedAt',e.updated_at,'confirmedAt',e.confirmed_at),'version',e.version) order by e.id),'[]') into items
  from (select * from public.enrollments where after_id is null or id>after_id order by id limit page_size) e;
 else raise exception 'La colección solicitada no es válida';
 end if;
 return jsonb_build_object('items',items,'nextCursor',case when jsonb_array_length(items)=page_size then items->(page_size-1)->'record'->>'id' else null end);
end$$;
revoke all on function public.load_application_metadata() from public,anon,authenticated;
revoke all on function public.load_application_page(text,uuid,integer) from public,anon,authenticated;
grant execute on function public.load_application_metadata() to authenticated,service_role;
grant execute on function public.load_application_page(text,uuid,integer) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
