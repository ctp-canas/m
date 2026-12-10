begin;
-- PostgREST hoists these function-specific settings before the read begins.
-- Keep all write RPCs and global/role timeouts unchanged.
alter function public.load_application_metadata() set statement_timeout='30s';
alter function public.load_application_page(text,uuid,integer) set statement_timeout='30s';
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
