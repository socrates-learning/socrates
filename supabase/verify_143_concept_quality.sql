do $$ begin
 if not exists(select from pg_proc where oid='public.admin_concept_quality()'::regprocedure
 and md5(prosrc)='2c091cd82ceb1623c13e492bb2c84e7e' and prosecdef and proowner='postgres'::regrole
 and proconfig @> array['search_path=""'])
 or has_function_privilege('anon','public.admin_concept_quality()','execute')
 or not has_function_privilege('authenticated','public.admin_concept_quality()','execute')
 then raise exception 'S6 reporting contract failed'; end if;
end $$;
