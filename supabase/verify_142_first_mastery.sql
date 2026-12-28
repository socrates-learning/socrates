do $$
declare t regclass; r text;
begin
 if has_function_privilege('authenticated','public.record_study_session_attempt(uuid,uuid,uuid,text)','execute')
 or not has_function_privilege('authenticated','public.record_study_session_attempt(uuid,uuid,uuid,text,uuid)','execute')
 or has_function_privilege('anon','public.record_study_session_attempt(uuid,uuid,uuid,text,uuid)','execute')
 or not exists(select from pg_proc where oid='public.record_study_session_attempt(uuid,uuid,uuid,text,uuid)'::regprocedure
 and md5(prosrc)='27dd66fadf78d00c9dba756faf5daec5' and prosecdef and proowner='postgres'::regrole)
 or not exists(select from pg_policy where polrelid='public.review_attempts'::regclass and polname='s6_section_reviews_only' and not polpermissive)
 or not exists(select from public.mastery_measurement_versions where version=6 and threshold=.75)
 or not exists(select from pg_trigger where tgrelid='public.study_progress_reset_concepts'::regclass and tgname='s6_reset' and tgenabled='O')
 then raise exception 'First mastery response contract failed'; end if;
 foreach t in array array['public.mastery_measurement_versions'::regclass,'public.mastery_inventories'::regclass,
 'public.concept_mastery_measurements'::regclass,'public.concept_mastery_attempt_evidence'::regclass] loop
  foreach r in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(r,t,'select,insert,update,delete') or not (select relrowsecurity from pg_class where oid=t)
    then raise exception 'Exposed S6 data %',t; end if;
  end loop;
  if t in ('public.concept_mastery_measurements'::regclass,'public.concept_mastery_attempt_evidence'::regclass) then
   -- Both tables must be discoverable by recovery reconciliation's FK walk.
   if not exists(select from pg_constraint f join pg_attribute a on a.attrelid=t and a.attnum=f.conkey[1]
     where f.conrelid=t and f.confrelid='auth.users'::regclass and f.confdeltype='c'
       and cardinality(f.conkey)=1 and a.attname='user_id')
   or not exists(select from pg_trigger where tgrelid=t and tgfoid='public.m127_write_fence()'::regprocedure and tgenabled='O')
   then raise exception 'S6 deletion contract failed %',t; end if;
  end if;
 end loop;
end $$;
