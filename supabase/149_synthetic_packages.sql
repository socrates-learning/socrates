-- 149 • Private Library packages. No purchases or enrollment API.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $$ begin
 if to_regclass('peer_stats.exposure') is null or to_regclass('community.items') is null
 or to_regclass('community.current_outcomes') is null then raise exception 'Requires S9 and Community 148'; end if;
end $$;
create schema packages;
revoke all on schema packages from public,anon,authenticated,service_role;
create table packages.pilot (
 member uuid primary key references auth.users on delete cascade,
 alias text unique not null check(length(alias) between 1 and 60)
);
create table packages.libraries (library uuid primary key references public.libraries);
create table packages.catalog (
 id uuid primary key default gen_random_uuid(),
 retired boolean not null default false
);
create table packages.editions (
 package uuid references packages.catalog, version int check(version>0),
 name text not null check(length(btrim(name)) between 1 and 80),
 description text not null check(length(btrim(description)) between 1 and 500),
 terms text not null check(length(btrim(terms)) between 1 and 300),
 primary key(package,version)
);
create table packages.coverage (
 package uuid, version int, library uuid references packages.libraries,
 primary key(package,version,library), foreign key(package,version) references packages.editions
);
create table packages.rules (
 package uuid references packages.catalog, revision int check(revision>0),
 threshold int not null check(threshold>0),
 kind text not null check(kind in ('All','Card','Add source','Correct citation','Supporting evidence','Outdated reference')),
 qualifying text not null default 'Integrated' check(qualifying='Integrated'),
 model text not null default 'cumulative' check(model='cumulative'),
 primary key(package,revision)
);
create table packages.grants (
 id uuid primary key default gen_random_uuid(),
 member uuid not null references packages.pilot on delete cascade,
 package uuid not null, version int not null,
 source text not null check(source in ('Administrator','Earned','Purchase') and source<>'Purchase'),
 rule int, active boolean not null default true,
 check ((source='Earned')=(rule is not null)),
 foreign key(package,version) references packages.editions,
 foreign key(package,rule) references packages.rules,
 unique(member,package,source)
);
-- Only memberships inserted by the projector are removable. A later independent
-- assignment, including an administrator's primary selection, takes ownership.
create table packages.projected (
 member uuid, library uuid, primary key(member,library),
 foreign key(member,library) references public.user_libraries on delete cascade
);
create function packages.adopt() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from packages.projected where member=new.user_id and library=new.library_id;
 return new;
end $$;
create trigger package_assignment after update of assigned_by,is_primary on public.user_libraries
 for each row execute function packages.adopt();

create table packages.awards (
 member uuid references packages.pilot on delete cascade,
 package uuid, rule int not null, item uuid, event bigint not null,
 valid boolean not null default true, primary key(package,item),
 unique(package,event), foreign key(package,rule) references packages.rules
);
create table packages.history (
 id bigint generated always as identity primary key,
 actor uuid references auth.users on delete set null,
 member uuid references packages.pilot on delete cascade,
 package uuid references packages.catalog, version int, rule int,
 action text not null, item uuid, source text, recorded timestamptz not null default now()
);
create function packages.depart() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state<>'active' then
  delete from packages.pilot where member=new.user_id;
  delete from packages.projected where member=new.user_id;
  update packages.history set actor=null where actor=new.user_id;
 end if;
 return new;
end $$;
create trigger package_depart after update of state on public.account_deletion_state
 for each row execute function packages.depart();

create view packages.live as
 select distinct on (e.package) e.*,c.retired,r.revision,r.threshold,r.kind
 from packages.editions e join packages.catalog c on c.id=e.package
 left join packages.rules r on r.package=e.package
 order by e.package,e.version desc,r.revision desc;
create view packages.people as
 select p.member,p.alias,r.role from packages.pilot p
 join auth.users a on a.id=p.member and a.email_confirmed_at is not null
 and a.deleted_at is null and not coalesce(a.is_anonymous,false)
 and (a.banned_until is null or a.banned_until<=now())
 join public.account_deletion_state d on d.user_id=p.member and d.state='active'
 join public.user_roles r on r.user_id=p.member and r.role in ('learner','admin');
create view packages.effective as
 select distinct g.member,c.library from packages.grants g join packages.coverage c using(package,version) where g.active;

create function packages.project(m uuid) returns void language plpgsql set search_path='' as $$
begin
 with added as (
  insert into public.user_libraries(user_id,library_id,is_primary)
  select member,library,false from packages.effective where member=m order by library
  on conflict do nothing returning user_id,library_id
 ) insert into packages.projected select * from added;
 if exists(select from packages.projected p join public.study_sessions s on s.user_id=p.member and s.library_id=p.library
    where p.member=m and s.ended_at is null and not exists(select from packages.effective e where e.member=m and e.library=p.library))
 then raise exception 'End the active session before removing the last grant';end if;
 delete from public.user_libraries x using packages.projected p
 where p.member=m and x.user_id=m and x.library_id=p.library and not x.is_primary and x.assigned_by is null
 and not exists(select from packages.effective e where e.member=m and e.library=p.library);
end $$;

-- Only a verified integration event can enter the ledger. No client-supplied
-- owner, point count, event or verdict. S9 without S11 remains usable.
-- Save the exact qualifying edition and rule if processing needs a retry.
create table packages.pending (
 package uuid, version int not null, rule int not null, item uuid,
 member uuid not null references packages.pilot on delete cascade,
 primary key(package,item),
 foreign key(package,version) references packages.editions,
 foreign key(package,rule) references packages.rules
);

create function packages.apply_rule(k uuid,u uuid,v int,n int,target uuid,owner_id uuid)
returns void language plpgsql set search_path='' as $$
declare r packages.rules; m uuid;
begin
 select * into strict r from packages.rules where package=k and revision=n;
 perform 1 from packages.pilot p join packages.people pp using(member)
 where pp.role='learner' and ($6 is null or p.member=$6) order by p.member for update of p;
 with added as (
  insert into packages.awards(member,package,rule,item,event)
  select i.owner_id,k,r.revision,i.id,e.id from community.current_outcomes o
  join community.items i on i.id=o.contribution
  join community.events e on e.item=i.id and e.revision=o.revision and e.outcome=o.state
  join packages.people p on p.member=i.owner_id and p.role='learner'
  where o.state=r.qualifying and (r.kind='All' or r.kind=o.kind)
  and ($5 is null or (i.id=$5 and i.owner_id=$6))
  and e.actor<>i.owner_id and (e.official_version is not null or e.source_id is not null)
  and community.allowed(i.owner_id,i.library)
  on conflict do nothing returning member,item
 ) insert into packages.history(actor,member,package,version,rule,action,item)
 select u,member,k,v,r.revision,'Qualified',item from added;
 if target is not null and not exists(select from packages.awards a where a.package=k and a.item=$5 and a.member=$6)
 then raise exception 'Integration not eligible for recognition'; end if;
 for m in
  with earned as (
   insert into packages.grants(member,package,version,source,rule)
   select a.member,k,v,'Earned',r.revision from packages.awards a
   join packages.people p on p.member=a.member and p.role='learner'
   where a.package=k and a.valid and ($6 is null or a.member=$6)
   group by a.member having count(*)>=r.threshold
   on conflict do nothing returning member
  ) insert into packages.history(actor,member,package,version,rule,action,source)
    select u,member,k,v,r.revision,'Granted','Earned' from earned returning member
 loop perform packages.project(m); end loop;
 delete from packages.pending p where p.package=k and p.item=$5;
end $$;

create function packages.collect(k uuid,u uuid) returns void language plpgsql set search_path='' as $$
declare r packages.live; job packages.pending;
begin
 select * into strict r from packages.live where package=k and not retired and threshold is not null;
 if to_regclass('community.current_outcomes') is null then raise exception 'Requires Community'; end if;
 for job in select * from packages.pending where package=k order by member,item loop
  perform packages.apply_rule(k,u,job.version,job.rule,job.item,job.member);
 end loop;
 perform packages.apply_rule(k,u,r.version,r.revision,null,null);
end $$;

-- S11 writes its integration event before the final item transition. Wait for both.
create function packages.recognize() returns trigger language plpgsql security definer set search_path='' as $$
declare r packages.live;
begin
 if not public.is_admin() or not exists(select from packages.people where member=new.owner_id and role='learner')
 then return new; end if;
 for r in select l.* from packages.catalog c join packages.live l on l.package=c.id
          where not l.retired and l.kind in ('All',new.kind) order by c.id for update of c loop
  insert into packages.pending(package,version,rule,item,member)
    values(r.package,r.version,r.revision,new.id,new.owner_id) on conflict do nothing;
  begin
   perform packages.apply_rule(r.package,auth.uid(),r.version,r.revision,new.id,new.owner_id);
  exception when others then
   -- The inner subtransaction rolls back all effects for this package.
   -- Keep the pending row and the authoritative official integration.
   raise warning 'Package recognition pending (%)',sqlstate;
  end;
 end loop;
 return new;
exception when others then
 -- Even without a queue entry the durable S11 event can be reconciled.
 raise warning 'Recognition requires reconciliation (%)',sqlstate;
 return new;
end $$;

create trigger package_integration after update of state on community.items
   for each row when (old.state='Accepted' and new.state='Integrated')
   execute function packages.recognize();

create function public.package_pilot(op text default 'view', data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); staff boolean; k uuid; m uuid; it uuid; r packages.live;
 v int; n int; action text; src text; libs uuid[]; result jsonb;
begin
 select role='admin' into staff from packages.people where member=u;
 if staff is null or (op<>'view' and (not staff or not public.is_admin())) then
  raise exception 'Package access denied' using errcode='42501';
 end if;
 if op<>'view' then
  perform public.m127_assert_writable(u);
  k:=(data->>'package')::uuid;
  m:=(data->>'member')::uuid;
  it:=(data->>'item')::uuid;
  if data ?| array['topic','topics','price','purchase'] then raise invalid_parameter_value;end if;
  if op='create' then
   insert into packages.catalog default values returning id into k;
  else
   perform 1 from packages.catalog where id=k for update;
   select * into strict r from packages.live where package=k;
   if r.version is distinct from (data->>'version')::int or r.revision is distinct from (data->>'rule')::int
   then raise exception 'Refresh package';end if;
   if r.retired and op not in ('remove','reverse','reinstate') then raise exception 'Retired';end if;
  end if;
  if op in ('create','edition') then
   v:=coalesce(r.version,0)+1;
   libs:=array(select distinct x::uuid from jsonb_array_elements_text(data->'libraries') t(x));
   if cardinality(libs)=0 or cardinality(libs)<>(select count(*) from packages.libraries l
      join public.libraries b on b.id=l.library where b.status='active' and l.library=any(libs))
   then raise exception 'Choose active, eligible Libraries';end if;
   insert into packages.editions values(k,v,btrim(data->>'name'),btrim(data->>'description'),btrim(data->>'terms'));
   insert into packages.coverage select k,v,unnest(libs);
   action:='Edition published';
  elsif op='rule' then
   n:=coalesce(r.revision,0)+1;
   insert into packages.rules(package,revision,threshold,kind) values(k,n,(data->>'threshold')::int,data->>'kind');
   action:='Rule published';
  elsif op='retire' then
   if exists(select from packages.pending where package=k) then
    raise exception 'Reconcile pending integrations before retirement';
   end if;
   update packages.catalog set retired=true where id=k;
   action:='Retired';
  elsif op='collect' then
   perform packages.collect(k,u);
  elsif op in ('grant','remove','reverse','reinstate') then
   perform 1 from packages.pilot where member=m for update;
   perform 1 from packages.people where member=m and role='learner';
   if not found then raise insufficient_privilege;end if;
   perform public.m127_assert_writable(m);
   if op in ('grant','remove') then
    src:='Administrator';
    if op='grant' then
     insert into packages.grants as g(member,package,version,source) values(m,k,r.version,src)
     on conflict(member,package,source) do update set active=true,version=excluded.version where not g.active
     returning version into v;
     action:='Granted';
    else
     update packages.grants set active=false where member=m and package=k and source=src and active returning version into v;
     action:='Removed';
    end if;
    if not found then raise exception 'Grant unchanged';end if;
    perform packages.project(m);
   else
    update packages.awards set valid=op='reinstate' where package=k and member=m and item=it and valid=(op='reverse')
     returning rule into n;
    if not found then raise exception 'Adjustment unavailable';end if;
    action:=case when op='reverse' then 'Reversed' else 'Reinstated' end;
   end if;
  else raise invalid_parameter_value;
  end if;
  if action is not null then
   insert into packages.history(actor,member,package,version,rule,action,item,source)
   values(u,case when op in ('grant','remove','reverse','reinstate') then m end,k,coalesce(v,r.version),coalesce(n,r.revision),
          action,case when op in ('reverse','reinstate') then it end,src);
  end if;
 end if;
 select jsonb_build_object(
  'admin',staff,'community',to_regclass('community.current_outcomes') is not null,
  'people',case when staff then (select jsonb_agg(jsonb_build_object('id',member,'name',alias) order by alias) from packages.people where role='learner') end,
  'libraries',(select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name) from public.libraries b
     where b.status='active' and ((staff and exists(select from packages.libraries l where l.library=b.id))
      or (not staff and exists(select from public.user_libraries ul where ul.library_id=b.id and ul.user_id=u)))),
  'catalog',(select jsonb_agg(to_jsonb(l)||jsonb_build_object(
    'libraries',(select jsonb_agg(c.library) from packages.coverage c where c.package=l.package and c.version=l.version),
    'coverage',(select string_agg(b.name,', ' order by b.name) from packages.coverage c join public.libraries b on b.id=c.library where c.package=l.package and c.version=l.version),
    'pending',case when staff then (select count(*) from packages.pending j where j.package=l.package) end,
    'earned',(select count(*) from packages.awards a where a.package=l.package and a.member=u and a.valid)
   ) order by l.name) from packages.live l where staff or not l.retired),
  'grants',(select jsonb_agg(to_jsonb(g)||jsonb_build_object('name',e.name,'terms',e.terms,'alias',p.alias,
    'coverage',(select string_agg(b.name,', ' order by b.name) from packages.coverage c join public.libraries b on b.id=c.library where c.package=g.package and c.version=g.version)))
   from packages.grants g join packages.editions e using(package,version) join packages.pilot p on p.member=g.member
   where g.active and (staff or g.member=u)),
  'awards',(select jsonb_agg(to_jsonb(a)||jsonb_build_object('alias',p.alias) order by a.event desc)
    from packages.awards a join packages.pilot p on p.member=a.member where staff or a.member=u),
  'history',(select jsonb_agg(to_jsonb(h) order by h.id desc) from (
    select t.id,t.package,ed.name,t.action,t.version,t.rule,t.source,t.recorded,p.alias,a.alias as reviewer
    from packages.history t
    left join lateral (select name from packages.editions e where e.package=t.package
      and (e.version=t.version or (t.version is null and exists(
        select from packages.history h where h.package=t.package and h.action='Edition published'
        and h.version=e.version and h.id<=t.id))) order by version desc limit 1) ed on true
    left join packages.pilot p on p.member=t.member left join packages.pilot a on a.member=t.actor
    where staff or t.member=u order by t.id desc limit 100) h)
 ) into result;
 return result;
end $$;
revoke all on all functions in schema packages from public,anon,authenticated,service_role;
revoke all on all tables in schema packages from public,anon,authenticated,service_role;
revoke all on function public.package_pilot(text,jsonb) from public,anon,service_role;
grant execute on function public.package_pilot(text,jsonb) to authenticated;
-- A permissive role-only SELECT policy may coexist with membership policies.
-- Intersect, never replace, existing publication and deletion checks.
create function packages.scoped() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.is_admin()
$$;
create function packages.authorized_concept(c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.concept_placements p join public.library_nodes n on n.id=p.library_node_id
    where p.concept_id=c and public.m112_library_access(n.library_id))
$$;
create function packages.authorized_article(a uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(bool_and(packages.authorized_concept(x.concept_id)),false)
 from public.article_concepts x where x.article_id=a
$$;
grant execute on function packages.scoped(),packages.authorized_concept(uuid),packages.authorized_article(uuid) to authenticated;
create policy package_library on public.libraries as restrictive for select to authenticated
 using (not (select packages.scoped()) or public.m112_library_access(id));
create policy package_concept on public.concepts as restrictive for select to authenticated
 using (not (select packages.scoped()) or packages.authorized_concept(id));
create policy package_placement on public.concept_placements as restrictive for select to authenticated
 using (not (select packages.scoped()) or exists(select from public.library_nodes n where n.id=library_node_id and public.m112_library_access(n.library_id)));
create policy package_related on public.concept_relationships as restrictive for select to authenticated
 using (not (select packages.scoped()) or (packages.authorized_concept(source_concept_id) and packages.authorized_concept(target_concept_id)));
create policy package_article on public.articles as restrictive for select to authenticated
 using (not (select packages.scoped()) or packages.authorized_article(id));
do $policies$
declare t text;
begin
 foreach t in array array['library_nodes','official_topic_locations','library_group_libraries'] loop
  execute format('create policy package_scope on public.%I as restrictive for select to authenticated using (not (select packages.scoped()) or public.m112_library_access(library_id))',t);
 end loop;
 foreach t in array array['questions','learn_sections','concept_distinctions','concept_tags','content_source_notes','article_concepts'] loop
  execute format('create policy package_scope on public.%I as restrictive for select to authenticated using (not (select packages.scoped()) or packages.authorized_concept(concept_id))',t);
 end loop;
 foreach t in array array['question_accepted_answers','question_options','question_tags','question_sources','question_additional_testing_angles'] loop
  execute format('create policy package_scope on public.%I as restrictive for select to authenticated using (not (select packages.scoped()) or exists(select from public.questions q where q.id=question_id))',t);
 end loop;
 foreach t in array array['article_versions','article_tags','article_sources','article_category_placements'] loop
  execute format('create policy package_scope on public.%I as restrictive for select to authenticated using (not (select packages.scoped()) or packages.authorized_article(article_id))',t);
 end loop;
end $policies$;
notify pgrst,'reload schema';
commit;
