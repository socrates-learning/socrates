-- Append to the accepted S11 SQL fixture through its Card approval (line 79).
-- Disposable local accounts only. Always roll the complete transaction back.
 declare
  kinds text[]:=array['Card','Add source','Correct citation','Outdated reference','Supporting evidence','All'];
  kind_name text; key jsonb; retry_id uuid; card_id uuid:=(pending->>'id')::uuid;
 begin
  insert into packages.pilot values(learner,'Synthetic integration contributor'),(admin_id,'Synthetic reviewer');
  insert into packages.libraries values(lib) on conflict do nothing;
  foreach kind_name in array kinds loop
   perform package_pilot('create',jsonb_build_object('name','Synthetic check: '||kind_name,
    'description','Synthetic','terms','Synthetic','libraries',array[lib]));
   select jsonb_build_object('package',package,'version',1,'kind',kind_name,'threshold',1)
    into strict key from packages.live where name='Synthetic check: '||kind_name;
   perform package_pilot('rule',key);
  end loop;
  select package into strict retry_id from packages.live where name='Synthetic check: Card';
  assert not exists(select from packages.awards where member=learner);
  -- Simulate a failure after the award write. No partial credit may survive.
  create function pg_temp.fail_grant() returns trigger language plpgsql as $f$
  begin
   if exists(select from packages.live where package=new.package and name='Synthetic check: Card')
   then raise exception 'Synthetic grant failure'; end if;
   return new;
  end $f$;
  create trigger test_failure before insert on packages.grants for each row execute function pg_temp.fail_grant();
  perform community_pilot('review',pending||msg||'{"state":"Accepted"}');
  assert exists(select from community.current_outcomes where contribution=card_id and state='Integrated');
  assert exists(select from packages.pending where package=retry_id and item=card_id);
  assert not exists(select from packages.awards where package=retry_id);
  assert exists(select from packages.awards a join packages.live l using(package)
    where a.item=card_id and l.name='Synthetic check: All');
  drop trigger test_failure on packages.grants;
  key:=jsonb_build_object('package',retry_id,'version',1,'rule',1);
  perform package_pilot('rule',key||'{"kind":"Add source","threshold":10}');
  perform package_pilot('collect',key||'{"rule":2}');
  perform package_pilot('collect',key||'{"rule":2}');
  assert (select count(*) from packages.awards where package=retry_id and rule=1)=1;
  assert (select count(*) from packages.grants where package=retry_id and rule=1)=1;
  assert not exists(select from packages.pending where member=learner);
  foreach kind_name in array kinds[2:5] loop
   perform set_config('request.jwt.claim.sub',learner::text,true);
   work:=msg||jsonb_build_object('batch',jsonb_build_array(jsonb_build_object('kind',kind_name,
      'prompt','Synthetic source '||kind_name,'answer','Demo evidence '||kind_name,'citation','Demo author '||kind_name,'library',lib)),
      'consent','private-submission-v1');
   perform community_pilot('submit',work);
   perform set_config('request.jwt.claim.sub',admin_id::text,true);
   select value into strict pending from jsonb_array_elements(community_pilot('view')->'items')
    where value->>'prompt'='Synthetic source '||kind_name;
   perform community_pilot('review',pending||'{"action":"Accepted","confirmed":true}');
   assert not exists(select from packages.awards where item=(pending->>'id')::uuid);
   perform community_pilot('review',pending||msg||'{"state":"Accepted"}');
   assert (select count(*) from packages.awards a join packages.live l using(package)
     where a.item=(pending->>'id')::uuid and l.name in ('Synthetic check: '||kind_name,'Synthetic check: All'))=2;
  end loop;
  assert not exists(select from packages.pending where member=learner);
  assert not exists(select from packages.awards a join packages.live l using(package) join community.items i on i.id=a.item
    where a.member=learner and l.kind<>'All' and a.rule=l.revision and l.kind<>i.kind);
  assert not exists(select from packages.history where member=learner and action='Qualified' group by item,package having count(*)>1);
  assert not exists(select from packages.history where member=learner and action='Granted' group by package having count(*)>1);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  assert not exists(select from jsonb_array_elements(package_pilot()->'history') h where h->>'name' is null);
  assert pg_temp.learning_digest()=before_data;
  raise notice 'All five types, All, automatic awards, failure isolation, rule-pinned retry and history passed';
 end;
end $$;
