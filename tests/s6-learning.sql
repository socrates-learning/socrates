-- Run inside a rollback transaction after tests/fixtures/s6-learners.sql.
create function pg_temp.prove(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'S6 failed: %',label; end if; end $$;

-- All coefficients, all label permutations, exact numeric damping boundaries.
do $$
declare a learners; r record; d text; n int; factor numeric; m user_concept_mastery; baseline numeric[];
begin
 select * into a from learners where learners.n=33;
 for r in select * from (values
  ('easy',.18,.22,.15,-.12),('average',.10,.12,.08,-.08),('hard',.04,.05,.03,-.04),
  ('didnt_know',-.22,-.25,-.08,-.10),('forgot',-.08,-.30,-.12,-.06),
  ('too_hard',-.04,-.10,-.02,.04)) v(response,dm,dr,ds,du) loop
  foreach n in array array[0,10,11,24,25,49,50,100] loop
   factor:=case when n<=10 then 1 when n<=24 then .75 when n<=49 then .5
     when r.response='forgot' then .65 when r.response in ('didnt_know','too_hard') then .5 else .35 end;
   foreach d in array array['easy','medium','hard'] loop
    delete from user_concept_mastery where user_id=a.u;
    if n>0 then
      perform public.apply_user_concept_evidence(a.u,a.cid,'easy',null,now(),d);
      update user_concept_mastery set evidence_count=n,mastery_estimate=.5,retrievability=.5,
       stability=.25,uncertainty=.75 where user_id=a.u;
    end if;
    perform public.apply_user_concept_evidence(a.u,a.cid,r.response,null,now(),d);
    select * into strict m from user_concept_mastery where user_id=a.u;
    baseline:=array[.5+factor*r.dm,.5+factor*r.dr,.25+factor*r.ds,.75+factor*r.du];
    perform pg_temp.prove(array[m.mastery_estimate,m.retrievability,m.stability,m.uncertainty]=baseline
      and m.evidence_count=n+1,r.response||d||n);
   end loop;
  end loop;
 end loop;
end $$;
-- A prior learning state is not a known first crossing.
do $$ begin
 perform pg_temp.respond(33,'easy');
 perform pg_temp.prove((select status='historical' and attempts=0 from concept_mastery_measurements where user_id=auth.uid()),'unknown history');
end $$;
create function pg_temp.report() returns jsonb language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
 return (select v->'sample' from jsonb_array_elements(admin_concept_quality()) v
   where v->>'id'=(select cid::text from learners limit 1));
end $$;
do $$
declare k uuid:=gen_random_uuid(); x jsonb; y jsonb; a learners; first_id uuid; s jsonb;
begin
 select * into a from learners where learners.n=1;
 x:=pg_temp.respond(1,'average',k);
 y:=pg_temp.respond(1,'average',k);
 perform pg_temp.prove(x=y and (select count(*)=1 from concept_mastery_attempt_evidence where user_id=a.u),'duplicate');
 begin
  perform pg_temp.respond(1,'easy',k);
  raise exception 'replay permitted';
 exception when others then if sqlerrm not like 'Submission identifier was already used%' then raise; end if; end;
 -- Switch sessions for Cram, retaining the same learner and Concept.
 update study_sessions set ended_at=clock_timestamp() where id=a.sid;
 update learners set sid=md5('s6-cram')::uuid where n=1;
 insert into study_sessions(id,user_id,library_id,study_deck_id,cram_mode)
 select sid,u,lib,d,true from learners where n=1;
 perform pg_temp.respond(1,'average');
 first_id:=(pg_temp.respond(1,'average')->>'attempt_id')::uuid;
 perform pg_temp.prove((select attempts=3 and status='mastered' and first_mastery_attempt_id=first_id
 from concept_mastery_measurements where user_id=a.u),'mixed first crossing');
 perform pg_temp.prove((select count(*)=3 and count(*) filter(where cram)=2 and bool_and(
  concept_version_id is not null and question_version_id is not null) from concept_mastery_attempt_evidence where user_id=a.u),'attribution');
 perform pg_temp.respond(1,'forgot');
 perform pg_temp.prove((select mastery_estimate=.72 from user_concept_mastery where user_id=a.u),'loss');
 perform pg_temp.respond(1,'average');
 perform pg_temp.prove((select mastery_estimate=.82 from user_concept_mastery where user_id=a.u),'recovery');
 perform reset_study_progress(gen_random_uuid(),'concept',a.lib,a.cid);
 perform pg_temp.prove((select attempts=3 and first_mastery_attempt_id=first_id from concept_mastery_measurements where user_id=a.u),'reset after');
 perform pg_temp.prove(public.record_study_session_attempt(a.sid,a.qid,a.cid,'average',k)=x,'replay after reset');
 perform pg_temp.respond(32,'average');
 perform reset_study_progress(gen_random_uuid(),'concept',a.lib,a.cid);
 perform pg_temp.prove((select status='interrupted' from concept_mastery_measurements where user_id=auth.uid()),'reset before');
 for i in 2..9 loop perform pg_temp.respond(i,'average'); end loop;
 perform pg_temp.prove(pg_temp.report()='null'::jsonb,'small cohort');
 perform pg_temp.respond(10,'average');
 s:=pg_temp.report();
 perform pg_temp.prove(s->>'eligible'='10' and s->>'outcomes' is null and s->>'modes' is null
    and s->>'historical' is null and s->>'interrupted' is null,'complementary suppression');
 for i in 2..10 loop perform pg_temp.respond(i,'average'); perform pg_temp.respond(i,'average'); end loop;
 for i in 11..20 loop perform pg_temp.respond(i,'hard'); end loop;
 s:=pg_temp.report();
 perform pg_temp.prove(s#>>'{outcomes,achieved}'='10' and s#>>'{outcomes,working}'='10'
  and (s#>>'{outcomes,median}')::numeric=3 and (s#>>'{outcomes,mean}')::numeric=3 and
  (s#>>'{outcomes,rate}')::numeric=50 and (s->>'coverage')::numeric=100
  and (s->>'repetition')::numeric=33.3,'diagnostics '||s::text);
 perform pg_temp.prove(s::text !~ '(@|user_id|attempt_id|[0-9a-f]{8}-)','no identities');
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 begin perform admin_concept_quality(); raise exception 'learner allowed'; exception when insufficient_privilege then null; end;
end $$;
-- Check exact comparison without rounding the persisted estimate.
do $$ declare a learners; begin
 select * into a from learners where n=21;
 perform pg_temp.respond(21,'average');
 update user_concept_mastery set mastery_estimate=.65 where user_id=a.u;
 perform pg_temp.respond(21,'average');
 perform pg_temp.prove((select status='observing' from concept_mastery_measurements where user_id=a.u),'exactly 75');
 update user_concept_mastery set mastery_estimate=.650001 where user_id=a.u;
 perform pg_temp.respond(21,'average');
 perform pg_temp.prove((select status='mastered' from concept_mastery_measurements where user_id=a.u),'75.0001');
end $$;
create function pg_temp.reject() returns trigger language plpgsql as $$begin raise exception 'synthetic abort'; end$$;
create trigger fail_evidence before insert on concept_mastery_attempt_evidence for each row execute function pg_temp.reject();
do $$ declare a learners; begin
 select * into a from learners where n=22;
 begin perform pg_temp.respond(22,'hard'); raise exception 'accepted'; exception when others then if sqlerrm<>'synthetic abort' then raise; end if; end;
 perform pg_temp.prove(not exists(select from review_attempts where user_id=a.u)
 and not exists(select from study_response_submissions where user_id=a.u)
 and not exists(select from user_concept_mastery where user_id=a.u)
 and not exists(select from concept_mastery_measurements where user_id=a.u)
 and (select answered_count=0 from study_sessions where id=a.sid),'rollback');
end $$;
drop trigger fail_evidence on concept_mastery_attempt_evidence;
-- Authorized synthetic purge and the recovery reconciler's residual-owner predicate.
do $$ declare a learners; begin
 select * into a from learners where n=2;
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 update account_deletion_state set state='pending',requested_at=now(),receipt_hash=repeat('f',64) where user_id=a.u;
 begin perform pg_temp.respond(2,'average'); raise exception 'pending account allowed'; exception when others then
   if sqlerrm not like 'Not authorized%' and sqlstate<>'42501' then raise; end if; end;
 delete from auth.users where id=a.u;
 set constraints all immediate;
 perform pg_temp.prove(not exists(select from concept_mastery_measurements where user_id=a.u)
  and not exists(select from concept_mastery_attempt_evidence where user_id=a.u)
  and (select state='complete' from account_deletion_state where user_id=a.u),'purge');
end $$;
