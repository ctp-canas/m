begin;

-- Keep the existing save implementation, grants and authorization checks.
-- FileReader stores photos as data URLs: measure the decoded file, not base64 text.
do $migration$
declare
  definition text := pg_get_functiondef('public.save_application(jsonb,integer)'::regprocedure);
  old_guard text := $old$if octet_length(coalesce(entry->>'photo',''))>2800000 then raise exception 'La fotografía supera 2 MB'; end if;$old$;
  new_guard text := $new$if (case
     when coalesce(entry->>'photo','') ~ '^data:[^,]+;base64,' then
       octet_length(decode(split_part(entry->>'photo',',',2),'base64'))>4194304
     else octet_length(coalesce(entry->>'photo',''))>4194304
   end) then raise exception 'La fotografía supera 4 MB'; end if;$new$;
begin
  if strpos(definition,old_guard)>0 then
    execute replace(definition,old_guard,new_guard);
  elsif strpos(definition,new_guard)=0 then
    raise exception 'No se encontró el límite esperado de fotografías. Revise la función de guardado antes de continuar.';
  end if;
end;
$migration$;

-- Do not change bucket privacy, allowed formats, policies, or existing objects.
update storage.buckets set file_size_limit=4194304 where id='student-photos';

commit;
