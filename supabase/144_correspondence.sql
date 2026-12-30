-- Requires 066, 128/129/131, active-account and official access contracts through 143.
begin;
set local lock_timeout='5s';
lock table public.admin_inbox_messages, public.study_card_feedback in share row exclusive mode;
do $$ begin
 if not exists(select from public.mastery_measurement_versions where version=6 and threshold=.75)
 or to_regprocedure('public.admin_concept_quality()') is null
 or to_regclass('admin_inbox_internal.deleted_study_receipts') is null then raise exception 'Missing Inbox or S6 contracts'; end if;
end $$;
create schema correspondence;
revoke all on schema correspondence from public,anon,authenticated,service_role;

-- 127 deletes sessions before the Auth cascade. Remove only the departing
-- user's linked reports during that purge so the normal session RESTRICT
-- constraint stays intact. The thread and its dependants cascade with the report.
create function correspondence.purge_session_feedback() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if public.m127_purging(new.user_id) then
  delete from public.study_card_feedback where user_id=new.user_id and study_session_id is not null;
 end if;
 return new;
end $$;
create trigger purge_session_feedback after update of purge_xid on public.account_deletion_state
for each row when (new.state='pending' and new.purge_xid is not null and old.purge_xid is distinct from new.purge_xid)
execute function correspondence.purge_session_feedback();

-- One reference per source record. No copies of historical bodies, addresses or notes.
create table correspondence.thread(
 id uuid primary key,
 message uuid unique references public.admin_inbox_messages on delete cascade,
 feedback uuid unique references public.study_card_feedback on delete cascade,
 check (num_nonnulls(message,feedback)=1 and id=coalesce(message,feedback)),
 activity timestamptz not null, generation bigint not null default 0,
 review text check(review in ('New','In Review','Resolved')),
 notes text not null default '' check(length(notes)<=10000), revision uuid not null default gen_random_uuid()
);
create table correspondence.contact(
 thread uuid primary key references correspondence.thread on delete cascade,
 owner_id uuid not null references auth.users on delete cascade,
 address_hash bytea, reference uuid unique default gen_random_uuid(), consent_at timestamptz not null default clock_timestamp()
);
create table correspondence.preferences(
 actor uuid primary key references auth.users on delete cascade, alerts boolean not null
);
create table correspondence.seen(
 actor uuid references auth.users on delete cascade, thread uuid references correspondence.thread on delete cascade,
 generation bigint not null, primary key(actor,thread)
);
create table correspondence.entry(
 id uuid primary key default gen_random_uuid(), thread uuid not null references correspondence.contact on delete cascade,
 direction text not null check(direction in ('in','out')), body text not null check(length(btrim(body)) between 1 and 4000),
 created_at timestamptz not null default clock_timestamp(), actor uuid references auth.users on delete set null,
 event_id uuid unique, state text not null check(state in ('received','queued','sent','delivered','failed','bounced','delayed','suppressed')),
 unique(thread,id)
);
create index entry_order on correspondence.entry(thread,created_at,id);
create table correspondence.alert(
 id uuid primary key default gen_random_uuid(), actor uuid not null references correspondence.preferences on delete cascade,
 thread uuid not null references correspondence.thread on delete cascade, generation bigint not null,
 state text not null default 'queued', unique(actor,thread,generation)
);
-- Also survives manual removal of a general message, with no correspondence text.
create table correspondence.receipt(
 actor uuid references auth.users on delete cascade, key uuid, fingerprint bytea not null,
 original uuid not null, created_at timestamptz not null default clock_timestamp(),primary key(actor,key)
);
create table correspondence.usage(
 day date primary key, volume integer not null
);
insert into correspondence.thread(id,message,activity)
 select id,id,submitted_at from public.admin_inbox_messages;
insert into correspondence.thread(id,feedback,activity,review)
 select id,id,created_at,case when status='open' then 'New' else 'Resolved' end from public.study_card_feedback;

create function correspondence.new_thread() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='study_card_feedback' then
  insert into correspondence.thread(id,feedback,activity,generation,review) values(new.id,new.id,new.created_at,1,'New');
 else
  insert into correspondence.thread(id,message,activity,generation) values(new.id,new.id,new.submitted_at,1);
 end if;
 return new;
end $$;
create function correspondence.notify_admins() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into correspondence.alert(actor,thread,generation)
 select p.actor,new.id,new.generation from correspondence.preferences p join public.user_roles r on r.user_id=p.actor
 where p.alerts and r.role='admin' on conflict do nothing;
 return new;
end $$;
create trigger notify_admins after insert or update of generation on correspondence.thread
 for each row execute function correspondence.notify_admins();
create trigger new_thread after insert on public.admin_inbox_messages for each row execute function correspondence.new_thread();
create trigger new_thread after insert on public.study_card_feedback for each row execute function correspondence.new_thread();

-- Serialize every intake path under the existing Study sender lock. Count after insert.
create function correspondence.quota() returns trigger language plpgsql security definer set search_path='' as $$
<<quota>>
declare actor uuid; recent integer; total integer;
begin
 if tg_table_name='study_card_feedback' then actor:=new.user_id; else actor:=new.sender_user_id; end if;
 if actor is null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('study-suggestion:'||actor::text,0));
 select count(*) filter(where stamp>now()-interval '10 minutes'),count(*) into recent,total from (
 select submitted_at stamp from public.admin_inbox_messages where sender_user_id=actor
 union all select submitted_at from admin_inbox_internal.deleted_study_receipts where sender_user_id=actor
 union all select created_at from public.study_card_feedback where user_id=actor
 union all select created_at from correspondence.receipt r where r.actor=quota.actor
 and not exists(select from correspondence.thread where id=r.original)
 ) q where stamp>now()-interval '24 hours';
 if recent>5 or total>20 then raise exception 'Submission limit' using errcode='P0429'; end if;
 return new;
end $$;
create trigger feedback_quota after insert on public.study_card_feedback for each row execute function correspondence.quota();
create trigger message_quota after update of sender_user_id on public.admin_inbox_messages
 for each row when(new.sender_user_id is not null) execute function correspondence.quota();

create function public.submit_help(p_key uuid,p_category text,p_body text,p_consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); result uuid; fingerprint bytea; prior correspondence.receipt; addr text;
begin
 if public.has_socrates_role() is not true or public.account_is_active() is not true or actor_id is null then raise insufficient_privilege; end if;
 perform public.m127_assert_writable(actor_id);
 if p_key is null or p_category is null or p_consent is null or p_body is null or length(p_body)>4000 or p_body !~ '[^[:space:]]' then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('study-suggestion:'||actor_id::text,0));
 fingerprint:=sha256(convert_to(jsonb_build_array('help',p_category,p_body,p_consent)::text,'UTF8'));
 select * into prior from correspondence.receipt where actor=actor_id and key=p_key;
 if found then
  if prior.fingerprint<>fingerprint then raise invalid_parameter_value; end if;
  return prior.original;
 end if;
 result:=admin_inbox_internal.create_message(p_category,btrim(p_body),p_category,'help');
 update public.admin_inbox_messages set sender_user_id=actor_id where id=result;
 if p_consent then
  select lower(email) into addr from auth.users where id=actor_id and email_confirmed_at is not null;
  if nullif(addr,'') is null then raise insufficient_privilege; end if;
  insert into correspondence.contact(thread,owner_id,address_hash) values(result,actor_id,sha256(convert_to(addr,'UTF8')));
 end if;
 insert into correspondence.receipt(actor,key,fingerprint,original) values(actor_id,p_key,fingerprint,result);
 return result;
end $$;

-- New request-aware overload delegates to 066. Existing five-argument clients remain compatible.
create function public.submit_study_card_feedback(p_question_id uuid,p_concept_id uuid,p_study_session_id uuid,
 p_feedback_type text,p_message text,p_request_id uuid,p_library_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); result uuid; fp bytea; prior correspondence.receipt;
begin
 if a is null or not public.account_is_active() or not public.has_socrates_role() or p_request_id is null then raise insufficient_privilege; end if;
 perform public.m127_assert_writable(a);
 perform pg_advisory_xact_lock(hashtextextended('study-suggestion:'||a::text,0));
 fp:=sha256(convert_to(jsonb_build_array('report',p_library_id,p_question_id,p_concept_id,p_study_session_id,p_feedback_type,p_message)::text,'UTF8'));
 select * into prior from correspondence.receipt where actor=a and key=p_request_id;
 if found then
  if prior.fingerprint<>fp then raise invalid_parameter_value; end if;
  return prior.original;
 end if;
 if public.m112_library_access(p_library_id) is not true then raise insufficient_privilege; end if;
 perform public.m125_require_question(p_library_id,p_question_id);
 result:=public.submit_study_card_feedback(p_question_id,p_concept_id,p_study_session_id,p_feedback_type,p_message);
 insert into correspondence.receipt(actor,key,fingerprint,original) values(a,p_request_id,fp,result);
 return result;
end $$;

create function public.withdraw_help_contact(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.m127_assert_writable(auth.uid());
 update correspondence.contact set address_hash=null,reference=null where owner_id=auth.uid() and thread=p_id;
 if found then
  update correspondence.entry set state='suppressed' where thread=p_id and state in ('queued','failed');
 end if;
end $$;

create function public.help_permissions() returns table(id uuid,category text,granted_at timestamptz)
language sql stable security definer set search_path='' as $$
 select m.id,m.category,c.consent_at from correspondence.contact c join public.admin_inbox_messages m on m.id=c.thread
 where c.owner_id=auth.uid() and public.account_is_active() and c.reference is not null order by c.consent_at desc
$$;

create function correspondence.admin_guard() returns void language plpgsql set search_path='' as $$
begin
 if public.is_admin() is not true then raise insufficient_privilege; end if;
 perform public.m127_assert_writable(auth.uid());
end $$;

create function public.inbox_threads() returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise insufficient_privilege; end if;
 return query
 select (case when m.id is not null then to_jsonb(m)-'sender_user_id'-'submission_hash'-'submission_key'
 else jsonb_build_object('id',t.id,'subject',case f.feedback_type when 'error' then 'Question error' else 'Question improvement' end,
 'content',f.message,'source','official_question','category','Content Correction','question_id',f.question_id,
 'concept_id',f.concept_id,'topic_id',null,'sender_name',null,'sender_contact',null,'submitted_at',f.created_at,
 'updated_at',t.activity,'revision',t.revision,'status',t.review,'dismissed',f.status='dismissed','admin_notes',t.notes) end)
 || jsonb_build_object('generation',t.generation,'unread',t.generation>coalesce(s.generation,0),
 'can_reply',c.thread is not null and exists(select from auth.users u where u.id=c.owner_id and u.email_confirmed_at is not null
 and sha256(convert_to(lower(u.email),'UTF8'))=c.address_hash),
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'direction',e.direction,'body',e.body,'at',e.created_at,'state',e.state)
 order by e.created_at,e.id) from correspondence.entry e where e.thread=t.id),'[]'::jsonb))
 from correspondence.thread t left join public.admin_inbox_messages m on m.id=t.message
 left join public.study_card_feedback f on f.id=t.feedback
 left join correspondence.contact c on c.thread=t.id
 left join correspondence.seen s on s.thread=t.id and s.actor=auth.uid()
 order by t.activity desc,t.id;
end $$;

create function public.inbox_summary() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_admin() is not true then raise insufficient_privilege; end if;
 return (select jsonb_build_object('unread',count(*) filter(where t.generation>coalesce(s.generation,0)),
 'alerts',exists(select from correspondence.preferences where actor=auth.uid() and alerts))
 from correspondence.thread t left join correspondence.seen s on s.actor=auth.uid() and s.thread=t.id);
end $$;
create function public.inbox_alerts(p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 perform correspondence.admin_guard();
 insert into correspondence.preferences values(auth.uid(),p_enabled) on conflict(actor) do update set alerts=excluded.alerts;
 if not p_enabled then delete from correspondence.alert where actor=auth.uid(); end if;
end $$;
create function public.inbox_read(p_id uuid,p_generation bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 perform correspondence.admin_guard();
 insert into correspondence.seen select auth.uid(),id,generation from correspondence.thread where id=p_id and generation=p_generation
 on conflict(actor,thread) do update set generation=greatest(correspondence.seen.generation,excluded.generation);
end $$;
create function public.review_question_feedback(p_id uuid,p_status text,p_admin_notes text,p_expected_revision uuid,p_dismiss boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform correspondence.admin_guard();
 if p_status is null or (p_dismiss and p_status<>'Resolved') then raise invalid_parameter_value; end if;
 update correspondence.thread set review=p_status,notes=p_admin_notes,revision=gen_random_uuid(),activity=clock_timestamp()
 where feedback=p_id and revision=p_expected_revision;
 if not found then raise serialization_failure; end if;
 update public.study_card_feedback set status=case when p_status<>'Resolved' then 'open' when p_dismiss then 'dismissed' else 'resolved' end where id=p_id;
 return (select x from public.inbox_threads() x where x->>'id'=p_id::text);
end $$;

create function public.inbox_reply(p_id uuid,p_key uuid,p_body text,p_revision uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare c correspondence.contact; msg public.admin_inbox_messages;
begin
 perform correspondence.admin_guard();
 select * into msg from public.admin_inbox_messages where id=p_id for update;
 select * into c from correspondence.contact where thread=p_id for update;
 if not found or p_body !~ '[^[:space:]]' or not exists(select from auth.users where id=c.owner_id and email_confirmed_at is not null
 and sha256(convert_to(lower(email),'UTF8'))=c.address_hash) then raise invalid_parameter_value; end if;
 perform public.m127_assert_writable(c.owner_id);
 if exists(select from correspondence.entry where id=p_key and thread=p_id and actor=auth.uid() and body=p_body and direction='out') then return p_key; end if;
 if msg.revision is distinct from p_revision then raise serialization_failure; end if;
 insert into correspondence.entry(id,thread,direction,actor,body,state) values(p_key,p_id,'out',auth.uid(),p_body,'queued');
 update public.admin_inbox_messages set status='In Review',revision=gen_random_uuid(),updated_at=clock_timestamp() where id=p_id;
 update correspondence.thread set activity=clock_timestamp() where id=p_id;
 return p_key;
end $$;
create function public.inbox_retry(p_entry uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform correspondence.admin_guard();
 update correspondence.entry set state='queued',actor=auth.uid() where id=p_entry and direction='out' and state='failed'
 and exists(select from correspondence.contact c join auth.users u on u.id=c.owner_id
 join public.account_deletion_state a on a.user_id=u.id and a.state='active'
 where c.thread=entry.thread and u.email_confirmed_at is not null and c.address_hash=sha256(convert_to(lower(u.email),'UTF8')));
 if not found then raise invalid_parameter_value; end if;
end $$;

-- These boundaries have no browser or Data API grants. Only the isolated simulation invokes them.
create function correspondence.reserve_unit(p_daily integer default 100,p_monthly integer default 3000)
returns boolean language plpgsql set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 perform pg_advisory_xact_lock(hashtextextended('s8-transactional-quota',0));
 if coalesce((select volume from correspondence.usage where day=d),0)>=p_daily
 or coalesce((select sum(volume) from correspondence.usage where day>=date_trunc('month',d)::date),0)>=p_monthly then return false; end if;
 insert into correspondence.usage values(d,1) on conflict(day) do update set volume=correspondence.usage.volume+1;
 return true;
end $$;

create function correspondence.incoming(p_event uuid,p_ref uuid,p_parent uuid,p_from text,p_text text)
returns boolean language plpgsql set search_path='' as $$
declare c correspondence.contact;
begin
 if p_event is null or p_text is null or length(p_text)>4000 or p_text !~ '[^[:space:]]' then return false; end if;
 perform 1 from public.admin_inbox_messages where id=(select thread from correspondence.contact where reference=p_ref) for update;
 select * into c from correspondence.contact where reference=p_ref for update;
 if not found or not exists(select from auth.users where id=c.owner_id and email_confirmed_at is not null and lower(email)=lower(p_from)
 and sha256(convert_to(lower(email),'UTF8'))=c.address_hash)
 or not exists(select from correspondence.entry where thread=c.thread and direction='out' and id=p_parent and state in ('sent','delivered','delayed'))
 then return false; end if;
 perform public.m127_assert_writable(c.owner_id);
 insert into correspondence.entry(thread,direction,event_id,body,state) values(c.thread,'in',p_event,p_text,'received')
 on conflict(event_id) do nothing;
 if not found then return false; end if;
 perform correspondence.reserve_unit();
 update correspondence.thread set activity=clock_timestamp(),generation=generation+1 where id=c.thread;
 update public.admin_inbox_messages set status='In Review',revision=gen_random_uuid(),updated_at=clock_timestamp() where id=c.thread;
 return true;
end $$;

-- Simulation: terminal events never regress and only definite failures allow manual requeue.
create function correspondence.delivery(p_id uuid,p_state text) returns boolean language plpgsql set search_path='' as $$
begin
 update correspondence.entry set state=p_state where id=p_id and direction='out'
 and ((state='sent' and p_state in ('delivered','delayed','bounced','failed'))
 or (state='delayed' and p_state in ('delivered','bounced','failed')));
 return found;
end $$;

-- Construct an explicit allowlist. No Inbox rows, prior messages or notes enter the envelope.
create function correspondence.envelope(p_id uuid,p_alert boolean) returns jsonb
language plpgsql stable set search_path='' as $$
begin
 if p_alert then
  return (select jsonb_build_object('key',a.id,'to',u.email,'subject','Socrates — New Inbox Message',
    'text','A new message has been received. Sign in to Socrates to review your Inbox.')
   from correspondence.alert a join auth.users u on u.id=a.actor and u.email_confirmed_at is not null
   join public.account_deletion_state d on d.user_id=u.id and d.state='active'
   join correspondence.preferences p on p.actor=u.id and p.alerts
   join public.user_roles r on r.user_id=u.id and r.role='admin' where a.id=p_id and a.state='queued');
 end if;
 return (select jsonb_build_object('key',e.id,'to',u.email,'subject','Socrates — Reply','text',e.body,'reference',c.reference)
  from correspondence.entry e join correspondence.contact c on c.thread=e.thread
  join auth.users u on u.id=c.owner_id and u.email_confirmed_at is not null
  join public.account_deletion_state d on d.user_id=u.id and d.state='active'
  join public.user_roles r on r.user_id=e.actor and r.role='admin'
  join public.account_deletion_state ar on ar.user_id=r.user_id and ar.state='active'
  where e.id=p_id and e.direction='out' and e.state='queued' and sha256(convert_to(lower(u.email),'UTF8'))=c.address_hash);
end $$;

-- Owner-only simulated transport. No network, credential, raw payload or live mail queue.
create function correspondence.simulate(p_outcome text default 'delivered') returns integer language plpgsql set search_path='' as $$
declare e record; n integer:=0;
begin
 if current_setting('socrates.synthetic',true) is distinct from 's8' or exists(select from auth.users where email not like '%@example.invalid')
 or p_outcome not in ('delivered','failed','delayed','bounced','sent') then raise insufficient_privilege; end if;
 for e in select a.id,a.actor from correspondence.alert a where state='queued' limit 50 for update skip locked loop
  if correspondence.envelope(e.id,true) is null
   then delete from correspondence.alert where id=e.id; continue; end if;
  perform public.m127_assert_writable(e.actor);
  if not correspondence.reserve_unit() then exit; end if;
  update correspondence.alert set state='delivered' where id=e.id;
  n:=n+1;
 end loop;
 for e in select x.id,x.actor,c.owner_id,c.address_hash from correspondence.entry x join correspondence.contact c on c.thread=x.thread
 where x.state='queued' order by x.created_at limit 50 for update of x,c skip locked loop
  if correspondence.envelope(e.id,false) is null
   then update correspondence.entry set state='suppressed' where id=e.id; continue; end if;
  perform public.m127_assert_writable(e.actor);
  perform public.m127_assert_writable(e.owner_id);
  if not correspondence.reserve_unit() then exit; end if;
  update correspondence.entry set state='sent' where id=e.id;
  if p_outcome<>'sent' then perform correspondence.delivery(e.id,p_outcome); end if;
  n:=n+1;
 end loop;
 return n;
end $$;

revoke all on all tables in schema correspondence from public,anon,authenticated,service_role;
revoke all on all functions in schema correspondence from public,anon,authenticated,service_role;
do $secure$
declare obj regclass; fn regprocedure;
begin
 for obj in select oid from pg_class where relnamespace='correspondence'::regnamespace and relkind='r' loop
  execute format('alter table %s enable row level security',obj);
 end loop;
 foreach fn in array array['public.submit_help(uuid,text,text,boolean)'::regprocedure,
 'public.help_permissions()','public.withdraw_help_contact(uuid)','public.submit_study_card_feedback(uuid,uuid,uuid,text,text,uuid,uuid)',
 'public.inbox_threads()','public.inbox_summary()','public.inbox_alerts(boolean)','public.inbox_read(uuid,bigint)',
 'public.review_question_feedback(uuid,text,text,uuid,boolean)','public.inbox_reply(uuid,uuid,text,uuid)','public.inbox_retry(uuid)']
 loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',fn);
  execute format('grant execute on function %s to authenticated',fn);
 end loop;
end $secure$;
notify pgrst,'reload schema';
commit;
