begin;

-- Reuse every authorization, revision, capacity and enrollment check from the
-- existing save operation; process only changed records in the new endpoint.
do $migration$
declare
  definition text := pg_get_functiondef('public.save_application(jsonb,integer)'::regprocedure);
  old_check text := $old$if exists(select s.id from public.students s
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'students') v)
    or exists(select e.id from public.enrollments e
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'enrollments') v)
    or exists(select g.id from public.academic_groups g
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'groups') v)$old$;
  new_check text := $new$if jsonb_typeof(next_state->'studentIds') is distinct from 'array'
    or jsonb_typeof(next_state->'enrollmentIds') is distinct from 'array'
    or jsonb_typeof(next_state->'groupIds') is distinct from 'array' then
      raise exception 'Falta la lista de identificadores para proteger los expedientes';
  end if;
  if exists(select s.id from public.students s
      except select v::uuid from jsonb_array_elements_text(next_state->'studentIds') v)
    or exists(select e.id from public.enrollments e
      except select v::uuid from jsonb_array_elements_text(next_state->'enrollmentIds') v)
    or exists(select g.id from public.academic_groups g
      except select v::uuid from jsonb_array_elements_text(next_state->'groupIds') v)$new$;
  old_loop text := $old$for entry in select value from jsonb_array_elements(next_state->'students') loop$old$;
  new_loop text := $new$for entry in select value from jsonb_array_elements(next_state->'students') loop
   if not (entry ? 'photo') then
     select * into old_student from public.students where id=(entry->>'id')::uuid;
     if old_student.details ? 'photo' then
       entry:=entry||jsonb_build_object('photo',old_student.details->'photo');
     end if;
   end if;$new$;
begin
  if strpos(definition,old_check)=0 or strpos(definition,old_loop)=0
    or strpos(definition,'FUNCTION public.save_application(')=0 then
    raise exception 'No se encontró el guardado esperado. Revise la función antes de continuar.';
  end if;
  definition:=replace(definition,'FUNCTION public.save_application(','FUNCTION public.save_application_changes(');
  definition:=replace(definition,old_check,new_check);
  definition:=replace(definition,old_loop,new_loop);
  execute definition;
end;
$migration$;
revoke all on function public.save_application_changes(jsonb,integer) from public,anon,authenticated;
grant execute on function public.save_application_changes(jsonb,integer) to authenticated,service_role;
notify pgrst,'reload schema';

commit;
