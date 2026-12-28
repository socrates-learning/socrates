do $$ begin
 if (select md5(prosrc) from pg_proc where oid='public.apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'::regprocedure) is distinct from 'c5c485cd42edf1dcb662801dc59bedd0' then raise exception 'S6 mismatch: apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'; end if;
 if (select md5(prosrc) from pg_proc where oid='public.select_next_study_question_hardened(uuid,boolean)'::regprocedure) is distinct from 'a8d58be37ecb249e3198bb1696ae9a62' then raise exception 'S6 mismatch: select_next_study_question_hardened(uuid,boolean)'; end if;
end $$;
