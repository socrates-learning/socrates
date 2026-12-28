-- After 146, verify the exact 141 selector after removing just its scope predicate.
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='public.apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'::regprocedure)
 is distinct from 'c5c485cd42edf1dcb662801dc59bedd0' then raise exception 'Evidence mismatch'; end if;
end $$;
do $$
declare f record; ddl text; old text; repl text;
begin
 for f in select p.oid,p.prosrc,p.proname,v.pin from (values
 ('select_next_personal_study_card(uuid,boolean)','6d4cfb5a3e2ef36f2678c7f3b0dafaad'),
 ('select_next_study_question_hardened(uuid,boolean)','a8d58be37ecb249e3198bb1696ae9a62'),
 ('record_personal_study_attempt(uuid,uuid,uuid,uuid,text)','88d31b33f3a16bb39cd00cc830372149'),
 ('record_study_session_attempt(uuid,uuid,uuid,text)','85e3d6b10ae6622dc97a4994448307f0'),
 ('select_next_study_candidate(uuid,boolean)','ccfc7994c4aee935710d8cf46a6026d3')
 ) v(sig,pin) join pg_proc p on p.oid=('public.'||v.sig)::regprocedure loop
 ddl:=f.prosrc;
 foreach old in array array['public.resolve_study_candidates(target_session.study_deck_id)','public.resolve_study_deck(target_session.study_deck_id)'] loop
  repl:='(select d.* from '||old||' d cross join (select goal_study.scope(target_session) a offset 0) gs where gs.a is null or gs.a ? ('||
    case when old like '%candidates%' then 'd.candidate_type||'':''||coalesce(d.official_concept_id,d.personal_card_id)'
    else '''official:''||d.concept_id' end||'))';
  ddl:=replace(ddl,repl,old);
 end loop;
 if ddl=f.prosrc or md5(ddl)<>f.pin then raise exception 'Unexpected scoped S6 contract %',f.proname; end if;
 end loop;
end $$;
