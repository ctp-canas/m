-- Permite confirmar con póliza pendiente; conserva datos, permisos y demás verificaciones.
create or replace function private.check_enrollment() returns trigger
language plpgsql security definer set search_path='' as $$
declare st public.students; g public.academic_groups; steps jsonb;
begin
 if not exists(select 1 from public.academic_years where year=new.year and status='Abierto') then
   raise exception 'El curso lectivo no está abierto';
 end if;
 if tg_op='UPDATE' and (new.student_id,new.year,new.registration_origin) is distinct from
    (old.student_id,old.year,old.registration_origin) then
   raise exception 'No se puede cambiar la identidad, el curso ni el origen';
 end if;
 if tg_op='INSERT' and ((new.registration_origin='manual' and new.status<>'Activo')
   or (new.registration_origin='import' and new.status<>'Inactivo') or new.registration_origin='historical') then
   raise exception 'El estado inicial no corresponde al origen de matrícula';
 end if;
 select * into g from public.academic_groups where id=new.group_id and year=new.year;
 new.group_grade:=g.grade; new.group_section:=g.section;
 if new.status='Activo' then
   if g.id is null or (g.grade>=10 and g.specialty_id is null) then
     raise exception 'Seleccione un grupo con especialidad configurada';
   end if;
   if (tg_op='INSERT' or old.status<>'Activo' or old.group_id is distinct from new.group_id)
       and not private.can('enrollments.confirm') then raise exception 'Sin permiso para confirmar matrícula'; end if;
   if tg_op='UPDATE' and old.status<>'Activo' then
     select * into st from public.students where id=new.student_id;
     if st.birthdate is null or st.birthdate>current_date then raise exception 'Complete la fecha de nacimiento'; end if;
     if nullif(trim(st.details->>'address'),'') is null then raise exception 'Complete el domicilio'; end if;
     if not exists(select 1 from jsonb_array_elements(coalesce(st.details->'guardians','[]')) v
       where coalesce((v->>'primary')::boolean,false) and length(trim(v->>'name'))>0 and v->>'phone' ~ '^\+?[0-9 -]{8,15}$')
       then raise exception 'Registre el encargado principal'; end if;
     steps:=coalesce(new.details->'verified','[]');
     if not steps @> '["Identificación","Datos personales","Ubicación académica","Domicilio","Encargados legales","Autorización de salida","Adecuaciones","Educación Religiosa","Autorización de fotografía","Verificación médica","Documentación"]'::jsonb
       then raise exception 'Complete la verificación de matrícula'; end if;
     if coalesce(new.details#>>'{medical,state}','Sin información')='Sin información'
       or new.photo_consent='Pendiente' then raise exception 'Verifique información médica y autorización de fotografías'; end if;
   end if;
   if tg_op='INSERT' or old.status<>'Activo' then new.confirmed_at:=now(); new.confirmed_by:=auth.uid();
   else new.confirmed_at:=old.confirmed_at; new.confirmed_by:=old.confirmed_by; end if;
 end if;
 if tg_op='UPDATE' then new.version:=old.version+1; end if;
 new.updated_at:=clock_timestamp();
 return new;
end $$;
