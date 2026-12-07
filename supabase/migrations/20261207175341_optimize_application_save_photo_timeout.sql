begin;

-- The previous correlated checks expanded the entire JSON array per stored row.
-- Compare identifier sets instead, reading each submitted array once. Keep the
-- existing no-deletion, authorization, revision and photo-size checks intact.
do $migration$
declare
  definition text := pg_get_functiondef('public.save_application(jsonb,integer)'::regprocedure);
  old_check text := $old$if exists(select 1 from public.students s where not exists(select 1 from jsonb_array_elements(next_state->'students') v where v->>'id'=s.id::text))
    or exists(select 1 from public.enrollments e where not exists(select 1 from jsonb_array_elements(next_state->'enrollments') v where v->>'id'=e.id::text))
    or exists(select 1 from public.academic_groups g where not exists(select 1 from jsonb_array_elements(next_state->'groups') v where v->>'id'=g.id::text))$old$;
  new_check text := $new$if exists(select s.id from public.students s
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'students') v)
    or exists(select e.id from public.enrollments e
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'enrollments') v)
    or exists(select g.id from public.academic_groups g
      except select (v->>'id')::uuid from jsonb_array_elements(next_state->'groups') v)$new$;
begin
  if strpos(definition,old_check)>0 then
    execute replace(definition,old_check,new_check);
  elsif strpos(definition,new_check)=0 then
    raise exception 'No se encontró la comprobación de integridad esperada. Revise el guardado antes de continuar.';
  end if;
end;
$migration$;

commit;
