begin;

-- Return only authoritative values for the records just written. In particular,
-- never aggregate all students/photos while application_control is locked.
create function public.application_save_receipt(changes jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not private.can('students.read') or not private.can('medical.read') or not private.can('configuration.read') then raise exception 'Acceso denegado';end if;
 select jsonb_build_object('saved',true,'revision',c.revision,'settings',c.settings,'reportTemplates',c.report_templates,
   'years',(select coalesce(jsonb_agg(to_jsonb(y) order by year),'[]') from public.academic_years y),
   'groups',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'year',g.year,'grade',g.grade,
     'section',g.section::text,'subgroup',g.subgroup,'specialty',coalesce(sp.name,''),'capacity',17) order by g.grade,g.section,g.subgroup),'[]')
     from public.academic_groups g left join public.specialties sp on sp.id=g.specialty_id),
   'students',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'identification',s.identification,'idType',s.id_type,
     'name',s.name,'surname1',s.surname1,'surname2',s.surname2,'birthdate',coalesce(s.birthdate::text,''),
     'gender',s.gender,'previousSchool',coalesce(s.previous_school,''),'createdAt',s.created_at,'version',s.version)),'[]')
     from public.students s where s.id in (select (value->>'id')::uuid from jsonb_array_elements(changes->'students'))),
   'enrollments',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'studentId',e.student_id,'year',e.year,
     'status',e.status,'effectiveDate',e.effective_date,'updatedAt',e.updated_at,'confirmedAt',e.confirmed_at,'version',e.version)),'[]')
     from public.enrollments e where e.id in (select (value->>'id')::uuid from jsonb_array_elements(changes->'enrollments')))
 ) into result from public.application_control c where c.id=1;
 return result;
end $$;
revoke all on function public.application_save_receipt(jsonb) from public,anon,authenticated;
grant execute on function public.application_save_receipt(jsonb) to authenticated,service_role;

do $migration$
declare
 definition text:=pg_get_functiondef('public.save_application_changes(jsonb,integer)'::regprocedure);
 marker text:='return public.load_application();';
begin
 if strpos(definition,marker)=0 then raise exception 'No se encontró la respuesta de guardado esperada';end if;
 definition:=replace(definition,marker,$new$if next_state->'compactSave'='true'::jsonb then
   return public.application_save_receipt(next_state);
 end if;
 return public.load_application();$new$);
 execute definition;
end;
$migration$;

-- Preserve the legacy response for older clients, and keep contention retries
-- short for the new compact path instead of consuming the full query timeout.
do $migration$
declare
 definition text:=pg_get_functiondef('public.save_application_concurrent(jsonb,integer)'::regprocedure);
 marker text:='select * into control from public.application_control where id=1 for update;';
begin
 if strpos(definition,marker)=0 then raise exception 'No se encontró el control de guardado esperado';end if;
 execute replace(definition,marker,$new$if next_state->'compactSave'='true'::jsonb then
   perform set_config('lock_timeout','1500ms',true);
 end if;
 select * into control from public.application_control where id=1 for update;$new$);
end;
$migration$;

-- Background synchronization fetches changed records, not every unchanged
-- student/photo after every save. Full-load permissions and RLS remain intact.
do $migration$
declare
 definition text:=pg_get_functiondef('public.load_application()'::regprocedure);
 student_marker text:=$old$from public.students s),
  'enrollments'$old$;
 enrollment_marker text:=$old$from public.enrollments e),
  'transferEvents'$old$;
begin
 if strpos(definition,student_marker)=0 or strpos(definition,enrollment_marker)=0 then
   raise exception 'No se encontró la consulta institucional esperada';
 end if;
 definition:=replace(definition,'FUNCTION public.load_application()','FUNCTION public.load_application_updates(known_versions jsonb)');
 definition:=replace(definition,student_marker,$new$from public.students s
     where s.version is distinct from (known_versions->'students'->>s.id::text)::integer),
  'enrollments'$new$);
 definition:=replace(definition,enrollment_marker,$new$from public.enrollments e
     where e.version is distinct from (known_versions->'enrollments'->>e.id::text)::integer),
  'transferEvents'$new$);
 execute definition;
end;
$migration$;
revoke all on function public.load_application_updates(jsonb) from public,anon,authenticated;
grant execute on function public.load_application_updates(jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
