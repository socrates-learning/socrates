-- Isolated, rollback-only test. Requires the enrolled S9 synthetic clone with twelve unevaluated Cards in Solar system.
begin;set local plpgsql.check_asserts=on;
do $$
declare a uuid; l uuid; u uuid; t uuid; d uuid; turn jsonb; k int; j int; student uuid;
begin
 assert (select bool_and(email like '%@example.invalid' and email is not null) from auth.users);
 select n.library_id,n.id into strict l,t from library_nodes n join libraries b on b.id=n.library_id where b.name='S5 Demonstration' and n.name='Solar system';
 -- Isolate the previously unrated pool for this transaction only.
 update community.items i set state='Suspended' where i.library=l and i.state in ('Submitted','Trial') and exists(select from community.ratings r where r.item=i.id);
 select user_id into strict a from user_roles where role='admin' limit 1;
 for k in 1..6 loop
   u:=gen_random_uuid();
   if k=1 then student:=u;end if;
   perform set_config('request.jwt.claim.sub',a::text,true);
   insert into auth.users(id,email,email_confirmed_at) values(u,u||'@example.invalid',now());
   insert into user_roles(user_id,role) values(u,'learner');
   insert into user_libraries(user_id,library_id,is_primary,assigned_by) values(u,l,true,a);
   insert into community.pilot(member,library) values(u,l);
   perform set_config('request.jwt.claim.sub',u::text,true);
   insert into study_decks(user_id,library_id,name,is_active,cram_mode) values(u,l,'Peer test',true,false) returning id into d;
   insert into user_study_node_selections(user_id,library_id,node_id,deck_id) values(u,l,t,d);
   for j in 1..12 loop
     turn:=community_pilot('offer',jsonb_build_object('deck',d));
     assert turn is not null;
     perform community_pilot('rate',turn||jsonb_build_object('deck',d,'action',case when k=1 and j%3=0 then 'Incomplete' when j%2=0 then 'Clear' else 'Helpful' end));
   end loop;
   if k<6 then assert community.participation(student)->>'agreement' is null;end if;
   raise notice 'After % reviewers %',k,community.participation(student);
 end loop;
 assert (community.participation(student)->>'agreement')::int=67;
 assert (community.participation(student)->>'compared')::int=12;
 assert not exists(select from packages.awards where member=student);
end $$;
rollback;
