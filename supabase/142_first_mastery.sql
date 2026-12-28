-- Install with 141 in a single maintenance transaction. No learner backfill.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog,public;
do $$ begin
 if current_user <> 'postgres' or
    (select md5(prosrc) from pg_proc where oid='public.record_study_session_attempt(uuid,uuid,uuid,text,uuid)'::regprocedure) <> '198b6040627a30c250ae529f6fb63e80'
    or (select md5(prosrc) from pg_proc where oid='public.record_study_session_attempt(uuid,uuid,uuid,text)'::regprocedure) <> '85e3d6b10ae6622dc97a4994448307f0'
    or (select prosrc like '%p_question_difficulty%' from pg_proc where oid='public.apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'::regprocedure)
 then raise exception '142 requires reviewed response contracts and neutral evidence'; end if;
end $$;

-- Drain older writers before establishing the cutover. Replays return their
-- original result from 086 without creating a second observation.
lock table public.review_attempts in share row exclusive mode;
create table public.mastery_measurement_versions (
 version smallint primary key, activated_at timestamptz not null, threshold numeric not null
);
insert into public.mastery_measurement_versions values (6,clock_timestamp(),0.75);
create table public.concept_mastery_measurements (
 user_id uuid references auth.users on delete cascade,
 concept_id uuid not null,
 version smallint not null references public.mastery_measurement_versions,
 status text not null check(status in ('historical','observing','mastered','interrupted')),
 attempts integer not null default 0 check(attempts>=0),
 first_mastery_attempt_id uuid,
 primary key(user_id,concept_id),
 check((status='mastered')=(first_mastery_attempt_id is not null)),
 check(status<>'mastered' or attempts>0)
);
create index mastery_cohort on public.concept_mastery_measurements(concept_id,status);
-- Attempt time, response and session remain authoritative in review_attempts.
-- Snapshot the eligible identity set only once per inventory revision.
create table public.mastery_inventories (
 id bigint generated always as identity primary key,
 concept_id uuid not null, questions uuid[] not null,
 inventory_hash text not null, unique(concept_id,inventory_hash)
);
create table public.concept_mastery_attempt_evidence (
 attempt_id uuid primary key references public.review_attempts on delete cascade,
 user_id uuid not null references auth.users on delete cascade,
 concept_id uuid not null, question_id uuid not null,
 concept_version_id uuid, question_version_id uuid,
 inventory_id bigint not null references public.mastery_inventories,
 before_mastery numeric not null, after_mastery numeric not null,
 cram boolean not null, ordinal integer,
 foreign key(user_id,concept_id) references public.concept_mastery_measurements on delete cascade,
 check(before_mastery between 0 and 1 and after_mastery between 0 and 1),
 check(ordinal is null or ordinal>0)
);
create unique index mastery_once on public.concept_mastery_attempt_evidence(user_id,concept_id,ordinal) where ordinal is not null;
do $$ declare t text; begin
 foreach t in array array['mastery_measurement_versions','mastery_inventories','concept_mastery_measurements','concept_mastery_attempt_evidence'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  if t like 'concept_%' then
   execute format('create trigger a127_write_fence before insert or update or delete on public.%I for each row execute function public.m127_write_fence(''user_id'')',t);
  end if;
 end loop;
end $$;

-- Section reviews are legitimate. Neither an older permissive owner policy
-- nor a forged session reference should allow direct official evidence.
create policy s6_section_reviews_only on public.review_attempts as restrictive
 for insert to authenticated with check (
 user_id=auth.uid() and study_session_id is null and sequence_position is null
 and question_id is null and submission_id is null and result in ('knew','guessed','missed','need_explanation')
 and (learning_object_id is not null or exists (
 select 1 from public.learn_sections s where s.id=learn_section_id and s.concept_id=review_attempts.concept_id)));
revoke execute on function public.record_study_session_attempt(uuid,uuid,uuid,text)
 from public,anon,authenticated,service_role;

create function public.s6_interrupt_observation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.concept_mastery_measurements set status='interrupted'
 where user_id=new.user_id and concept_id=new.concept_id and status='observing';
 return new;
end $$;
revoke all on function public.s6_interrupt_observation() from public,anon,authenticated,service_role;
create trigger s6_reset after insert on public.study_progress_reset_concepts
 for each row execute function public.s6_interrupt_observation();

-- Integrate into the existing idempotent wrapper after its early replay return.
-- Keep the legacy core callable by the owner only. Its evidence call is neutral.
do $patch$
declare f regprocedure:='public.record_study_session_attempt(uuid,uuid,uuid,text,uuid)'::regprocedure;
 ddl text:=pg_get_functiondef(f);
begin
 ddl:=replace(ddl,'  result_payload jsonb;', $new$  result_payload jsonb;
  prior numeric; resulting numeric; inventory uuid[]; inventory_key bigint;
  cv uuid; qv uuid; is_cram boolean; step integer; aid uuid;
  measurement public.concept_mastery_measurements%rowtype;$new$);
 ddl:=replace(ddl,'  -- Delegate unchanged eligibility, sequencing, and evidence formulas.', $new$
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(current_user_id::text,0));
  select mastery_estimate into prior from public.user_concept_mastery
    where user_id=current_user_id and concept_id=p_concept_id;
  select c.current_version_id,q.current_version_id into cv,qv
    from public.concepts c join public.questions q on q.concept_id=c.id
    where c.id=p_concept_id and q.id=p_question_id for share of c,q;
  select array_agg(q.id order by q.id) into inventory from public.questions q
    where q.concept_id=p_concept_id and q.status='published' and q.question_type='short_answer'
    and exists(select from public.question_accepted_answers a where a.question_id=q.id);
  -- Delegate eligibility, sequencing, and evidence to the protected core.$new$);
 ddl:=replace(ddl,'  update public.study_response_submissions set response', $new$
  aid:=(result_payload->>'attempt_id')::uuid;
  select cram_mode into strict is_cram from public.study_sessions where id=p_study_session_id;
  select mastery_estimate into strict resulting from public.user_concept_mastery
    where user_id=current_user_id and concept_id=p_concept_id;
  if not coalesce(p_question_id=any(inventory),false) then raise exception 'Question inventory changed'; end if;
  select * into measurement from public.concept_mastery_measurements
    where user_id=current_user_id and concept_id=p_concept_id for update;
  if not found then
    insert into public.concept_mastery_measurements(user_id,concept_id,version,status)
    values(current_user_id,p_concept_id,6,case when prior is not null
      or public.get_concept_study_reset_at(current_user_id,p_concept_id) is not null
      or exists(select from public.review_attempts a where a.user_id=current_user_id
        and a.concept_id=p_concept_id and a.id<>aid and a.result in ('easy','average','hard','forgot','didnt_know','too_hard'))
      then 'historical' else 'observing' end) returning * into measurement;
  end if;
  if measurement.status='observing' then
    step:=measurement.attempts+1;
    update public.concept_mastery_measurements
      set attempts=step,status=case when resulting>0.75 then 'mastered' else 'observing' end,
      first_mastery_attempt_id=case when resulting>0.75 then aid end
      where user_id=current_user_id and concept_id=p_concept_id;
  end if;
  insert into public.mastery_inventories(concept_id,questions,inventory_hash) values(p_concept_id,inventory,md5(inventory::text))
    on conflict do nothing;
  select id into strict inventory_key from public.mastery_inventories
    where concept_id=p_concept_id and inventory_hash=md5(inventory::text) and questions=inventory;
  insert into public.concept_mastery_attempt_evidence
    (attempt_id,user_id,concept_id,question_id,concept_version_id,question_version_id,
     inventory_id,before_mastery,after_mastery,cram,ordinal)
    values(aid,current_user_id,p_concept_id,p_question_id,cv,qv,inventory_key,
           coalesce(prior,0.5),resulting,is_cram,step);
  update public.study_response_submissions set response$new$);
 if position('aid:=' in ddl)=0 then raise exception '142 wrapper patch mismatch'; end if;
 execute ddl;
end $patch$;
commit;
