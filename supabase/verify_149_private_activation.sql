-- Read-only checks for the private 148 + 149 installation.
do $$
declare f regprocedure; s text;
begin
 foreach s in array array['community','packages'] loop
  if has_schema_privilege('anon',s,'usage') or has_schema_privilege('authenticated',s,'usage')
   or exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname=s and c.relkind in ('r','v') and
    (has_table_privilege('anon',c.oid,'select,insert,update,delete')
     or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')))
  then raise exception 'Exposed private schema %',s;end if;
 end loop;
 foreach f in array array['public.community_pilot(text,jsonb)'::regprocedure,'public.package_pilot(text,jsonb)'::regprocedure] loop
  if not has_function_privilege('authenticated',f,'execute') or has_function_privilege('anon',f,'execute')
   or has_function_privilege('service_role',f,'execute')
   or not exists(select from pg_proc where oid=f and prosecdef and proconfig @> array['search_path=""'])
  then raise exception 'Unexpected privileges on %',f;end if;
 end loop;
 if not exists(select from pg_trigger where tgrelid='community.items'::regclass and tgname='package_integration'
  and tgfoid='packages.recognize()'::regprocedure and tgenabled='O')
 then raise exception 'Missing integration trigger';end if;
end $$;
