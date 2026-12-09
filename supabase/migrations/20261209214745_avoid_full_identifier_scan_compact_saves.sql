begin;

-- A changes-only save never deletes omitted rows. Validate the explicit
-- deletion intent instead of scanning every student/enrollment identifier.
do $migration$
declare
 definition text:=pg_get_functiondef('public.save_application_changes(jsonb,integer)'::regprocedure);
 start_marker text:=$old$if jsonb_typeof(next_state->'studentIds')$old$;
 end_marker text:=$old$for entry in select value from jsonb_array_elements(next_state->'years') loop$old$;
 start_at integer; end_at integer; guard text;
begin
 start_at:=strpos(definition,start_marker);end_at:=strpos(definition,end_marker);
 if start_at=0 or end_at<=start_at then raise exception 'No se encontró la protección de expedientes esperada';end if;
 guard:=substring(definition from start_at for end_at-start_at);
 definition:=substring(definition from 1 for start_at-1)||$new$if next_state->'compactSave'='true'::jsonb then
   if next_state->'removedRecords' is distinct from '{"students":[],"enrollments":[],"groups":[],"years":[]}'::jsonb then
     raise exception 'No se permite eliminar expedientes ni grupos desde un guardado';
   end if;
 else
 $new$||guard||$new$end if;
 $new$||substring(definition from end_at);
 execute definition;
end;
$migration$;

do $migration$
declare
 definition text:=pg_get_functiondef('public.save_application_concurrent(jsonb,integer)'::regprocedure);
 marker text:=$old$payload:=payload||jsonb_build_object(
   'studentIds',(select coalesce(jsonb_agg(id),'[]') from public.students),
   'enrollmentIds',(select coalesce(jsonb_agg(id),'[]') from public.enrollments),
   'groupIds',(select coalesce(jsonb_agg(id),'[]') from public.academic_groups));$old$;
begin
 if strpos(definition,marker)=0 then raise exception 'No se encontró la lista de identificadores esperada';end if;
 execute replace(definition,marker,'if next_state->''compactSave'' is distinct from ''true''::jsonb then '||marker||' end if;');
end;
$migration$;

-- These are small interactive OLTP queries. Avoid JIT compilation startup
-- inside frequent RPCs; this also benefits clients using the legacy response.
alter function public.load_application() set jit=off;
alter function public.load_application_updates(jsonb) set jit=off;
alter function public.application_save_receipt(jsonb) set jit=off;
alter function public.save_application(jsonb,integer) set jit=off;
alter function public.save_application_changes(jsonb,integer) set jit=off;
alter function public.save_application_concurrent(jsonb,integer) set jit=off;
notify pgrst,'reload schema';
commit;
