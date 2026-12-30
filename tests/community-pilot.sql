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
 x jsonb; pending jsonb; target jsonb; work jsonb; msg jsonb; r jsonb; cnt int; before_data text;
begin
 if exists(select from auth.users where email not like '%@example.invalid' or email is null) then raise exception 'Synthetic only';end if;
 select l.id,n.id into strict lib,node from libraries l join library_nodes n on n.library_id=l.id
 where l.name='S5 Demonstration' and n.name='Solar system';
 select user_id into strict admin_id from user_roles join user_libraries using(user_id) where role='admin' and library_id=lib and user_id not in (select member from community.pilot) limit 1;
 select user_id into strict learner from user_roles join user_libraries using(user_id) where role='learner' and library_id=lib and user_id not in (select member from community.pilot) limit 1;
 select user_id into strict peer from user_roles join user_libraries using(user_id) where role='learner' and library_id=lib and user_id not in (select member from community.pilot) and user_id<>learner limit 1;
 select pg_temp.learning_digest() into before_data;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 begin perform community_pilot('view');raise exception 'unexpected access';exception when insufficient_privilege then null;end;
 insert into community.pilot values(learner,lib),(peer,lib),(admin_id,lib);
 insert into personal_cards(owner_id,library_id,library_node_id,question,answer,source_reference)
 values(learner,lib,node,'How many planets orbit the Sun?','Eight','Private reference') returning id into card;
 x:=community_pilot('view','{"mode":"creator"}');
 select value into strict x from jsonb_array_elements(x->'cards') where value->>'id'=card::text;
 x:=x||'{"kind":"Card","citation":""}';
 work:=jsonb_build_object('batch',jsonb_build_array(x));
 begin perform community_pilot('submit',work);raise exception 'unexpected access';exception when others then if sqlerrm<>'Explicit pilot confirmation required' then raise;end if;end;
 work:=work||'{"consent":"private-submission-v1"}';
 perform set_config('request.jwt.claim.sub',peer::text,true);
 begin perform community_pilot('submit',work);raise exception 'unexpected access';exception when others then if sqlerrm not like 'Card unavailable%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform community_pilot('submit',work);
 begin perform community_pilot('submit',work);raise exception 'duplicate';exception when others then if sqlerrm not like 'This contribution%' then raise;end if;end;
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'=x->>'prompt';
 assert pending->>'state'='Submitted';
 begin perform community_pilot('review',pending||'{"action":"Trial","confirmed":true}');raise exception 'self approved';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',peer::text,true);
 assert not exists(select from jsonb_array_elements(coalesce(nullif(community_pilot('view','{"mode":"trial"}')->'items','null'::jsonb),'[]'::jsonb)) where value->>'prompt'=x->>'prompt');
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform community_pilot('review',pending||'{"action":"Changes requested","feedback":"Please clarify."}');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 assert community_pilot('view')->'items'->0->'events'->1->>'feedback'='Please clarify.';
 perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','"8 planets"'));
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'=x->>'prompt';
 assert (pending->>'revision')::int=2;
 assert (select answer from personal_cards where id=card)='Eight';
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform community_pilot('review',pending||'{"action":"Trial","confirmed":true}');
 perform set_config('request.jwt.claim.sub',peer::text,true);
 select value into strict msg from jsonb_array_elements(coalesce(nullif(community_pilot('view','{"mode":"trial"}')->'items','null'::jsonb),'[]'::jsonb)) where value->>'prompt'=x->>'prompt';
 assert msg->>'answer'='8 planets' and msg::text not like '%'||learner::text||'%' and msg::text not like '%Private reference%' and not msg?'card';
 perform community_pilot('rate',msg||'{"action":"Needs improvement","reason":"Clarity","feedback":"Explain units"}');
 assert not exists(select from jsonb_array_elements(coalesce(nullif(community_pilot('view','{"mode":"trial"}')->'items','null'::jsonb),'[]'::jsonb)) where value->>'prompt'=x->>'prompt');
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'=x->>'prompt';
 assert pending->'ratings'->0->>'comment'='Explain units';
 perform community_pilot('review',pending||'{"action":"Accepted","confirmed":true}');
 -- An accepted Card can be suspended, corrected and reviewed again without
 -- duplicate eligibility. Neither the old approval nor old votes carry over.
 perform community_pilot('review',pending||'{"action":"Suspended","state":"Accepted","feedback":"Check answer."}');
 perform community_pilot('review',pending||'{"action":"Changes requested","state":"Suspended","feedback":"Spell out number."}');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform community_pilot('revise',pending||jsonb_set(work,'{batch,0,answer}','"Eight planets"'));
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'=x->>'prompt';
 assert pending->>'state'='Submitted' and pending->>'ratings' is null and pending->>'revision'='3';
 perform community_pilot('review',pending||'{"action":"Trial","confirmed":true}');
 perform community_pilot('review',pending||'{"state":"Trial","action":"Accepted","confirmed":true}');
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
 select value into strict pending from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt'='Solar atlas' and value->>'kind'='Add source';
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

