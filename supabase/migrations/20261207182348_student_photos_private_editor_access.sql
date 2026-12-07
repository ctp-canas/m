begin;
-- Photos previously lived inside students.details with these same permissions.
-- Match that existing access in the private bucket; no public access or deletion.
create policy student_photo_record_read on storage.objects for select to authenticated
using(bucket_id='student-photos' and (select private.can('students.read') and private.can('medical.read')));
create policy student_photo_record_insert on storage.objects for insert to authenticated
with check(bucket_id='student-photos' and (select private.can('students.write') and private.can('medical.write')));
commit;
