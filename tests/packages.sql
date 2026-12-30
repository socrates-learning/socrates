-- Inside a rollback-only S11 synthetic transaction after the two official integrations.
do $test$
declare
 a uuid; l uuid; peer uuid; base uuid; extra uuid; item_id uuid;
 key1 jsonb; key2 jsonb; before_data text; response jsonb; snapshot jsonb;
begin
 assert current_setting('plpgsql.check_asserts')='on';
 assert not has_schema_privilege('authenticated','packages','usage');
 assert not has_function_privilege('anon','public.package_pilot(text,jsonb)','execute');
 select pg_temp.learning_digest() into before_data;
 select i.owner_id,e.actor,i.library,i.id into strict l,a,base,item_id
 from community.items i join community.events e on i.id=e.item and e.outcome='Integrated'
 where i.kind='Add source' and not exists(select from packages.pilot p where p.member=i.owner_id);
 select user_id into strict peer from user_roles where role='learner' and user_id<>l and user_id not in (select member from packages.pilot) limit 1;
 select id into strict extra from libraries where status='active' and id<>base and id not in (select library_id from user_libraries where user_id=l) limit 1;
 insert into packages.libraries values(base),(extra) on conflict do nothing;
 perform set_config('request.jwt.claim.sub',l::text,true);
 begin perform package_pilot();raise exception 'unenrolled';exception when insufficient_privilege then null;end;
 insert into packages.pilot values(a,'Synthetic approver'),(l,'Synthetic owner'),(peer,'Synthetic peer');
 begin perform package_pilot('grant');raise exception 'learner grant';exception when insufficient_privilege then null;end;
 assert not m112_library_access(extra);
 set local role authenticated;
 assert not exists(select from libraries where id=extra);
 assert not exists(select from library_nodes where library_id=extra);
 assert exists(select from questions);
 reset role;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin perform package_pilot('create','{"topics":[]}');raise exception 'topic';exception when invalid_parameter_value then null;end;
 response:=package_pilot('create',jsonb_build_object('libraries',array[base,extra],'name','Synthetic bundle','description','Test','terms','Synthetic'));
 select jsonb_build_object('package',package,'version',version,'member',l) into strict key1 from packages.live where name='Synthetic bundle';
 perform package_pilot('grant',key1);
 perform package_pilot('create',jsonb_build_object('libraries',array[extra],'name','Synthetic other','description','Test','terms','Synthetic'));
 select jsonb_build_object('package',package,'version',version,'member',l) into strict key2 from packages.live where name='Synthetic other';
 perform package_pilot('grant',key2);
 perform package_pilot('remove',key1);
 assert exists(select from user_libraries where user_id=l and library_id=extra);
 perform package_pilot('remove',key2);
 assert not exists(select from user_libraries where user_id=l and library_id=extra);
 assert exists(select from user_libraries where user_id=l and library_id=base);
 perform package_pilot('rule',key1||'{"kind":"Card","threshold":3}');
 key1:=key1||'{"rule":1}';
 perform package_pilot('collect',key1);
 assert (select count(*) from packages.awards where member=l)=1;
 perform package_pilot('rule',key1||'{"kind":"All","threshold":2}');
 key1:=key1||'{"rule":2}';
 perform package_pilot('collect',key1);
 perform package_pilot('collect',key1);
 assert (select count(*) from packages.awards where member=l)=2;
 assert (select count(*) from packages.history where member=l and source='Earned')=1;
 perform package_pilot('grant',key1);
 perform package_pilot('remove',key1);
 perform package_pilot('reverse',key1||jsonb_build_object('item',item_id));
 assert (select count(*) from packages.awards where member=l and valid)=1;
 assert exists(select from packages.grants where member=l and source='Earned' and active);
 perform package_pilot('reinstate',key1||jsonb_build_object('item',item_id));
 perform package_pilot('collect',key1);
 assert (select count(*) from packages.history where member=l and source='Earned')=1;
 perform package_pilot('edition',key1||jsonb_build_object('libraries',array[base],'name','Synthetic revision','description','Updated','terms','Test'));
 perform package_pilot('retire',key1||'{"version":2}');
 perform set_config('request.jwt.claim.sub',l::text,true);
 assert m112_library_access(extra);
 set local role authenticated;
 assert exists(select from libraries where id=extra);
 reset role;
 assert package_pilot()->'grants'->0->>'name'='Synthetic bundle';
 perform set_config('request.jwt.claim.sub',peer::text,true);
 snapshot:=package_pilot();
 assert snapshot->>'people' is null and snapshot->>'awards' is null and snapshot->>'grants' is null and snapshot->>'history' is null;
 assert position(l::text in snapshot::text)=0;
 assert pg_temp.learning_digest()=before_data;
 perform set_config('request.jwt.claim.sub',l::text,true);
 perform public.begin_account_deletion(l,repeat('c',64));
 assert not exists(select from packages.history where member=l or actor=l);
 assert not exists(select from packages.grants where member=l);
 assert not exists(select from packages.projected where member=l);
 assert not exists(select from packages.awards where member=l);
 assert exists(select from packages.pilot where member=peer);
 raise notice 'S12 authorization, entitlement, credit, privacy and history assertions passed';
end $test$;

-- Remove only the test peer's access, inside a rolled-back fixture. Check
-- the actual authenticated role, including already known Deck and Library IDs.
do $scope$
declare
 m uuid; b uuid; d uuid; attempt text; rejected boolean; count_checks int:=0;
begin
 select p.member,p.library into strict m,b from packages.pilot p0 join community.pilot p using(member)
 where p0.alias='Synthetic peer';
 select id into d from study_decks where user_id=m and library_id=b and is_active limit 1;
 if d is null then
   insert into study_decks(user_id,library_id,name,is_active,cram_mode) values(m,b,'Synthetic',true,false) returning id into d;
 end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 delete from user_libraries where user_id=m;
 set local role authenticated;
 assert not exists(select from libraries);
 assert not exists(select from library_nodes);
 assert not exists(select from concepts);
 assert not exists(select from questions);
 assert not exists(select from question_options);
 assert not exists(select from question_accepted_answers);
 assert not exists(select from sources);
 assert not exists(select from articles);
 assert not exists(select from article_versions);
 assert not exists(select from resolve_study_candidates(d));
 assert not exists(select from resolve_study_deck(d));
 assert not m112_library_access(b);
 foreach attempt in array array['get_library_learner_progress($1)','get_existing_home_study_bootstrap($1)',
   'get_home_study_bootstrap($1,$2)','get_or_create_active_study_deck($1)','get_study_advisor($1)',
   'get_study_goals($1)','study_comparisons($1)','get_official_topic_graph($1)','start_study_session($2,50)'] loop
  rejected:=false;
  begin
   execute 'select public.'||attempt using b,d;
  exception when insufficient_privilege or raise_exception then
   rejected:=true;
   raise notice 'Denied % (%) %',attempt,sqlstate,sqlerrm;
  end;
  assert rejected,attempt;
  count_checks:=count_checks+1;
 end loop;
 reset role;
 raise notice 'Direct reads and % Library operations denied',count_checks;
end $scope$;
