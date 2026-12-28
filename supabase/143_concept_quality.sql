-- S6.3. Filters select displayed Concepts only. No parameter can partition a
-- learner cohort, including when the same Concept appears under multiple Topics.
begin;
set local lock_timeout='5s';
create function public.admin_concept_quality() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
 if auth.uid() is null or not public.is_admin() then
   raise exception 'Active Administrator required' using errcode='42501';
 end if;
 with catalog as (
   select distinct c.id,c.name,l.id library_id,l.name library,n.id topic_id,n.name topic
   from public.libraries l join public.library_nodes n on n.library_id=l.id
   join public.concept_placements p on p.library_node_id=n.id
   join public.concepts c on c.id=p.concept_id
   where l.status='active' and c.status='published'
 ), concepts as (
   select id,name,jsonb_agg(jsonb_build_object('libraryId',library_id,'library',library,
    'topicId',topic_id,'topic',topic) order by library,topic,topic_id) placements
   from catalog group by id,name
 ), inventory as (
   select concept_id,count(*) available from public.questions q
   where status='published' and question_type='short_answer'
   and exists(select from public.question_accepted_answers a where a.question_id=q.id)
   group by concept_id
 ), active as materialized (
   select m.* from public.concept_mastery_measurements m
   join public.account_deletion_state a on a.user_id=m.user_id and a.state='active'
   join public.user_roles r on r.user_id=m.user_id and r.role='learner'
   where m.version=6
 ), cohorts as (
   select concept_id,count(*) filter(where status in ('mastered','observing')) eligible,
   count(*) filter(where status='observing') working,
   count(*) filter(where status='mastered') achieved,
   count(*) filter(where status='interrupted') interrupted,
   count(*) filter(where status='historical') historical,
   round(avg(attempts) filter(where status='mastered'),2) mean,
   percentile_cont(0.5) within group(order by attempts) filter(where status='mastered') median
   from active group by concept_id
 ), windows as materialized (
   select e.* from public.concept_mastery_attempt_evidence e
   join active a using(user_id,concept_id)
   where e.ordinal is not null and a.status in ('observing','mastered')
 ), opportunities as (
   select w.concept_id,user_id,count(distinct q) possible from
    (select distinct concept_id,user_id,inventory_id from windows) w
   join public.mastery_inventories i on i.id=w.inventory_id and i.concept_id=w.concept_id
   cross join lateral unnest(i.questions) q
   group by w.concept_id,user_id
 ), engagement as (
   select concept_id,user_id,count(distinct question_id) seen,count(*) responses,
    count(*) filter(where cram) cram_n,count(*) filter(where not cram) study_n
    from windows group by concept_id,user_id
 ), usage as (
   select concept_id,round(100*avg(seen::numeric/possible),1) coverage,
    round(100*avg(1-seen::numeric/responses),1) repetition,
    case when count(*) filter(where cram_n>0)>=10 and count(*) filter(where study_n>0)>=10
      and count(*) filter(where study_n=0) not between 1 and 9
      and count(*) filter(where cram_n=0) not between 1 and 9
      and count(*) filter(where cram_n>0 and study_n>0) not between 1 and 9
    then jsonb_build_object('study',sum(study_n),'cram',sum(cram_n)) end modes
   from engagement join opportunities using(concept_id,user_id) group by concept_id
 )
 select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'name',c.name,'placements',c.placements,'available',coalesce(i.available,0),
    'sample',case when eligible>=10 then jsonb_build_object(
       'eligible',eligible,'coverage',coverage,'repetition',repetition,'modes',modes,
       'historical',case when historical>=10 then historical end,
       'interrupted',case when interrupted>=10 then interrupted end,
       'outcomes',case when achieved>=10 and working>=10 then jsonb_build_object(
          'achieved',achieved,'working',working,'mean',mean,'median',median,
          'rate',round(100.0*achieved/eligible,1)) end) end
   ) order by c.name,c.id),'[]'::jsonb) into report
 from concepts c left join inventory i on i.concept_id=c.id
 left join cohorts h on h.concept_id=c.id left join usage u on u.concept_id=c.id;
 return report;
end $$;
revoke all on function public.admin_concept_quality() from public,anon,authenticated,service_role;
grant execute on function public.admin_concept_quality() to authenticated;
commit;
