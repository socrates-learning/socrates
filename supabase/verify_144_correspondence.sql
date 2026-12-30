do $verify$
begin
 if has_schema_privilege('authenticated','correspondence','usage') or has_schema_privilege('anon','correspondence','usage')
 or has_function_privilege('anon','public.inbox_threads()','execute')
 or not has_function_privilege('authenticated','public.inbox_threads()','execute')
 or exists(select from pg_class where relnamespace='correspondence'::regnamespace and relkind='r' and not relrowsecurity)
 or exists(select from pg_proc where pronamespace='correspondence'::regnamespace and has_function_privilege('authenticated',oid,'execute'))
 or (select count(*) from correspondence.thread)<>(select count(*) from public.admin_inbox_messages)+(select count(*) from public.study_card_feedback)
 or not exists(select from pg_trigger where tgrelid='public.account_deletion_state'::regclass
    and tgfoid='correspondence.purge_session_feedback()'::regprocedure and tgenabled='O')
 or not exists(select from pg_constraint where conrelid='public.study_card_feedback'::regclass
    and conname='study_card_feedback_session_user_fkey' and confdeltype='r')
 or not exists(select from public.mastery_measurement_versions where version=6 and threshold=.75)
 then raise exception 'Correspondence contract failed'; end if;
end $verify$;
