-- Community evaluation is a separate, private activity. No learning writer is called.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='public.community_pilot(text,jsonb)'::regprocedure)
    is distinct from '6692916aed03be44fc560f4932162acc' or to_regclass('packages.awards') is null
 then raise exception 'Expected private Community 148 and Packages 149'; end if;
end $$;

-- These fields share the existing enrollment, revision and deletion lifetimes.
alter table community.pilot add column spacing jsonb not null default '{}', add column offer jsonb;
alter table community.versions add column topics uuid[] not null default '{}';
alter table community.ratings add column evaluated_at timestamptz,
 add column positive boolean generated always as (case
 when action in ('Clear','Helpful','Well explained','Ready as written') then true
 when action in ('Confusing','Incorrect','Incomplete','Needs improvement','Report a problem') then false end) stored;
create index community_reviewer on community.ratings(reviewer,evaluated_at);
create index community_topic_filter on community.versions using gin(topics);

-- Keep only the nearest official anchor for each path. Never expose personal Topic names.
create function community.anchors(u uuid,l uuid,c uuid) returns uuid[]
language sql stable set search_path='' as $$
 select coalesce(array_agg(distinct anchor), '{}') from (
 select (select substr(t,3)::uuid from unnest(z.topics) with ordinality a(t,n)
 where t like 'o:%' order by n desc limit 1) anchor
 from community.cards(u) z where z.id=c and z.library=l) x where anchor is not null
$$;

create function community.participation(u uuid) returns jsonb
language sql stable set search_path='' as $$
 with mine as (
 select r.*, (select case when count(*)>=5 and count(*) filter(where p.positive)*2<>count(*)
 then count(*) filter(where p.positive)*2>count(*) end from community.ratings p
 where p.item=r.item and p.revision=r.revision and p.reviewer<>u and p.positive is not null) majority
 from community.ratings r join community.items i on i.id=r.item
 where r.reviewer=u and r.positive is not null and community.allowed(u,i.library)
 and community.allowed(i.owner_id,i.library))
 select jsonb_build_object('total',count(*),'month',count(*) filter(where evaluated_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),
 'agreement',case when count(majority)>=5 then round(100*avg((positive=majority)::int)) end,
 'compared',case when count(majority)>=5 then count(majority) end) from mine
$$;

create function community.totals(k uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_agg(jsonb_build_object('revision',revision,'up',up,'down',down,'categories',categories) order by revision desc)
 from (select revision,sum(n) filter(where positive) up,sum(n) filter(where not positive) down,
 jsonb_object_agg(action,n) categories from
 (select revision,positive,action,count(*) n from community.ratings where item=k and positive is not null
 group by revision,positive,action) x group by revision) t
$$;

-- Serialize offers per enrollment. Count committed, server-owned attempts, never browser flips.
-- One opaque reservation at a time. A lost offer consumes its slot, never a learning attempt.
create function community.evaluate(u uuid,op text,data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 d public.study_decks; s public.study_sessions; p community.pilot; x record;
 sid uuid:=(data->>'session')::uuid; token uuid:=gen_random_uuid(); n bigint; counters jsonb;
 label text:=data->>'action'; msg text:=nullif(btrim(data->>'feedback'),'');
begin
 if public.is_admin() or not exists(select from public.user_roles where user_id=u and role='learner')
 then raise insufficient_privilege;end if;
 select * into strict d from public.study_decks where id=(data->>'deck')::uuid and user_id=u and is_active and not cram_mode for share;
 select * into strict p from community.pilot where member=u and library=d.library_id for update;
 if not community.allowed(u,d.library_id) or exists(select from public.study_sessions
 where user_id=u and ended_at is null and (cram_mode or sid is null))
 then raise insufficient_privilege;end if;
 if sid is not null then
   select * into strict s from public.study_sessions where id=sid and user_id=u and study_deck_id=d.id
     and library_id=d.library_id and ended_at is null and not cram_mode and not selection_snapshot?'goal_scope' for share;
   select (select count(*) from public.review_attempts where user_id=u and study_session_id=sid)
     +(select count(*) from public.personal_review_attempts where user_id=u and study_session_id=sid) into n;
   if op='offer' and n-coalesce((p.spacing->>sid::text)::bigint,0)<9 then return null;end if;
 end if;
 if op='rate' then
   token:=(data->>'token')::uuid;
   if token is null or p.offer is distinct from jsonb_build_object('token',token,'deck',d.id,'session',sid,'count',n,
     'copy',md5((data->>'id')||':'||(data->>'revision')))
   then raise exception 'This Card is no longer available.';end if;
   if label is null or label not in ('Clear','Helpful','Well explained','Confusing','Incorrect','Incomplete','Skip') or length(msg)>600
   then raise invalid_parameter_value;end if;
 end if;

 select i.id,i.revision,i.owner_id,v.prompt,v.answer,v.citation into x
 from community.items i join community.versions v on v.item=i.id and v.revision=i.revision
 where i.library=d.library_id and i.kind='Card' and i.state in ('Submitted','Trial') and i.owner_id<>u
 and community.allowed(i.owner_id,i.library)
 and (op='offer' or (i.id=(data->>'id')::uuid and i.revision=(data->>'revision')::int))
 and not exists(select from community.ratings r where r.item=i.id and r.revision=i.revision and r.reviewer=u)
 and exists(select from public.m132_location_states(d.id) loc where loc.included
 and loc.topic_id=any(case when cardinality(v.topics)>0 then v.topics else community.anchors(i.owner_id,i.library,i.card) end))
 order by v.submitted,i.id limit 1 for update of i;
 if not found then
   if op='offer' then return null;end if;
   raise exception 'This revision is no longer available.';
 end if;
 perform 1 from public.account_deletion_state where user_id=x.owner_id and state='active' for share;
 if not found then raise insufficient_privilege;end if;
 if op='rate' then
   insert into community.ratings(item,revision,reviewer,action,comment,evaluated_at)
     values(x.id,x.revision,u,label,case when label<>'Skip' then msg end,now());
   update community.pilot set offer=null where member=u and library=d.library_id;
   return 'true'::jsonb;
 end if;
 select coalesce(jsonb_object_agg(id::text,p.spacing->id::text),'{}') into counters
 from public.study_sessions where user_id=u and ended_at is null and p.spacing ? id::text;
 update community.pilot set spacing=case when sid is null then counters else counters||jsonb_build_object(sid::text,n) end,
 offer=jsonb_build_object('token',token,'deck',d.id,'session',sid,'count',n,'copy',md5(x.id::text||':'||x.revision::text))
 where member=u and library=d.library_id;
 return jsonb_build_object('token',token,'id',x.id,'revision',x.revision,'prompt',x.prompt,'answer',x.answer,'citation',x.citation);
end $$;
revoke all on all functions in schema community from public,anon,authenticated,service_role;

create function community.queue(u uuid,data jsonb) returns jsonb
language sql stable set search_path='' as $$
 with base as materialized (
 select i.id,i.state,i.kind,i.revision,b.name library_name,left(v.prompt,180) prompt,v.submitted,
 array(select distinct n.name from public.library_nodes n where n.library_id=i.library and n.id=any(
 case when cardinality(v.topics)>0 then v.topics when i.kind='Card' then community.anchors(i.owner_id,i.library,i.card)
 else array(select library_node_id from public.concept_placements where concept_id=i.target) end) order by n.name) topics,
 coalesce(sum(r.n) filter(where r.positive),0) up,coalesce(sum(r.n) filter(where not r.positive),0) down,
 coalesce(sum(r.n),0) total,coalesce(jsonb_object_agg(r.action,r.n) filter(where r.action is not null),'{}') categories
 from community.items i join community.versions v on v.item=i.id and v.revision=i.revision
 join public.libraries b on b.id=i.library
 left join lateral (select action,positive,count(*) n from community.ratings
 where item=i.id and revision=i.revision and positive is not null group by action,positive) r on true
 where public.is_admin() and community.allowed(u,i.library) and community.allowed(i.owner_id,i.library)
 group by i.id,b.name,v.item,v.revision
 ), filtered as (
 select *,case data->>'sort' when 'Ranking' then (up+2)/(total+4) when 'Positive' then up when 'Negative' then down
 when 'Total' then total when 'Newest' then extract(epoch from submitted)
 else coalesce((categories->>(data->>'sort'))::numeric,0) end score from base
 where (coalesce(data->>'topic','')='' or data->>'topic'=any(topics))
 and (coalesce(data->>'state','')='' or state=data->>'state')
 and (coalesce(data->>'category','')='' or categories ? (data->>'category')
 or (data->>'category'='Unrated' and total=0 and kind='Card')
 or (data->>'category'='Positive' and up>0) or (data->>'category'='Negative' and down>0))
 and strpos(lower(concat_ws(' ',prompt,library_name,kind)),lower(coalesce(data->>'search','')))>0
 ), page as (
 select * from filtered order by case when data->>'sort'='Ranking' then total=0 end,
 case when data->>'sort'='Topic' then topics end,case when data->>'sort'='Status' then state end,
 score desc,submitted desc,id limit 30 offset greatest(0,(data->>'page')::int)*30
 )
 select jsonb_build_object('count',(select count(*) from filtered),'rows',(select jsonb_agg(to_jsonb(p)-'score') from page p),
 'topics',(select array_agg(distinct t order by t) from base cross join unnest(topics) t),
 'states',(select array_agg(distinct state order by state) from base))
$$;
revoke all on function community.queue(uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.community_pilot(op text, data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); staff boolean:=public.is_admin(); i community.items; v community.versions;
 c record; e jsonb; label text:=data->>'action'; msg text:=nullif(btrim(data->>'feedback'),'');
 l uuid; k text; concept uuid:=nullif(data->>'concept','')::uuid; ver uuid:=nullif(data->>'version','')::uuid;
 p text; a text; ref text; batch jsonb; count_added int:=0; response jsonb;
begin
 if u is null or not exists(select from community.pilot x where x.member=u and community.allowed(u,x.library)) then
 raise exception 'Community access required' using errcode='42501'; end if;
 if op='queue' and staff then return community.queue(u,data);end if;
 if op='view' then
  if data->>'mode'='trial' then raise insufficient_privilege;end if;
  select jsonb_build_object('admin',staff,'participation',case when not staff then community.participation(u) end,
  'cards',case when not staff and data->>'mode'='creator' then
    (select jsonb_agg(to_jsonb(t)||jsonb_build_object('libraryName',b.name) order by b.name,t.names,t.id)
     from community.cards(u) t join public.libraries b on b.id=t.library) end,
  'concepts',case when data->>'mode'='creator' then
   (select jsonb_agg(distinct jsonb_build_object('id',cc.id,'name',cc.name,'library',n.library_id,'libraryName',b.name,'version',cc.current_version_id))
   from public.concepts cc join public.concept_placements cp on cp.concept_id=cc.id join public.library_nodes n on n.id=cp.library_node_id
   join public.libraries b on b.id=n.library_id where cc.status='published' and community.allowed(u,n.library_id)) end,
  'sources',case when staff then (select jsonb_agg(jsonb_build_object('id',s.id,'name',s.title)) from public.sources s where s.created_by=u) end,
  'items',(select jsonb_agg(x.obj order by x.submitted desc) from (
    select w.submitted,jsonb_build_object('id',j.id,'revision',j.revision,'kind',j.kind,'prompt',w.prompt,'answer',w.answer,'citation',w.citation,
    'libraryName',b.name) || 
     jsonb_build_object('totals',community.totals(j.id),'state',j.state,'library',j.library,'target',j.target,'card',case when not staff then j.card end,
     'events',(select jsonb_agg(jsonb_build_object('outcome',h.outcome,'feedback',h.feedback,'revision',h.revision) order by h.id)
       from community.events h where h.item=j.id),
     'ratings',case when staff then (select jsonb_agg(jsonb_build_object('action',r.action,'reason',r.reason,'comment',r.comment))
       from community.ratings r where r.item=j.id and r.revision=j.revision) end)
     obj
    from community.items j join community.versions w on w.item=j.id and w.revision=j.revision join public.libraries b on b.id=j.library
    where community.allowed(u,j.library) and community.allowed(j.owner_id,j.library)
    and ((not staff and j.owner_id=u) or (staff and j.id=(data->>'id')::uuid))
   ) x)) into response;
  return response;
 end if;
 if length(data::text)>1000000 or length(msg)>600 then raise exception 'Shorten the submission.';end if;
 perform 1 from public.account_deletion_state where user_id=u and state='active' for share;
 if not found then raise exception 'Account inactive';end if;
 if op in ('offer','rate') then return community.evaluate(u,op,data);end if;
 if op in ('submit','revise') then
  if staff or data->>'consent' is distinct from 'private-submission-v1' then raise exception 'Confirm the submitted copies';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,148));
  batch:=data->'batch';
  if jsonb_typeof(batch) is distinct from 'array' or jsonb_array_length(batch) not between 1 and 100 or
    (op='revise' and jsonb_array_length(batch)<>1) then raise exception 'Choose 1 to 100 items.';end if;
  for e in select value from jsonb_array_elements(batch) loop
   k:=e->>'kind'; p:=e->>'prompt'; a:=e->>'answer'; ref:=e->>'citation'; l:=(e->>'library')::uuid;
   perform community.validate_text(p,a,ref);
   if not community.allowed(u,l) then raise exception 'Library unavailable';end if;
   if k='Card' then
    perform 1 from public.personal_cards pc where pc.id=(e->>'id')::uuid and pc.owner_id=u for update;
    select * into c from community.cards(u) z where z.id=(e->>'id')::uuid and z.library=l and not z.blocked;
    if not found or (op='submit' and (p<>c.prompt or a<>c.answer or (ref<>'' and ref<>c.citation))) then
     raise exception 'Card unavailable or changed. Review the saved copy again.';end if;
   else
    if btrim(ref)='' or not exists(select from public.concepts cc join public.concept_placements cp on cp.concept_id=cc.id
     join public.library_nodes n on n.id=cp.library_node_id where n.library_id=l and cc.id=concept and cc.status='published'
     and cc.current_version_id is not distinct from ver) then raise exception 'Check Concept and source evidence.';end if;
   end if;
   if op='submit' then
    insert into community.items(owner_id,library,card,kind,target,target_version)
     values(u,l,case when k='Card' then (e->>'id')::uuid end,k,case when k<>'Card' then concept end,case when k<>'Card' then ver end) returning * into i;
   else
    update community.items j set revision=j.revision+1,state='Submitted',target_version=case when k<>'Card' then ver end
     where j.id=(data->>'id')::uuid and j.owner_id=u and j.revision=(data->>'revision')::int and (j.state='Changes requested' or (k='Card' and j.state in ('Submitted','Trial')))
     and j.library=l and j.kind=k and (case when k='Card' then j.card=(e->>'id')::uuid else j.target=concept end)
     returning * into i;
    if not found then raise exception 'Revision unavailable';end if;
   end if;
   if op='revise' and exists(select from community.versions w where w.item=i.id and w.revision=i.revision-1 and lower(btrim(w.prompt))=lower(btrim(p)) and lower(btrim(w.answer))=lower(btrim(a)) and btrim(w.citation)=btrim(ref)) then
    raise exception 'Make a correction before resubmitting.';
   end if;
   if exists(select from community.items j join community.versions w on w.item=j.id and w.revision=j.revision
      where j.owner_id=u and j.kind=k and j.library=l and j.target is not distinct from i.target
      and lower(btrim(w.prompt))=lower(btrim(p)) and lower(btrim(w.answer))=lower(btrim(a)) and (k='Card' or w.citation=ref))
    then raise exception 'Already submitted.';end if;
   insert into community.versions(item,revision,prompt,answer,citation,consent,submitted,topics)
   values(i.id,i.revision,p,a,ref,data->>'consent',now(),case when k='Card' then community.anchors(u,l,i.card) else '{}' end);
   insert into community.events(item,revision,actor,outcome) values(i.id,i.revision,u,'Submitted');
   count_added:=count_added+1;
  end loop;
  return to_jsonb(count_added);
 end if;
 select * into i from community.items j where j.id=(data->>'id')::uuid and j.revision=(data->>'revision')::int
 and community.allowed(u,j.library) and community.allowed(j.owner_id,j.library) for update;
 if not found then raise exception 'Submission unavailable';end if;
 -- Serialize actions against deletion of the original contributor.
 perform 1 from public.account_deletion_state where user_id=i.owner_id and state='active' for share;
 if not found then raise exception 'Submission unavailable'; end if;
 if op='withdraw' and u=i.owner_id and i.state not in ('Integrated','Rejected','Withdrawn') then
   label:='Withdrawn'; msg:=null;
   delete from community.ratings where item=i.id;
   update community.versions set prompt='Withdrawn',answer='',citation='' where item=i.id;
   update community.events set feedback=null where item=i.id;
 elsif op='review' and staff and i.owner_id<>u and data->>'state' is not distinct from i.state then
   if label in ('Changes requested','Rejected','Suspended') and msg is null then raise exception 'Explain the decision.';end if;
   if i.state in ('Integrated','Rejected','Withdrawn','Changes requested') or label is null or not (
      (label='Accepted' and i.state in ('Submitted','Trial')) or
      (label='Integrated' and i.state='Accepted') or
      (label='Suspended' and i.state in ('Submitted','Trial','Accepted')) or label in ('Changes requested','Rejected')
    ) then raise exception 'Decision unavailable';end if;
   if label in ('Trial','Accepted','Integrated') and (data->'confirmed') is distinct from 'true'::jsonb then
    raise exception 'Confirm review of this revision';
   end if;
   if label='Integrated' then
    select * into strict v from community.versions where item=i.id and revision=i.revision;
    perform community.publish(i,v,concept,ver,nullif(data->>'source','')::uuid);
    update community.events set feedback=msg where item=i.id and outcome=label;
   end if;
 else raise exception 'Action unavailable' using errcode='42501';end if;
 if label<>'Integrated' then
   insert into community.events(item,revision,actor,outcome,feedback) values(i.id,i.revision,u,label,msg);
 end if;
 update community.items set state=label where id=i.id;
 return 'true'::jsonb;
exception when unique_violation then raise exception 'This contribution or decision has already been recorded.';
end $$;
revoke all on all functions in schema community from public,anon,authenticated,service_role;
revoke all on function public.community_pilot(text,jsonb) from public,anon,service_role;
grant execute on function public.community_pilot(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

