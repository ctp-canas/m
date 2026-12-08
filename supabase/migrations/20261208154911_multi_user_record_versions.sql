begin;

-- Reuse the existing counters; no student or enrollment data is rewritten.
do $migration$
declare
 definition text:=pg_get_functiondef('public.load_application()'::regprocedure);
 marker text:=$old$'revision',c.revision,'settings',c.settings,$old$;
 replacement text:=$new$'revision',c.revision,
  'recordVersions',jsonb_build_object(
    'students',(select coalesce(jsonb_object_agg(s.id::text,s.version),'{}') from public.students s),
    'enrollments',(select coalesce(jsonb_object_agg(e.id::text,e.version),'{}') from public.enrollments e)),
  'settings',c.settings,$new$;
begin
 if strpos(definition,'''recordVersions''')=0 then
   if strpos(definition,marker)=0 then raise exception 'No se encontró la consulta institucional esperada'; end if;
   execute replace(definition,marker,replacement);
 end if;
end;
$migration$;

create or replace function public.save_application_concurrent(next_state jsonb,expected_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 control public.application_control;
 entry jsonb;
 baseline jsonb:=next_state->'baselines';
 actual jsonb;
 target_student_id uuid;
 current_version integer;
 key text;
 payload jsonb:=next_state;
begin
 if not private.can('students.write') or not private.can('medical.write') then
   raise exception 'Sin permiso para guardar expedientes';
 end if;
 if octet_length(next_state::text)>50000000 then raise exception 'La solicitud supera el tamaño permitido'; end if;
 if jsonb_typeof(baseline) is distinct from 'object'
   or jsonb_typeof(baseline->'students') is distinct from 'object'
   or jsonb_typeof(baseline->'groups') is distinct from 'object'
   or jsonb_typeof(baseline->'years') is distinct from 'object'
   or not (baseline ?& array['settings','reportTemplates']) then
   raise exception 'Falta la información de verificación del guardado';
 end if;
 foreach key in array array['students','enrollments','groups','years'] loop
   if jsonb_typeof(next_state->key) is distinct from 'array'
     or jsonb_typeof(next_state->'removedRecords'->key) is distinct from 'array' then
     raise exception 'Falta la información para proteger los registros';
   end if;
   if jsonb_array_length(next_state->'removedRecords'->key)>0 then
     raise exception 'No se permite eliminar expedientes ni grupos desde un guardado';
   end if;
 end loop;

 -- All application saves take this short transaction lock. A stale global
 -- revision is safe when the records being edited have not changed.
 select * into control from public.application_control where id=1 for update;
 if control.id is null or expected_revision is null or expected_revision>control.revision then
   raise exception 'Revisión inválida';
 end if;
 for target_student_id in
   select (value->>'id')::uuid from jsonb_array_elements(next_state->'students')
   union select (value->>'studentId')::uuid from jsonb_array_elements(next_state->'enrollments')
 loop
   entry:=baseline->'students'->target_student_id::text;
   if jsonb_typeof(entry) is distinct from 'object' or not (entry ? 'version')
     or jsonb_typeof(entry->'enrollments') is distinct from 'object' then
     raise exception 'Falta la versión del expediente que está editando';
   end if;
   select version into current_version from public.students where id=target_student_id;
   select coalesce(jsonb_object_agg(e.id::text,e.version),'{}') into actual
     from public.enrollments e where e.student_id=target_student_id;
   if current_version is distinct from (entry->>'version')::integer or actual is distinct from entry->'enrollments' then
     raise exception using errcode='PT409',message='Otra persona modificó este expediente mientras usted lo editaba. Sus cambios siguen en el formulario. Abra el expediente actualizado en otra pestaña para revisar las diferencias antes de guardar.';
   end if;
 end loop;
 for entry in select value from jsonb_array_elements(next_state->'groups') loop
   key:=entry->>'id';
   if not (baseline->'groups' ? key) then raise exception 'Falta la versión del grupo'; end if;
   select jsonb_build_object('id',g.id,'year',g.year,'grade',g.grade,'section',g.section::text,
     'subgroup',g.subgroup,'specialty',coalesce(s.name,''),'capacity',17) into actual
     from public.academic_groups g left join public.specialties s on s.id=g.specialty_id where g.id=key::uuid;
   if coalesce(actual,'null'::jsonb) is distinct from baseline->'groups'->key then
     raise exception 'El grupo cambió en otra computadora. Sus cambios siguen en el formulario. Revise el grupo actualizado.';
   end if;
 end loop;
 for entry in select value from jsonb_array_elements(next_state->'years') loop
   key:=entry->>'year';
   if not (baseline->'years' ? key) then raise exception 'Falta la versión del curso lectivo'; end if;
   select to_jsonb(y) into actual from public.academic_years y where y.year=key::integer;
   if coalesce(actual,'null'::jsonb) is distinct from baseline->'years'->key then
     raise exception 'El curso lectivo cambió en otra computadora. Sus cambios siguen en el formulario. Revise la información actual.';
   end if;
 end loop;
 foreach key in array array['settings','reportTemplates'] loop
   actual:=case when key='settings' then control.settings else control.report_templates end;
   if next_state->key is not distinct from baseline->key then
     payload:=jsonb_set(payload,array[key],actual);
   elsif next_state->key is distinct from actual and baseline->key is distinct from actual then
     raise exception 'La configuración cambió en otra computadora. Sus cambios siguen en el formulario. Revise la configuración actual.';
   elsif not private.can('configuration.write') then
     raise exception 'Sin permiso para editar configuración';
   end if;
 end loop;

 -- The reused operation only upserts changed records. Its deletion guard must
 -- include records added by other users since this client's initial snapshot.
 payload:=payload||jsonb_build_object(
   'studentIds',(select coalesce(jsonb_agg(id),'[]') from public.students),
   'enrollmentIds',(select coalesce(jsonb_agg(id),'[]') from public.enrollments),
   'groupIds',(select coalesce(jsonb_agg(id),'[]') from public.academic_groups));
 return public.save_application_changes(payload,control.revision);
end $$;
revoke all on function public.save_application_concurrent(jsonb,integer) from public,anon,authenticated;
grant execute on function public.save_application_concurrent(jsonb,integer) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
