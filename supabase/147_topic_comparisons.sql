-- Forward observations only. A selected, answered official Topic is evidence
-- of selection. No inference from present Deck settings about past answers.
begin;
set local lock_timeout='5s';
create schema peer_stats;
revoke all on schema peer_stats from public,anon,authenticated,service_role;
create table peer_stats.milestones(n integer primary key check(n>0));
insert into peer_stats.milestones values(25),(50),(100);
create table peer_stats.exposure(
 learner uuid references auth.users on delete cascade,
 library uuid not null, topic uuid not null, edition text not null,
 n int not null check(n>=1), selected_at timestamptz not null default clock_timestamp(),
 primary key(learner,library,topic)
);
create table peer_stats.observation(
 learner uuid, library uuid, topic uuid, n int references peer_stats.milestones,
 measured_at timestamptz not null default clock_timestamp(),
 coverage numeric check(coverage between 0 and 100),mastery numeric check(mastery between 0 and 100),
 attempts numeric check(attempts>0),primary key(learner,library,topic,n),
 foreign key(learner,library,topic) references peer_stats.exposure on delete cascade
);
create index peer_cohort on peer_stats.exposure(library,topic,edition,learner);
create index peer_samples on peer_stats.observation(library,topic,n,measured_at);
-- No cached learner results. After removal withhold the entire affected
-- Topic for the remainder of the closed weekly publication interval.
create table peer_stats.hold(library uuid, topic uuid, changed timestamptz not null,primary key(library,topic));
create function peer_stats.invalidate() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into peer_stats.hold values(old.library,old.topic,clock_timestamp())
 on conflict(library,topic) do update set changed=excluded.changed;
 return old;
end $$;
create trigger remove_sample after delete on peer_stats.observation for each row execute function peer_stats.invalidate();
-- Invalidate at the first deletion barrier, even before Auth cleanup.
create function peer_stats.suspend() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into peer_stats.hold
 select distinct library,topic,statement_timestamp() from peer_stats.observation where learner=new.user_id
 on conflict(library,topic) do update set changed=greatest(excluded.changed,peer_stats.hold.changed);
 return new;
end $$;
create trigger suspend_comparison after update of state on public.account_deletion_state for each row
 when (new.state is distinct from old.state) execute function peer_stats.suspend();
create function peer_stats.eligible(u uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from auth.users a join public.account_deletion_state d on d.user_id=a.id and d.state='active'
 join public.user_roles r on r.user_id=a.id and r.role='learner'
 where a.id=u and a.email_confirmed_at is not null and a.email is not null
 and lower(a.email) !~ '(@example[.](com|net|org)$|[.](invalid|test|example|localhost)$)'
 and coalesce(a.raw_app_meta_data->>'synthetic','false')='false'
 and not coalesce(a.is_anonymous,false)
 and not exists(select from public.user_roles z where z.user_id=u and z.role<>'learner'))
$$;
-- Canonical direct material, not a union of independently placed descendants.
create function peer_stats.inventory(l uuid,t uuid)
returns table(edition text,questions uuid[],concepts uuid[]) language sql stable set search_path='' as $$
 with items as (
 select distinct c.id cid,c.current_version_id cv,q.id qid,q.current_version_id qv
 from public.concept_placements p join public.concepts c on c.id=p.concept_id and c.status='published'
 join public.questions q on q.concept_id=c.id and q.status='published' and q.question_type='short_answer'
 where p.library_node_id=t and exists(select from public.m134_active_topic_locations n where n.library_id=l and n.topic_id=t)
 and exists(select from public.question_accepted_answers a where a.question_id=q.id))
 select encode(sha256(convert_to('v6:'||jsonb_agg(jsonb_build_array(cid,cv,qid,qv) order by qid)::text,'UTF8')),'hex'),
 array_agg(qid order by qid),array_agg(distinct cid)
 from items having bool_and(cv is not null and qv is not null)
$$;
create function peer_stats.observe() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.study_sessions; t uuid; inv record; k int; u uuid:=new.user_id; covered int;
begin
 if not peer_stats.eligible(u) then return new; end if;
 select ss.* into strict s from public.study_sessions ss join public.review_attempts a on a.study_session_id=ss.id
 where a.id=new.attempt_id and ss.user_id=u;
 for t in select distinct p.library_node_id from public.concept_placements p
 join public.m132_location_states(s.study_deck_id) st on st.topic_id=p.library_node_id and st.included
 where p.concept_id=new.concept_id and (not (s.selection_snapshot ? 'goal_scope') or exists (
  select from public.m132_location_closure(s.library_id) c
  where c.location_id=st.location_id and (s.selection_snapshot->'goal_scope'->'keys') ? ('official:'||c.ancestor_id)))
 order by 1 loop
  select * into inv from peer_stats.inventory(s.library_id,t);
  if not found or not(new.question_id=any(inv.questions)) then continue; end if;
  -- A complete trajectory must begin here. Gaps, prior study in a different
  -- Library, resets or inventory changes cannot be counted as new exposure.
  select count(*) into covered from public.review_attempts r where r.user_id=u and r.concept_id=any(inv.concepts)
   and r.result in ('easy','average','hard','forgot','didnt_know','too_hard');
  select e.n into k from peer_stats.exposure e where e.learner=u and e.library=s.library_id and e.topic=t and e.edition=inv.edition;
  if covered<>coalesce(k,0)+1 or exists(select from public.study_progress_reset_concepts z where z.user_id=u and z.concept_id=any(inv.concepts))
   or exists(select from public.concept_mastery_measurements m where m.user_id=u and m.concept_id=any(inv.concepts)
   and m.version=6 and m.status in ('historical','interrupted')) then continue; end if;
  insert into peer_stats.exposure(learner,library,topic,edition,n) values(u,s.library_id,t,inv.edition,covered)
  on conflict(learner,library,topic) do update set n=excluded.n where exposure.edition=excluded.edition;
  if not found or not exists(select from peer_stats.milestones where n=covered) then continue;end if;
  insert into peer_stats.observation(learner,library,topic,n,coverage,mastery,attempts)
  select u,s.library_id,t,covered,
   (select 100.0*count(distinct question_id)/cardinality(inv.questions) from public.concept_mastery_attempt_evidence
     where user_id=u and question_id=any(inv.questions)),
   (select 100.0*count(*)/cardinality(inv.concepts) from public.user_concept_mastery
     where user_id=u and concept_id=any(inv.concepts) and mastery_estimate>.75),
   (select percentile_cont(.5) within group(order by attempts) from public.concept_mastery_measurements
     where user_id=u and concept_id=any(inv.concepts) and version=6 and status='mastered');
 end loop;
 return new;
end $$;
create trigger peer_observation after insert on public.concept_mastery_attempt_evidence for each row execute function peer_stats.observe();

-- Private aggregate. One immutable contribution per learner at each milestone.
create function peer_stats.results(u uuid,l uuid) returns jsonb language sql stable set search_path='' as $$
 with cutoff as (select date_trunc('week',now(),'UTC') stamp),
 own as (
 select o.*,e.edition,n.name from peer_stats.observation o
 join peer_stats.exposure e using(learner,library,topic)
 join public.library_nodes n on n.id=o.topic and n.library_id=l
 join lateral peer_stats.inventory(l,o.topic) i on i.edition=e.edition
 where o.learner=u and o.library=l and not exists(select from peer_stats.hold h,cutoff where h.library=l and h.topic=o.topic and h.changed>=stamp)
 ), peers as (
 select m.topic,m.n,m.edition,e.learner,o.coverage,o.mastery,o.attempts
 from own m cross join cutoff join peer_stats.exposure e on e.library=l and e.topic=m.topic and e.edition=m.edition
 and e.learner<>u and e.selected_at<stamp
 left join peer_stats.observation o on o.learner=e.learner and o.library=l and o.topic=e.topic and o.n=m.n and o.measured_at<stamp
 where peer_stats.eligible(e.learner)
 ), medians as (
 select topic,n,
 case when count(coverage)>100 then 5*round((percentile_cont(.5) within group(order by coverage))::numeric/5) end cov,
 case when count(mastery)>100 then 5*round((percentile_cont(.5) within group(order by mastery))::numeric/5) end mas,
 case when count(attempts)>100 then round((percentile_cont(.5) within group(order by attempts))::numeric) end att
 from peers group by topic,n having count(*)>100
 ), visible as (
 select m.name,m.n,m.topic,jsonb_strip_nulls(jsonb_build_object('name',m.name,'responses',m.n,
 'coverage',case when cov is not null and coverage is not null then jsonb_build_array(round(coverage),cov) end,
 'mastery',case when mas is not null and mastery is not null then jsonb_build_array(round(mastery),mas) end,
 'attempts',case when att is not null and attempts is not null then jsonb_build_array(attempts,att) end)) item
 from own m join medians using(topic,n))
 select coalesce(jsonb_agg(item order by name,topic,n desc),'[]') from visible where item ?| array['coverage','mastery','attempts']
$$;
create function public.study_comparisons(p_library uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=public.m123_require_library(p_library);
begin
 if not peer_stats.eligible(u) then return '[]';end if;
 return peer_stats.results(u,p_library);
end $$;
alter table peer_stats.milestones enable row level security;
alter table peer_stats.exposure enable row level security;
alter table peer_stats.observation enable row level security;
alter table peer_stats.hold enable row level security;
revoke all on all tables in schema peer_stats from public,anon,authenticated,service_role;
revoke all on all functions in schema peer_stats from public,anon,authenticated,service_role;
revoke all on function public.study_comparisons(uuid) from public,anon,authenticated,service_role;
grant execute on function public.study_comparisons(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
