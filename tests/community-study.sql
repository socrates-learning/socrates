create function pg_temp.learning_digest() returns text language plpgsql as $fn$
declare t text; d text; result text:='';
begin
 foreach t in array array['public.study_sessions','public.review_attempts','public.personal_review_attempts',
 'public.user_concept_mastery','public.concept_mastery_measurements','public.concept_mastery_attempt_evidence',
 'public.study_goals','public.study_decks','peer_stats.exposure','peer_stats.observation'] loop
 execute format('select md5(coalesce(string_agg(md5(to_jsonb(x)::text),'''' order by md5(to_jsonb(x)::text)),'''')) from %s x',t) into d;
 result:=result||d;
 end loop;
 return result;
end $fn$;
-- Run only on the isolated S9 demonstration fixture in a transaction.
do $$
declare
 lib uuid; node uuid; learner uuid; peer uuid; admin_id uuid; card uuid;
 x jsonb; pending jsonb; target jsonb; work jsonb; msg jsonb; r jsonb; cnt int; before_data text; d uuid; sess uuid; arg jsonb; offer jsonb; step int; pick jsonb; digest text;
begin
 if exists(select from auth.users where email not like '%@example.invalid' or email is null) then raise exception 'Synthetic only';end if;
 select l.id,n.id into strict lib,node from libraries l join library_nodes n on n.library_id=l.id
 where l.name='S5 Demonstration' and n.name='Solar system';
 select user_id into strict admin_id from user_roles join user_libraries using(user_id) where role='admin' and library_id=lib and user_id in (select id from auth.users where email_confirmed_at is not null) and user_id not in (select member from community.pilot) limit 1;
 select user_id into strict learner from user_roles join user_libraries using(user_id) where role='learner' and library_id=lib and user_id in (select id from auth.users where email_confirmed_at is not null) and user_id not in (select member from community.pilot) limit 1;
 select user_id into strict peer from user_roles join user_libraries using(user_id) where role='learner' and library_id=lib and user_id in (select id from auth.users where email_confirmed_at is not null) and user_id not in (select member from community.pilot) and user_id<>learner limit 1;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 -- Isolated synthetic learner, no pre-existing sessions.
 peer:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(peer,peer||'@example.invalid',now());
 insert into user_roles(user_id,role) values(peer,'learner');
 insert into user_libraries(user_id,library_id,is_primary,assigned_by) values(peer,lib,true,admin_id);
 perform set_config('request.jwt.claim.sub',peer::text,true);
 insert into study_decks(user_id,library_id,name,is_active,cram_mode) values(peer,lib,'Community test',true,false) returning id into d;
 insert into user_study_node_selections(user_id,library_id,node_id,deck_id) values(peer,lib,node,d);
 arg:=jsonb_build_object('deck',d);
 select pg_temp.learning_digest() into before_data;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 begin perform community_pilot('view');raise exception 'unexpected access';exception when insufficient_privilege then null;end;
 insert into community.pilot(member,library) values(learner,lib),(peer,lib),(admin_id,lib);
 insert into personal_cards(owner_id,library_id,library_node_id,question,answer,source_reference)
 values(learner,lib,node,'How many planets orbit the Sun?','Eight','Private reference') returning id into card;
 x:=community_pilot('view','{"mode":"creator"}');
 select value into strict x from jsonb_array_elements(x->'cards') where value->>'id'=card::text;
 x:=x||'{"kind":"Card","citation":""}';
 work:=jsonb_build_object('batch',jsonb_build_array(x));
 begin perform community_pilot('submit',work);raise exception 'unexpected access';exception when others then if sqlerrm<>'Confirm the submitted copies' then raise;end if;end;
 work:=work||'{"consent":"private-submission-v1"}';
 perform set_config('request.jwt.claim.sub',peer::text,true);
 begin perform community_pilot('submit',work);raise exception 'unexpected access';exception when others then if sqlerrm not like 'Card unavailable%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform community_pilot('submit',work);
 begin perform community_pilot('submit',work);raise exception 'duplicate';exception when others then if sqlerrm not like 'This contribution%' then raise;end if;end;
 select value into strict pending from jsonb_array_elements(community_pilot('view',jsonb_build_object('id',pending->>'id'))->'items') where value->>'prompt'=x->>'prompt';
 assert pending->>'state'='Submitted';
 begin perform community_pilot('review',pending||'{"action":"Trial","confirmed":true}');raise exception 'self approved';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',peer::text,true);
 offer:=community_pilot('offer',arg);
 assert offer->>'prompt'=x->>'prompt';
 begin perform community_pilot('rate',arg||offer||'{"action":"easy"}');raise exception 'learning label';exception when invalid_parameter_value then null;end;
 perform community_pilot('rate',arg||offer||'{"action":"Clear"}');
 assert community_pilot('offer',arg) is null;
 begin perform community_pilot('rate',arg||offer||'{"action":"Clear"}');raise exception 'duplicate';exception when others then if sqlerrm not like 'This Card%' then raise;end if;end;
 assert community_pilot('view')->'participation'->>'agreement' is null;
 assert pg_temp.learning_digest()=before_data;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 assert community_pilot('queue','{"sort":"Ranking","category":"Clear"}')->'rows'->0->>'up'='1';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform community_pilot('review',pending||'{"action":"Changes requested","feedback":"Please clarify."}');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 assert community_pilot('view')->'items'->0->'events'->1->>'feedback'='Please clarify.';
 perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','"8 planets"'));
 select value into strict pending from jsonb_array_elements(community_pilot('view',jsonb_build_object('id',pending->>'id'))->'items') where value->>'prompt'=x->>'prompt';
 assert (pending->>'revision')::int=2;
 assert (select answer from personal_cards where id=card)='Eight';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform set_config('request.jwt.claim.sub',peer::text,true);
 msg:=community_pilot('offer',arg);
 assert msg->>'answer'='8 planets' and msg::text not like '%'||learner::text||'%' and msg::text not like '%Private reference%' and not msg?'card';
 perform community_pilot('rate',arg||msg||'{"action":"Confusing","feedback":"Explain units"}');
 assert community_pilot('offer',arg) is null;
 assert pg_temp.learning_digest()=before_data;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select value into strict pending from jsonb_array_elements(community_pilot('view',jsonb_build_object('id',pending->>'id'))->'items') where value->>'prompt'=x->>'prompt';
 assert pending->'ratings'->0->>'comment'='Explain units';
 perform community_pilot('review',pending||'{"action":"Accepted","confirmed":true}');
 -- An accepted Card can be suspended, corrected and reviewed again without
 -- duplicate eligibility. Neither the old approval nor old votes carry over.
 perform community_pilot('review',pending||'{"action":"Suspended","state":"Accepted","feedback":"Check answer."}');
 perform community_pilot('review',pending||'{"action":"Changes requested","state":"Suspended","feedback":"Spell out number."}');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','"Eight planets"'));
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select value into strict pending from jsonb_array_elements(community_pilot('view',jsonb_build_object('id',pending->>'id'))->'items') where value->>'prompt'=x->>'prompt';
 assert pending->>'state'='Submitted' and pending->>'ratings' is null and pending->>'revision'='3';
 assert jsonb_array_length(pending->'totals')=2;
 -- Voluntary revision must invalidate a still-open offer, with no moderation gate.
 perform set_config('request.jwt.claim.sub',peer::text,true);
 offer:=community_pilot('offer',arg);
 perform set_config('request.jwt.claim.sub',learner::text,true);
 begin
   perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','" Eight planets "'));
   raise exception 'Unchanged revision accepted';
 exception when others then if sqlerrm not like 'Make a correction%' then raise;end if;end;
 perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','"There are eight planets."'));
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'=x->>'prompt';
 assert pending->>'revision'='4' and jsonb_array_length(pending->'totals')=2;
 assert not exists(select from packages.awards where item=(pending->>'id')::uuid);
 perform set_config('request.jwt.claim.sub',peer::text,true);
 begin perform community_pilot('rate',arg||offer||'{"action":"Clear"}');raise exception 'Stale rating accepted';
 exception when others then if sqlerrm not like 'This revision%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',peer::text,true);
 update study_decks set cram_mode=true where id=d;
 begin perform community_pilot('offer',arg);raise exception 'Cram bypass';exception when no_data_found then null;end;
 sess:=start_study_session(d,50);
 update study_decks set cram_mode=false where id=d;
 begin perform community_pilot('offer',arg||jsonb_build_object('session',sess));raise exception 'resumed Cram';exception when insufficient_privilege then null;end;
 begin perform community_pilot('offer',arg);raise exception 'Cram only';exception when insufficient_privilege then null;end;
 perform end_study_session(sess);
 sess:=start_study_session(d,50);
 arg:=arg||jsonb_build_object('session',sess);
 for step in 1..9 loop
   assert community_pilot('offer',arg) is null;
   pick:=select_next_study_question_hardened(sess,true);
   perform record_study_session_attempt(sess,(pick->>'question_id')::uuid,(pick->>'concept_id')::uuid,'easy',gen_random_uuid());
 end loop;
 digest:=pg_temp.learning_digest();
 pick:=select_next_study_question_hardened(sess,true);
 msg:=community_pilot('offer',arg);
 assert msg->>'revision'='4';
 assert community_pilot('offer',arg) is null;
 perform community_pilot('rate',arg||msg||'{"action":"Skip"}');
 assert pg_temp.learning_digest()=digest;
 assert pick=select_next_study_question_hardened(sess,true);
 perform end_study_session(sess);
 before_data:=pg_temp.learning_digest();
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform community_pilot('review',pending||'{"action":"Accepted","confirmed":true}');
 assert (select count(*) from community.current_outcomes where contribution=(pending->>'id')::uuid)=1;
 target:=community_pilot('view','{"mode":"creator"}')->'concepts'->0;
 assert target is not null;
 msg:=jsonb_build_object('concept',target->'id','version',target->'version','action','Integrated','confirmed',true);
 perform community_pilot('review',pending||msg||'{"state":"Accepted"}');
 assert exists(select from community.events e join question_versions q on q.id=e.official_version where e.item=(pending->>'id')::uuid and q.prompt=x->>'prompt');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 work:=msg||jsonb_build_object('batch',jsonb_build_array(jsonb_build_object('kind','Add source','prompt','Solar atlas','answer','Chapter one','citation','Demo author','library',lib)),'consent','private-submission-v1');
 perform community_pilot('submit',work);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select to_jsonb(i) into strict pending from community.items i where i.owner_id=learner and i.kind='Add source';
 perform community_pilot('review',pending||'{"action":"Accepted","confirmed":true}');
 perform community_pilot('review',pending||msg||'{"state":"Accepted"}');
 assert exists(select from community.events e join content_source_notes n on n.id=e.official_id where n.source_id=e.source_id);
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform community_pilot('submit',jsonb_set(work,'{batch,0,kind}','"Supporting evidence"'));
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'='Solar atlas' and value->>'kind'='Supporting evidence';
 perform community_pilot('withdraw',pending);
 assert exists(select from community.items where state='Withdrawn');
 assert pg_temp.learning_digest()=before_data, 'Unexpected learning state mutation';
 assert not has_function_privilege('anon','public.community_pilot(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','community.versions','select');
 perform set_config('request.jwt.claim.sub',peer::text,true);
 perform public.begin_account_deletion(peer,repeat('a',64));
 assert not exists(select from community.ratings where reviewer=peer);
 assert not exists(select from community.pilot where member=peer);
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform public.begin_account_deletion(learner,repeat('b',64));
 assert not exists(select from community.items where owner_id=learner);
 assert not exists(select from community.events where actor=learner);
 assert not exists(select from community.versions where prompt=x->>'prompt');
 raise notice 'Community pilot passed';
end $$;

