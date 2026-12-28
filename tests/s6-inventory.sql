-- Additional rollback-only cases for S5 solar fixture.
do $$
declare a learners; other uuid:=md5('s6-new')::uuid; actor uuid; offered jsonb; after_offer jsonb; mode boolean;
begin
 select * into a from learners where n=23;
 select user_id into actor from user_roles where role='admin' limit 1;
 perform pg_temp.respond(23,'hard');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 insert into questions(id,concept_id,question_type,prompt,status,difficulty,testing_angle,created_by)
 select other,a.cid,'short_answer','Synthetic alternative','draft','easy',testing_angle,actor from questions where id=a.qid;
 insert into question_accepted_answers(question_id,answer_text,sort_order) values(other,'Synthetic',0);
 update questions set status='published' where id=other;
 perform append_question_version_snapshot(other,actor);
 perform pg_temp.respond(23,'hard');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 update questions set status='archived' where id=other;
 perform pg_temp.respond(23,'hard');
 perform pg_temp.prove((select array_agg(cardinality(i.questions) order by e.ordinal)=array[1,2,1]
 from concept_mastery_attempt_evidence e join mastery_inventories i on i.id=e.inventory_id where e.user_id=a.u),'changing inventory');
 perform pg_temp.prove((select (pg_temp.report()->>'coverage')::numeric<100),'retired inventory retained');
 -- Two Questions on one Concept, with permutations that would previously change the tie.
 perform set_config('request.jwt.claim.sub',actor::text,true);
 update questions set status='published' where id=other;
 select * into a from learners where n=24;
 insert into user_study_concept_overrides(user_id,library_id,deck_id,concept_id,selection_state)
 select a.u,a.lib,a.d,p.concept_id,'excluded' from concept_placements p
 where p.library_node_id=a.topic and p.concept_id<>a.cid;
 foreach mode in array array[false,true] loop
   update study_sessions set cram_mode=mode where id=a.sid;
   perform set_config('request.jwt.claim.sub',a.u::text,true);
   offered:=select_next_study_question_hardened(a.sid,true);
   perform set_config('request.jwt.claim.sub',actor::text,true);
   update questions set difficulty=case when difficulty='easy' then 'medium' else 'easy' end where concept_id=a.cid;
   perform set_config('request.jwt.claim.sub',a.u::text,true);
   after_offer:=select_next_study_question_hardened(a.sid,true);
   perform pg_temp.prove((offered->>'concept_id')::uuid=a.cid and offered->>'question_id'=after_offer->>'question_id' and
    (offered-'difficulty')=(after_offer-'difficulty'),'ranking invariance');
 end loop;
end $$;
-- Restricted RPC, direct insert and legitimate section review.
select set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
insert into learn_sections(concept_id,title,body,sort_order,created_by)
 select cid,'S6 section','Synthetic only',1,auth.uid() from learners where n=25;
grant select on learners to authenticated;
select set_config('request.jwt.claim.sub',u::text,true) from learners where n=25;
set local role authenticated;
do $$ declare a learners; begin
 select * into a from learners where n=25;
 begin perform record_study_session_attempt(a.sid,a.qid,a.cid,'hard'); raise exception 'legacy allowed';
 exception when insufficient_privilege then null; end;
 begin insert into review_attempts(user_id,concept_id,question_id,result) values(a.u,a.cid,a.qid,'easy');
 raise exception 'forged response allowed'; exception when insufficient_privilege then null; end;
 insert into review_attempts(user_id,concept_id,learn_section_id,result,score)
 values(a.u,a.cid,(select id from learn_sections where concept_id=a.cid limit 1),'knew',4);
end $$;
reset role;
select pg_temp.prove(not exists(select from concept_mastery_measurements where user_id=auth.uid()),'section excluded');

-- A second placement cannot segment or count an existing cohort twice.
do $$
declare a learners; t uuid; original jsonb; report jsonb; i integer;
begin
 select * into a from learners where n=11;
 original:=pg_temp.report();
 select parent_id into strict t from library_nodes where id=a.topic;
 insert into concept_placements(library_node_id,concept_id) values(t,a.cid);
 select jsonb_agg(v) into report from jsonb_array_elements(admin_concept_quality()) v where v->>'id'=a.cid::text;
 perform pg_temp.prove(jsonb_array_length(report)=1 and jsonb_array_length(report->0->'placements')=2
   and report->0->'sample'=original,'canonical shared cohort');
 -- Learner 1 already has both modes. Add nine more mixed participants.
 for i in 11..19 loop
   update study_sessions set cram_mode=true where id=(select sid from learners where n=i);
   perform pg_temp.respond(i,'hard');
 end loop;
 perform pg_temp.prove((pg_temp.report()#>>'{modes,cram}')::int=11,'Cram response attribution');
end $$;

-- Personal learning uses its own submission path.
do $$ declare a learners; card uuid; before_id uuid; offer jsonb;
begin
 select * into a from learners where n=26;
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 insert into personal_cards(owner_id,question,answer,library_id,library_node_id)
 values(a.u,'Synthetic test','Answer',a.lib,a.topic) returning id into card;
 perform record_personal_study_attempt(a.sid,a.d,card,null,'easy',gen_random_uuid());
 perform pg_temp.prove(not exists(select from concept_mastery_measurements where user_id=a.u)
 and not exists(select from concept_mastery_attempt_evidence where user_id=a.u),'personal excluded');

 select * into a from learners where n=27;
 perform pg_temp.respond(27,'forgot');
 perform pg_temp.respond(27,'forgot');
 perform pg_temp.respond(27,'average');
 perform pg_temp.respond(28,'average');
 perform pg_temp.prove((select count(distinct mastery_estimate)=2 from user_concept_mastery
 where user_id in (select u from learners where n in (27,28)) and concept_id=a.cid),'different histories');
 perform pg_temp.prove((select sum(evidence_count)=3 from user_concept_testing_angle_state
 where user_id=a.u and concept_id=a.cid),'testing angle evidence');
 perform pg_temp.respond(27,'forgot');
 offer:=select_next_study_question_hardened(a.sid,true);
 perform pg_temp.prove((offer->>'concept_id')::uuid=a.cid and
 jsonb_path_exists(offer,'$.**.repeated_lapse_concern ? (@ > 0)'),'retained lapse concern '||offer::text);
 select current_version_id into strict before_id from questions where id=a.qid;
 perform set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
 update questions set status='archived' where id=a.qid;
 perform pg_temp.prove((select count(*)=4 and bool_and(question_version_id=before_id)
  from concept_mastery_attempt_evidence where user_id=a.u),'archived attribution');
end $$;

-- Retired Editor is not a grantable role. Check both the installed gate and
-- that a legacy role claim cannot confer any authority.
do $$ declare a learners; begin
 select * into a from learners where n=29;
 begin
  update user_roles set role='editor' where user_id=a.u;
  raise exception 'Editor grant succeeded';
 exception when insufficient_privilege then null; end;
 perform pg_temp.prove((select prosrc like '%ur.role = ''admin''%' and prosrc not like '%editor%'
   from pg_proc where oid='public.is_admin()'::regprocedure),'admin-only membership');
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a.u,'role','authenticated','app_metadata',jsonb_build_object('role','editor'))::text,true);
 begin perform admin_concept_quality(); raise exception 'Editor claim allowed';
 exception when insufficient_privilege then null; end;
end $$;
