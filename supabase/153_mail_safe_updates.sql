-- S8.7 hosted PostgREST enables safe updates. Preserve the singleton constraint
-- and the exact released body while scoping each runtime update explicitly.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $repair$
declare
 target regprocedure:='correspondence.process_mail(jsonb)'::regprocedure;
 original text:=pg_get_functiondef(target);
 corrected text;
begin
 if (select md5(prosrc) from pg_proc where oid=target) <> 'ec8476e8f0247dce446da3dd72677ce3'
 or exists(select from correspondence.runtime where enabled)
 or regexp_count(original,'update correspondence[.]runtime set ')<>6
 then raise exception 'Expected paused S8.7 worker'; end if;
 corrected:=replace(original,'update correspondence.runtime set blocked=true;',
  'update correspondence.runtime set blocked=true where singleton=true;');
 corrected:=replace(corrected,'running_until=now_at+interval ''90 seconds'';',
  'running_until=now_at+interval ''90 seconds'' where singleton=true;');
 if regexp_count(corrected,'where singleton=true;')<>6 then raise exception 'Unexpected runtime statements'; end if;
 execute corrected;
 if has_function_privilege('anon',target,'execute') or has_function_privilege('authenticated',target,'execute')
 or has_function_privilege('authenticated','public.mail_step(jsonb)','execute')
 or not has_function_privilege('service_role','public.mail_step(jsonb)','execute')
 then raise exception 'Unexpected worker grants'; end if;
end $repair$;
commit;
