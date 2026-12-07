begin;

-- Extend the tested photo limit without replacing unrelated save behavior.
-- Keep measuring the decoded file rather than its base64 representation.
do $migration$
declare
  definition text := pg_get_functiondef('public.save_application(jsonb,integer)'::regprocedure);
  old_guard text := $old$if (case
     when coalesce(entry->>'photo','') ~ '^data:[^,]+;base64,' then
       octet_length(decode(split_part(entry->>'photo',',',2),'base64'))>4194304
     else octet_length(coalesce(entry->>'photo',''))>4194304
   end) then raise exception 'La fotografía supera 4 MB'; end if;$old$;
  new_guard text := replace(replace(old_guard,'4194304','8388608'),'supera 4 MB','supera 8 MB');
begin
  if strpos(definition,old_guard)>0 then
    execute replace(definition,old_guard,new_guard);
  elsif strpos(definition,new_guard)=0 then
    raise exception 'No se encontró el límite esperado de fotografías. Revise la función de guardado antes de continuar.';
  end if;
end;
$migration$;

-- Preserve privacy, MIME restrictions, policies and all existing files.
update storage.buckets set file_size_limit=8388608 where id='student-photos';

commit;
