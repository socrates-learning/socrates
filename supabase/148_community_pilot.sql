-- 148 • Private Community. No enrollment by default.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
create schema community;
revoke all on schema community from public, anon, authenticated, service_role;
create table community.pilot (
 member uuid references auth.users on delete cascade,
 library uuid references public.libraries,
 primary key(member,library)
);
create table community.items (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 library uuid not null references public.libraries,
 card uuid, kind text not null check(kind in ('Card','Add source','Correct citation','Outdated reference','Supporting evidence')),
 target uuid, target_version uuid,
 revision int not null default 1, state text not null default 'Submitted',
 check ((kind='Card')=(card is not null)),
 unique(owner_id,card)
);
create index community_queue on community.items(library,state);
create table community.versions (
 item uuid references community.items on delete cascade,
 revision int, prompt text not null, answer text not null, citation text not null,
 consent text not null check(consent='private-submission-v1'),
 submitted timestamptz not null default now(), primary key(item,revision)
);
create table community.ratings (
 item uuid, revision int, reviewer uuid references auth.users on delete cascade,
 action text not null, reason text, comment text,
 primary key(item,revision,reviewer),
 foreign key(item,revision) references community.versions on delete cascade
);
create table community.events (
 id bigint generated always as identity primary key,
 item uuid, revision int, actor uuid references auth.users on delete set null,
 outcome text not null, feedback text, recorded timestamptz not null default now(),
 official_id uuid, official_version uuid, source_id uuid,
 foreign key(item,revision) references community.versions on delete cascade,
 unique(item,revision,outcome)
);
create unique index community_one_integration on community.events(item) where outcome='Integrated';
-- Each revision can be vetted again. A contribution has one current outcome
-- regardless of how many corrections were required. No reward is granted.
create view community.current_outcomes as
 select i.id as contribution,i.revision,i.kind,i.state,e.recorded
 from community.items i join community.events e on e.item=i.id
 and e.revision=i.revision and e.outcome=i.state;
revoke all on community.current_outcomes from public,anon,authenticated,service_role;
do $$ declare t text; begin
 foreach t in array array['items','versions','ratings','events','pilot'] loop
 execute format('alter table community.%I enable row level security',t);
 execute format('revoke all on community.%I from public, anon, authenticated, service_role',t);
 end loop;
end $$;

-- Explicit account and Library enrollment never replaces existing permissions.
create function community.allowed(u uuid,l uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from community.pilot p join auth.users a on a.id=p.member
 join public.account_deletion_state d on d.user_id=a.id and d.state='active'
 join public.user_roles r on r.user_id=a.id
 join public.libraries b on b.id=p.library and b.status='active'
 where p.member=u and p.library=l and a.email_confirmed_at is not null
 and a.deleted_at is null and not coalesce(a.is_anonymous,false)
 and (a.banned_until is null or a.banned_until<=now())
 and (r.role='admin' or (r.role='learner' and exists(select from public.user_libraries m where m.library_id=l and m.user_id=u))))
$$;

-- A source-qualified path keeps identical personal and official IDs distinct.
create function community.cards(u uuid) returns table(id uuid,library uuid,topics text[],names text[],prompt text,answer text,citation text,blocked boolean)
language sql stable set search_path='' as $$
 with recursive tree as (
 select n.id,n.library_id, false personal,array['o:'||n.id] path,array[n.name::text] names
 from public.library_nodes n where n.parent_id is null and community.allowed(u,n.library_id)
 union all
 select child.id,t.library_id,child.personal,t.path||child.key,t.names||child.name
 from tree t cross join lateral (
 select n.id,false personal,'o:'||n.id key,n.name::text from public.library_nodes n
 where not t.personal and n.library_id=t.library_id and n.parent_id=t.id
 union all
 select p.id,true,'p:'||p.id,p.name::text from public.personal_topics p where p.owner_id=u
 and ((t.personal and p.parent_id=t.id) or (not t.personal and p.parent_id is null and exists(
 select from public.personal_topic_official_placements x where x.owner_id=u and x.personal_topic_id=p.id and x.library_node_id=t.id)))
 ) child where not child.key=any(t.path)
 )
 select c.id,t.library_id,t.path,t.names,c.question,c.answer,coalesce(c.source_reference,''),
 exists(select from public.content_media_placements m where m.personal_card_id=c.id)
 from public.personal_cards c join tree t on (case when t.personal then c.personal_topic_id else c.library_node_id end)=t.id
 where c.owner_id=u and c.concept_id is null and (c.library_id is null or c.library_id=t.library_id)
$$;

-- Deletion and restored deletion intents fence access even before Auth cleanup.
create function community.purge() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='personal_cards' then
   delete from community.items where owner_id=old.owner_id and card=old.id and state<>'Integrated';
   return old;
 end if;
 if new.state<>'active' then
   delete from community.ratings where reviewer=new.user_id;
   update community.events set actor=null where actor=new.user_id;
   delete from community.items where owner_id=new.user_id;
   delete from community.pilot where member=new.user_id;
 end if;
 return new;
end $$;
create trigger community_account after update of state on public.account_deletion_state for each row execute function community.purge();
create trigger community_card after delete on public.personal_cards for each row execute function community.purge();

create function community.validate_text(p text,a text,c text) returns void language plpgsql set search_path='' as $$
begin
 if coalesce(btrim(p),'')='' or coalesce(btrim(a),'')='' or c is null
 or length(p)>4000 or length(a)>8000 or length(c)>1500
 or concat_ws(' ',p,a,c) ~* '(!\[|<[^>]+>|storage/v1|data:|javascript:|@|[?&](token|signature)=)' then
 raise exception 'Use plain educational text without private links, personal details or images.';
 end if;
end $$;

create function community.publish(i community.items,v community.versions,concept uuid,version uuid,existing uuid)
returns void language plpgsql set search_path='' as $$
declare result jsonb; source uuid; note uuid;
begin
 if not public.is_admin() or i.owner_id=auth.uid() or not community.allowed(i.owner_id,i.library)
 or not exists(select from public.concept_placements p join public.library_nodes n on n.id=p.library_node_id
 where n.library_id=i.library and p.concept_id=concept) then raise exception 'Review Library and author permissions.';end if;
 perform 1 from public.concepts c where c.id=concept and c.current_version_id is not distinct from version and c.status='published' for update;
 if not found then raise exception 'Concept changed. Refresh before integrating.';end if;
 if i.kind='Card' then
   if i.state<>'Accepted' or exists(select from public.questions q where q.concept_id=concept and lower(btrim(q.prompt))=lower(btrim(v.prompt))) then
    raise exception 'Check acceptance or duplicate Question.';end if;
   result:=public.save_question_with_format(i.library,null,null,jsonb_build_object(
   'p_active_library_id',i.library,'p_concept_id',concept,'p_question_type','short_answer',
   'p_prompt',v.prompt,'p_explanation','','p_status','published','p_sort_order',0,'p_difficulty','medium',
   'p_testing_angle','General Understanding','p_prompt_format','legacy','p_tag_ids','[]'::jsonb,
   'p_accepted_answers',jsonb_build_array(jsonb_build_object('answer_text',v.answer,'answer_format','legacy','sort_order',0))));
   if result->>'current_version_id' is null then raise exception 'Official version unavailable';end if;
 else
   if i.state<>'Accepted' or i.target is distinct from concept or i.target_version is distinct from version then
    raise exception 'Source target changed. Request revision.';end if;
   if exists(select from public.content_source_notes n join public.sources s on s.id=n.source_id
     where n.concept_id=concept and n.note=concat_ws(' · ',i.kind,v.answer,v.citation)
     and (s.id=existing or lower(btrim(s.title))=lower(btrim(v.prompt)))) then
    raise exception 'This source note already exists.';
   end if;
   if existing is not null then
    select s.id into strict source from public.sources s where s.id=existing and s.created_by=auth.uid();
   else
    insert into public.sources(title,notes,created_by,source_key)
    values(v.prompt,v.citation,auth.uid(),'community:'||i.id) returning id into source;
   end if;
   insert into public.content_source_notes(source_id,concept_id,note,created_by)
    values(source,concept,concat_ws(' · ',i.kind,v.answer,v.citation),auth.uid()) returning id into note;
 end if;
 insert into community.events(item,revision,actor,outcome,official_id,official_version,source_id)
 values(i.id,i.revision,auth.uid(),'Integrated',coalesce((result->>'id')::uuid,note),coalesce((result->>'current_version_id')::uuid,version),source);
end $$;

create function public.community_pilot(op text, data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); staff boolean:=public.is_admin(); i community.items; v community.versions;
 c record; e jsonb; label text:=data->>'action'; msg text:=nullif(btrim(data->>'feedback'),'');
 l uuid; k text; concept uuid:=nullif(data->>'concept','')::uuid; ver uuid:=nullif(data->>'version','')::uuid;
 p text; a text; ref text; batch jsonb; count_added int:=0; response jsonb;
begin
 if u is null or not exists(select from community.pilot x where x.member=u and community.allowed(u,x.library)) then
 raise exception 'Community access required' using errcode='42501'; end if;
 if op='view' then
  select jsonb_build_object('admin',staff,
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
    'libraryName',b.name) || case when data->>'mode'='trial' then '{}'::jsonb else
     jsonb_build_object('state',j.state,'library',j.library,'target',j.target,'card',case when not staff then j.card end,
     'events',(select jsonb_agg(jsonb_build_object('outcome',h.outcome,'feedback',h.feedback,'revision',h.revision) order by h.id)
       from community.events h where h.item=j.id),
     'ratings',case when staff then (select jsonb_agg(jsonb_build_object('action',r.action,'reason',r.reason,'comment',r.comment))
       from community.ratings r where r.item=j.id and r.revision=j.revision) end)
     end obj
    from community.items j join community.versions w on w.item=j.id and w.revision=j.revision join public.libraries b on b.id=j.library
    where community.allowed(u,j.library) and community.allowed(j.owner_id,j.library)
    and case when data->>'mode'='trial' then
     not staff and j.state='Trial' and j.owner_id<>u and not exists(select from community.ratings r where r.item=j.id and r.revision=j.revision and r.reviewer=u)
    else j.owner_id=u or staff end
   ) x)) into response;
  return response;
 end if;
 if length(data::text)>1000000 or length(msg)>600 then raise exception 'Shorten the submission.';end if;
 perform 1 from public.account_deletion_state where user_id=u and state='active' for share;
 if not found then raise exception 'Account inactive';end if;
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
     where j.id=(data->>'id')::uuid and j.owner_id=u and j.revision=(data->>'revision')::int and j.state='Changes requested'
     and j.library=l and j.kind=k and (case when k='Card' then j.card=(e->>'id')::uuid else j.target=concept end)
     returning * into i;
    if not found then raise exception 'Revision unavailable';end if;
   end if;
   if op='revise' and exists(select from community.versions w where w.item=i.id and w.revision=i.revision-1 and w.prompt=p and w.answer=a and w.citation=ref) then
    raise exception 'Make a correction before resubmitting.';
   end if;
   if exists(select from community.items j join community.versions w on w.item=j.id and w.revision=j.revision
      where j.owner_id=u and j.kind=k and j.library=l and j.target is not distinct from i.target
      and lower(btrim(w.prompt))=lower(btrim(p)) and lower(btrim(w.answer))=lower(btrim(a)) and (k='Card' or w.citation=ref))
    then raise exception 'Already submitted.';end if;
   insert into community.versions values(i.id,i.revision,p,a,ref,data->>'consent',now());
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
 if op='rate' and not staff and i.state='Trial' and i.owner_id<>u and label in ('Ready as written','Needs improvement','Report a problem','Skip') then
   if label in ('Needs improvement','Report a problem') and coalesce(data->>'reason','') not in ('Accuracy','Clarity','Answer quality','Relevance','References','Duplication') then raise exception 'Choose a reason';end if;
   insert into community.ratings values(i.id,i.revision,u,label,case when label in ('Needs improvement','Report a problem') then data->>'reason' end,case when label<>'Skip' then msg end);
   return 'true'::jsonb;
 elsif op='withdraw' and u=i.owner_id and i.state not in ('Integrated','Rejected','Withdrawn') then
   label:='Withdrawn'; msg:=null;
   delete from community.ratings where item=i.id;
   update community.versions set prompt='Withdrawn',answer='',citation='' where item=i.id;
   update community.events set feedback=null where item=i.id;
 elsif op='review' and staff and i.owner_id<>u and data->>'state' is not distinct from i.state then
   if label in ('Changes requested','Rejected','Suspended') and msg is null then raise exception 'Explain the decision.';end if;
   if i.state in ('Integrated','Rejected','Withdrawn','Changes requested') or label is null or not (
      (label='Trial' and i.state='Submitted' and i.kind='Card') or
      (label='Accepted' and ((i.state='Trial' and i.kind='Card') or (i.state='Submitted' and i.kind<>'Card'))) or
      (label='Integrated' and i.state='Accepted') or
      (label='Suspended' and i.state in ('Trial','Accepted')) or label in ('Changes requested','Rejected')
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

