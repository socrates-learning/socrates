-- Run only inside the S6 synthetic learner fixture transaction with fresh IDs.
do $$ begin
 assert current_setting('socrates.synthetic')='s6';
 assert not has_schema_privilege('authenticated','peer_stats','usage');
 assert not has_function_privilege('anon','public.study_comparisons(uuid)','execute');
 assert not has_function_privilege('anon','public.begin_goal_study(uuid,bigint,uuid,text,text[],uuid)','execute');
end $$;
select set_config('request.jwt.claim.sub',u::text,true) from learners where n=1;
create temp table x as select *,gen_random_uuid() goal,gen_random_uuid() req,(select id from official_topic_locations where topic_id=topic and is_original limit 1) loc from learners where n=1;
insert into study_goals(id,user_id,library_id,name,deadline,objective,official_topic_ids) select goal,u,lib,'Goal',current_date+7,'mastery',array[topic] from x;
select end_study_session(sid) from x;
select set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
alter table x add column sub uuid default gen_random_uuid();
insert into library_nodes(id,library_id,parent_id,name,node_type) select sub,lib,(select parent_id from library_nodes where id=topic),'S9 Mercury','topic' from x;
insert into concept_placements(concept_id,library_node_id) select cid,sub from x;
select set_config('request.jwt.claim.sub',u::text,true) from x;
insert into study_deck_location_selections(deck_id,location_id,included) select d,sub,true from x;
update study_goals set official_topic_ids=array[topic,sub] from x where id=goal;
update x set loc=sub;
create temporary table preferences_before as select m132_selection_snapshot(d) snap from x;
create temp table active as select begin_goal_study(goal,1,d,m132_graph_revision(lib),array['official:'||loc],req) s from x;
do $$
declare a x; id1 uuid; bad record; k uuid:=gen_random_uuid(); r jsonb;
begin
 select * into a from x;select s into id1 from active;
 assert active_goal_study(a.lib)=id1;
 assert begin_goal_study(a.goal,1,a.d,m132_graph_revision(a.lib),array['official:'||a.loc],a.req)=id1;
 assert (select count(*) from jsonb_object_keys((select selection_snapshot->'goal_scope'->'allowed' from study_sessions where id=id1)))=1;
 assert select_next_study_candidate_with_media(id1,false) is not null;
 select * into strict bad from resolve_study_candidates(a.d) where official_concept_id<>a.cid limit 1;
 begin
  perform record_study_session_attempt(id1,bad.official_question_id,bad.official_concept_id,'easy',gen_random_uuid());
  raise exception 'escaped goal';
 exception when others then if sqlerrm='escaped goal' then raise; end if;end;
 assert not exists(select from review_attempts where study_session_id=id1);
 begin perform start_study_session(a.d,50);raise exception 'replaced session';
 exception when others then assert sqlerrm like 'End or resume%';end;
 r:=record_study_session_attempt(id1,a.qid,a.cid,'easy',k);
 assert record_study_session_attempt(id1,a.qid,a.cid,'easy',k)=r;
 assert not exists(select from peer_stats.exposure where learner=a.u);
 assert study_comparisons(a.lib)='[]';
 begin
  update study_deck_location_selections set included=false where deck_id=a.d and location_id=a.loc;
  perform select_next_study_candidate_with_media(id1,false);raise exception 'stale selection';
 exception when others then assert sqlerrm like 'Available material changed%'; end;
 begin
  delete from user_libraries where user_id=a.u;
  perform select_next_study_candidate_with_media(id1,false);raise exception 'lost access';
 exception when others then if sqlerrm='lost access' then raise;end if;end;
 assert end_study_session(id1);
 assert active_goal_study(a.lib) is null and m132_selection_snapshot(a.d)=(select snap from preferences_before);
 assert (select count(*) from resolve_study_candidates(a.d))=8;
 id1:=begin_goal_study(a.goal,1,a.d,m132_graph_revision(a.lib),array['official:'||a.loc,'official:'||a.topic],gen_random_uuid());
 assert (select count(*) from jsonb_object_keys((select selection_snapshot->'goal_scope'->'allowed' from study_sessions where id=id1)))=8;
 perform end_study_session(id1);
 -- An overdue, already covered Topic remains available for voluntary review.
 update study_goals set deadline=current_date-1,objective='coverage',official_topic_ids=array[a.loc] where id=a.goal;
 assert (m123_goal_progress(a.goal)->>'covered_items')::int=1;
 assert (m123_goal_progress(a.goal)->>'total_items')::int=1;
 assert (goal_study_preview(a.lib,a.goal)#>>'{topics,0,attention}')::boolean=false;
 id1:=begin_goal_study(a.goal,1,a.d,m132_graph_revision(a.lib),array['official:'||a.loc],gen_random_uuid());
 assert end_study_session(id1);
 update study_deck_location_selections set included=false where deck_id=a.d and location_id=a.loc;
 assert (goal_study_preview(a.lib,a.goal)#>>'{topics,0,items}')::int=0;
 begin
  perform begin_goal_study(a.goal,1,a.d,m132_graph_revision(a.lib),array['official:'||a.loc],gen_random_uuid());
  raise exception 'empty goal session';
 exception when invalid_parameter_value then null; end;
end $$;
-- Test-only eligibility stand-ins inside this rolled-back database, no outbound mail.
update auth.users set email='s9-'||id||'@fixture.local',email_confirmed_at=now() where id in(select u from learners where n=2);
update study_sessions set cram_mode=true where id=(select sid from learners where n=2);
do $$
declare i int; a learners;
begin
 select * into a from learners where n=2;
 for i in 1..100 loop
  perform pg_temp.respond(2,'easy');
 end loop;
 assert (select array_agg(n order by n) from peer_stats.observation where learner=a.u and topic=a.topic)=array[25,50,100];
 assert (select count(*) from concept_mastery_attempt_evidence where user_id=a.u and cram)=100;
 assert (select bool_and(coverage=12.5 and mastery=12.5 and attempts=2) from peer_stats.observation where learner=a.u);
 assert study_comparisons(a.lib)='[]';
 begin perform study_comparisons(gen_random_uuid());raise exception 'wrong library';exception when insufficient_privilege then null;end;
end $$;
create temp table peers as select n,gen_random_uuid() u from generate_series(1,110)n;
select set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
insert into auth.users(id,email,email_confirmed_at) select u,u||'@fixture.local',now() from peers;
insert into user_roles(user_id,role) select u,'learner' from peers;
select set_config('request.jwt.claim.sub',u::text,true) from learners where n=2;
do $$
declare a learners; cohort int; ed text; result jsonb; victim uuid;
begin
 select * into a from learners where n=2;
 select edition into strict ed from peer_stats.inventory(a.lib,a.topic);
 foreach cohort in array array[99,100,101,110] loop
  insert into peer_stats.exposure select u,a.lib,a.topic,ed,25,now()-interval '14 days' from peers where n<=cohort on conflict do nothing;
  if cohort<=101 then assert study_comparisons(a.lib)='[]';end if;
  insert into peer_stats.observation select u,a.lib,a.topic,25,now()-interval '10 days',53,42,null from peers where n<=cohort on conflict do nothing;
  result:=study_comparisons(a.lib);
  assert (result<>'[]')=(cohort>100);
  if cohort>100 then
   assert result->0->'coverage'='[13,55]' and result->0->'mastery'='[13,40]' and not (result->0 ? 'attempts');
   assert result=study_comparisons(a.lib) and result::text not like '%'||a.u||'%';
   if cohort=101 then
    update peer_stats.exposure set edition='incompatible' where learner=(select u from peers where n=1);
    assert study_comparisons(a.lib)='[]';
    update peer_stats.exposure set edition=ed where learner=(select u from peers where n=1);
    update peer_stats.observation set measured_at=now() where learner=(select u from peers where n=1);
    assert study_comparisons(a.lib)='[]';
    update peer_stats.observation set measured_at=now()-interval '10 days' where learner=(select u from peers where n=1);
   end if;
  end if;
 end loop;
 update peer_stats.observation set attempts=4 where learner in(select u from peers);
 assert study_comparisons(a.lib)->0->'attempts'='[2,4]';
 select u into victim from peers where n=1;
 update public.account_deletion_state set state='pending',requested_at=now(),receipt_hash=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex') where user_id=victim;
 assert not peer_stats.eligible(victim);
 assert study_comparisons(a.lib)='[]';
 delete from auth.users where id=victim;
 set constraints all immediate;
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 assert not exists(select from peer_stats.exposure where learner=victim);
 assert not exists(select from peer_stats.observation where learner=victim);
 assert study_comparisons(a.lib)='[]';
end $$;
select 'S9 Goal and comparison proofs passed';
rollback;
