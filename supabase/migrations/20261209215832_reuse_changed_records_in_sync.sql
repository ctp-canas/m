begin;
-- Reuse the changed rows for both DTOs and version metadata. Student and
-- enrollment deletion is forbidden, so unchanged client versions remain valid.
do $migration$
declare
 definition text:=pg_get_functiondef('public.load_application_updates(jsonb)'::regprocedure);
 marker text:='select jsonb_build_object(';
 student_filter text:=$old$from public.students s
     where s.version is distinct from (known_versions->'students'->>s.id::text)::integer$old$;
 enrollment_filter text:=$old$from public.enrollments e
     where e.version is distinct from (known_versions->'enrollments'->>e.id::text)::integer$old$;
 student_versions text:=$old$(select coalesce(jsonb_object_agg(s.id::text,s.version),'{}') from public.students s)$old$;
 enrollment_versions text:=$old$(select coalesce(jsonb_object_agg(e.id::text,e.version),'{}') from public.enrollments e)$old$;
begin
 if strpos(definition,marker)=0 or strpos(definition,student_filter)=0 or strpos(definition,enrollment_filter)=0
 or strpos(definition,student_versions)=0 or strpos(definition,enrollment_versions)=0 then
   raise exception 'No se encontró la sincronización esperada';
 end if;
 definition:=replace(definition,student_filter,'from student_changes s');
 definition:=replace(definition,enrollment_filter,'from enrollment_changes e');
 definition:=replace(definition,student_versions,$new$(coalesce(known_versions->'students','{}') || (select coalesce(jsonb_object_agg(s.id::text,s.version),'{}') from student_changes s))$new$);
 definition:=replace(definition,enrollment_versions,$new$(coalesce(known_versions->'enrollments','{}') || (select coalesce(jsonb_object_agg(e.id::text,e.version),'{}') from enrollment_changes e))$new$);
 definition:=replace(definition,'declare result jsonb;','declare result jsonb; known_students jsonb:=known_versions->''students''; known_enrollments jsonb:=known_versions->''enrollments'';');
 definition:=replace(definition,marker,$new$with student_changes as materialized (
   select s.* from public.students s where s.version is distinct from (known_students->>s.id::text)::integer
 ),enrollment_changes as materialized (
   select e.* from public.enrollments e where e.version is distinct from (known_enrollments->>e.id::text)::integer
 ) select jsonb_build_object($new$);
 execute definition;
end;
$migration$;
notify pgrst,'reload schema';
commit;
