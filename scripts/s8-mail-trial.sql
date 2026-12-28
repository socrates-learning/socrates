-- Local synthetic database only. Never part of the Production migration sequence.
begin;
set local lock_timeout='3s';
do $$ begin
 if current_setting('socrates.synthetic',true) is distinct from 's8'
 or (select bool_and(coalesce(email like '%@example.invalid',false)) from auth.users) is not true
 then raise insufficient_privilege; end if;
end $$;

create table correspondence.trial (
 singleton boolean primary key default true check(singleton),
 thread uuid unique not null references correspondence.contact on delete cascade,
 actor uuid not null references auth.users on delete cascade,
 binding text not null check(binding ~ '^[a-f0-9]{64}$'),
 boot timestamptz not null default pg_postmaster_start_time(),
 expires timestamptz not null default clock_timestamp()+interval '1 hour'
);
create table correspondence.dispatch (
 id uuid primary key default gen_random_uuid(),
 thread uuid not null references correspondence.trial(thread) on delete cascade,
 reply uuid references correspondence.entry on delete cascade,
 alert uuid references correspondence.alert on delete cascade,
 check(num_nonnulls(reply,alert)=1),
 provider uuid unique, digest bytea not null, attempts int not null default 1,
 retry_at timestamptz not null default clock_timestamp()+interval '1 minute',
 outcome text not null default 'pending' check(outcome in
 ('pending','sent','delayed','delivered','failed','bounced','suppressed','complained'))
);
alter table correspondence.trial enable row level security;
alter table correspondence.dispatch enable row level security;
-- Never let an emulator acknowledge a real delivery, even after the trial expires.
alter function correspondence.simulate(text) rename to simulate_offline;
create function correspondence.simulate(p_outcome text default 'delivered') returns integer
language plpgsql set search_path='' as $$
begin
 lock table correspondence.trial in share mode;
 if exists(select from correspondence.trial) then raise insufficient_privilege; end if;
 return correspondence.simulate_offline(p_outcome);
end $$;

-- Surface the trial only to authenticated Administrators, without exposing either address.
alter function public.inbox_summary() set schema correspondence;
revoke all on function correspondence.inbox_summary() from public,anon,authenticated,service_role;
create function public.inbox_summary() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare summary jsonb:=correspondence.inbox_summary();
begin
 return summary || coalesce((select jsonb_build_object('trial_thread',thread,'trial_alerts',actor=auth.uid(),
  'trial_active',boot=pg_postmaster_start_time() and expires>now() and exists(select 1 from correspondence.contact c where c.thread=t.thread and c.reference is not null))
  from correspondence.trial t),'{}'::jsonb);
end $$;
revoke all on function public.inbox_summary() from public,anon,authenticated,service_role;
grant execute on function public.inbox_summary() to authenticated;

create function correspondence.mail_step(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
 t correspondence.trial; c correspondence.contact; j correspondence.dispatch;
 k uuid; notice boolean; env jsonb; fp bytea; s text; ok boolean; addr text;
begin
 if current_setting('socrates.synthetic',true) is distinct from 's8'
 or (select bool_and(coalesce(email like '%@example.invalid',false)) from auth.users) is not true
 then raise insufficient_privilege; end if;
 if p->>'op'='start' then
  insert into correspondence.trial(thread,actor,binding)
  select x.thread,a.actor,p->>'binding' from correspondence.contact x
  join correspondence.alert a on a.thread=x.thread and a.state='queued'
  where x.thread=(p->>'thread')::uuid and a.actor=(p->>'admin')::uuid and x.reference is not null
   and x.owner_id=(p->>'learner')::uuid and x.owner_id<>a.actor
   and x.consent_at>clock_timestamp()-interval '10 minutes'
   and not exists(select from correspondence.entry where thread=x.thread);
  if not found then raise insufficient_privilege; end if;
 end if;
 select * into strict t from correspondence.trial where binding=p->>'binding'
 and expires>clock_timestamp() and boot=pg_postmaster_start_time() for update;
 select * into strict c from correspondence.contact where thread=t.thread and reference is not null for update;
 perform public.m127_assert_writable(c.owner_id);
 perform public.m127_assert_writable(t.actor);
 select email into strict addr from auth.users where id=c.owner_id and email_confirmed_at is not null
 and sha256(convert_to(lower(email),'UTF8'))=c.address_hash;
 if not exists(select from public.user_roles where user_id=t.actor and role='admin') then raise insufficient_privilege; end if;
 if p->>'op'='start' then return 'true'; end if;
 if p->>'op'='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'provider',provider,'reply',reply,
   'reference',c.reference,'state',outcome)) from correspondence.dispatch where thread=t.thread
   and provider is not null and outcome in ('sent','delayed','delivered')), '[]');
 end if;
 if p->>'op'='claim' then
  select q.key,q.flag into k,notice from (
   select id as key,true as flag from correspondence.alert where thread=t.thread and actor=t.actor and state='queued'
   union all select id,false from correspondence.entry where thread=t.thread and actor=t.actor and direction='out' and state='queued'
  ) q where not exists(select from correspondence.dispatch d where
   (case when q.flag then d.alert else d.reply end)=q.key and d.outcome<>'failed'
   and (d.outcome<>'pending' or d.retry_at>clock_timestamp() or d.attempts>=3))
  order by q.flag desc,q.key limit 1;
  if k is null then return 'null'; end if;
  if notice then perform 1 from correspondence.alert where id=k for update;
  else perform 1 from correspondence.entry where id=k for update; end if;
  env:=correspondence.envelope(k,notice);
  if env is null then return 'null'; end if;
  fp:=sha256(convert_to(env::text,'UTF8'));
  select * into j from correspondence.dispatch where outcome='pending' and
   (case when notice then alert else reply end)=k;
  if found then
   if j.digest<>fp then raise insufficient_privilege; end if;
   update correspondence.dispatch set attempts=attempts+1,retry_at=clock_timestamp()+interval '5 minutes' where id=j.id;
  else
   if (select count(*) from correspondence.dispatch)>=4 or not correspondence.reserve_unit(10,30) then return 'null'; end if;
   insert into correspondence.dispatch(thread,reply,alert,digest)
   values(t.thread,case when not notice then k end,case when notice then k end,fp) returning * into j;
  end if;
  return jsonb_build_object('id',j.id,'notice',notice,'text',env->>'text','subject',env->>'subject','reference',env->>'reference');
 end if;
 select * into strict j from correspondence.dispatch where id=(p->>'id')::uuid and thread=t.thread for update;
 -- Recheck after network pacing and just before handing a message to the provider.
 if p->>'op'='authorize' then
  env:=correspondence.envelope(coalesce(j.alert,j.reply),j.alert is not null);
  return to_jsonb(j.outcome='pending' and env is not null
   and sha256(convert_to(env::text,'UTF8'))=j.digest and j.retry_at>clock_timestamp());
 end if;
 if p->>'op'='accept' and j.outcome='pending' and p->>'provider' is not null then
  update correspondence.dispatch set provider=(p->>'provider')::uuid,outcome='sent' where id=j.id;
  update correspondence.entry set state='sent' where id=j.reply and state='queued';
  update correspondence.alert set state='sent' where id=j.alert and state='queued';
  return 'true';
 end if;
 if j.provider is distinct from (p->>'provider')::uuid or j.provider is null then raise insufficient_privilege; end if;
 if p->>'op'='receive' and j.reply is not null and j.outcome in ('sent','delayed','delivered')
 and p->>'event' is not null and c.reference=(p->>'reference')::uuid then
  return to_jsonb(correspondence.incoming((p->>'event')::uuid,c.reference,j.reply,addr,p->>'text'));
 end if;
 s:=p->>'state';
 if p->>'op'='status' and ((j.outcome in ('sent','delayed') and s in ('delayed','failed','bounced','delivered','suppressed','complained'))
 or (j.outcome='delivered' and s in ('complained','bounced'))) then
  update correspondence.dispatch set outcome=s where id=j.id;
  if s in ('complained','suppressed','bounced') then
   if j.reply is not null then
    update correspondence.contact set address_hash=null,reference=null where thread=t.thread;
    update correspondence.entry set state='suppressed' where thread=t.thread and state in ('queued','failed');
   else update correspondence.preferences set alerts=false where actor=t.actor; end if;
   if s='complained' then s:='suppressed'; end if;
  end if;
  update correspondence.entry set state=s where id=j.reply and state in ('sent','delayed','delivered');
  update correspondence.alert set state=s where id=j.alert;
  return 'true';
 end if;
 return 'false';
end $$;
revoke all on correspondence.trial,correspondence.dispatch from public,anon,authenticated,service_role;
revoke all on function correspondence.mail_step(jsonb),correspondence.simulate(text) from public,anon,authenticated,service_role;
commit;
