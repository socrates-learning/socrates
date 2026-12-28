-- Requires the S5 disposable solar-system fixture. Never run on a hosted DB.
do $$ begin
 if current_setting('socrates.synthetic',true) is distinct from 's6'
 or not exists(select from public.libraries where name='S5 Demonstration')
 or exists(select from auth.users where email is null or email not like '%@example.invalid')
 then raise exception 'Local synthetic S6 database required'; end if;
end $$;
create temporary table learners as
select n,md5('s6-user-'||n)::uuid u,md5('s6-deck-'||n)::uuid d,
 md5('s6-session-'||n)::uuid sid,l.id lib,t.id topic,c.id cid,q.id qid
 from generate_series(1,33)n cross join public.libraries l join public.library_nodes t on t.library_id=l.id
 join public.concept_placements p on p.library_node_id=t.id
 join public.concepts c on c.id=p.concept_id join public.questions q on q.concept_id=c.id
 where l.name='S5 Demonstration' and t.name='Solar system' and c.name='Mercury' and q.status='published';
do $$ begin if (select count(*) from learners)<>33 then raise exception 'Unexpected fixture'; end if; end $$;
select set_config('request.jwt.claim.sub',(select user_id::text from public.user_roles where role='admin' limit 1),true);
insert into auth.users(id,email) select u,'s6-fixture-'||n||'@example.invalid' from learners;
insert into public.user_roles(user_id,role) select u,'learner' from learners;
insert into public.user_libraries(user_id,library_id,is_primary,assigned_by) select u,lib,true,auth.uid() from learners;
insert into public.study_decks(id,user_id,library_id,name,is_active,cram_mode) select d,u,lib,'S6 synthetic',true,false from learners;
insert into public.user_study_node_selections(user_id,library_id,node_id,deck_id) select u,lib,topic,d from learners;
insert into public.study_sessions(id,user_id,library_id,study_deck_id,selection_snapshot)
 select sid,u,lib,d,jsonb_build_object('selected_node_ids',jsonb_build_array(topic)) from learners;
create function pg_temp.respond(i integer,r text,k uuid default gen_random_uuid()) returns jsonb language plpgsql as $$
declare a learners;
begin
 select * into strict a from learners where n=i;
 perform set_config('request.jwt.claim.sub',a.u::text,true);
 return public.record_study_session_attempt(a.sid,a.qid,a.cid,r,k);
end $$;
