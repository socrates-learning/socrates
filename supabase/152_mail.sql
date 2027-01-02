-- Internal mail only. No scheduler, credentials, historical backfill or activation.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $$begin
 if to_regclass('correspondence.dispatch') is not null or
 (select md5(string_agg(pg_get_functiondef(oid),'' order by proname)) from pg_proc
 where pronamespace='correspondence'::regnamespace) is distinct from '2683c4c2306d6545d892972f54d04d52'
 then raise exception 'Expected released 144, no trial objects'; end if;
end$$;

-- No row until authorized. A restart, crash or logical restore requires reconciliation.
create table correspondence.runtime(
 singleton boolean primary key default true check(singleton), boot timestamptz not null,
 epoch uuid not null, enabled boolean not null default false, blocked boolean not null default false,
 ticket_hash bytea, expires timestamptz, running_until timestamptz, heartbeat timestamptz
);
create table correspondence.job(
 id uuid primary key default gen_random_uuid(), reply uuid references correspondence.entry on delete cascade,
 notice uuid references correspondence.alert on delete cascade, check(num_nonnulls(reply,notice)=1),
 epoch uuid not null, recipient bytea not null, payload bytea not null, provider uuid unique, parent bytea,
 created timestamptz not null default clock_timestamp(), due timestamptz default clock_timestamp(),
 attempts int not null default 0, first_try timestamptz, lease uuid, outcome text not null default 'queued'
);
create index mail_due on correspondence.job(due) where due is not null;
create unique index mail_once on correspondence.job(coalesce(reply,notice)) where outcome <> 'failed';
create table correspondence.suppression(
 recipient bytea primary key, reason text not null, added timestamptz default clock_timestamp()
);
-- Provider metadata only. Never persist raw webhook bodies or mail headers.
create table correspondence.mail_event(
 provider uuid, kind text, primary key(provider,kind), due timestamptz default clock_timestamp(),
 attempts int not null default 0, result text, created timestamptz default clock_timestamp()
);
create index event_due on correspondence.mail_event(due) where due is not null;
alter table correspondence.job enable row level security;
alter table correspondence.runtime enable row level security;
alter table correspondence.suppression enable row level security;
alter table correspondence.mail_event enable row level security;
revoke all on correspondence.job, correspondence.runtime, correspondence.suppression, correspondence.mail_event
 from public,anon,authenticated,service_role;

-- Simulation opt-ins never authorize live notifications.
alter table correspondence.preferences add column live_opt_in boolean not null default false;
create or replace function public.inbox_alerts(p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
declare live boolean;
begin
 perform correspondence.admin_guard();
 select exists(select from correspondence.runtime where enabled and not blocked and boot=pg_postmaster_start_time()) into live;
 insert into correspondence.preferences(actor,alerts,live_opt_in) values(auth.uid(),p_enabled,p_enabled and live)
 on conflict(actor) do update set alerts=excluded.alerts, live_opt_in=excluded.live_opt_in;
 if not p_enabled then delete from correspondence.alert where actor=auth.uid(); end if;
end$$;

create function correspondence.enqueue() returns trigger language plpgsql set search_path='' as $$
declare env jsonb; notice_job boolean:=tg_table_name='alert'; r correspondence.runtime;
begin
 select * into r from correspondence.runtime where enabled and boot=pg_postmaster_start_time();
 if not found then
  if notice_job then return new; end if;
  if exists(select from correspondence.runtime) then
   raise exception 'Mail paused';
  end if;
  return new;
 end if;
 if notice_job then
  if not exists(select from correspondence.preferences where actor=new.actor and live_opt_in) then return new; end if;
 end if;
 if not notice_job and (r.blocked or (tg_op='UPDATE' and not exists(
   select from correspondence.job where reply=new.id and outcome='failed'))) then
  raise exception 'Mail held';
 end if;
 env:=correspondence.envelope(new.id,notice_job);
 if notice_job and env is null then return new; end if;
 if env is null then raise exception 'Recipient unavailable'; end if;
 insert into correspondence.job(reply,notice,epoch,recipient,payload)
 values(case when not notice_job then new.id end,case when notice_job then new.id end,r.epoch,
 sha256(convert_to(lower(env->>'to'),'UTF8')),sha256(convert_to(env::text,'UTF8')));
 return new;
end$$;
create trigger mail_reply after insert or update of state on correspondence.entry
 for each row when(new.direction='out' and new.state='queued') execute function correspondence.enqueue();
create trigger mail_notice after insert on correspondence.alert
 for each row when(new.state='queued') execute function correspondence.enqueue();

create function correspondence.mark(j correspondence.job,s text) returns void language plpgsql set search_path='' as $$
begin
 update correspondence.job set outcome=s,due=null,lease=null where id=j.id;
 update correspondence.entry set state=s where id=j.reply and state<>'suppressed';
 update correspondence.alert set state=s where id=j.notice;
end$$;

create function correspondence.checked(j correspondence.job) returns jsonb language sql stable set search_path='' as $$
 select env from correspondence.envelope(coalesce(j.reply,j.notice),j.notice is not null) env
 where sha256(convert_to(env::text,'UTF8'))=j.payload
 and not exists(select from correspondence.suppression where recipient=j.recipient)
 and not exists(select from correspondence.alert a join correspondence.contact c on c.thread=a.thread
 join public.account_deletion_state d on d.user_id=c.owner_id where a.id=j.notice and d.state<>'active');
$$;

-- Private worker. The public entry point below is restricted to the server role.
create function correspondence.process_mail(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare r correspondence.runtime; j correspondence.job; ev correspondence.mail_event;
 op text:=p->>'op'; k text:=p->>'kind'; now_at timestamptz:=clock_timestamp();
 env jsonb; accepted boolean; ref uuid; mid bytea;
begin
 select * into r from correspondence.runtime where boot=pg_postmaster_start_time()
 and epoch=(p->>'epoch')::uuid for update;
 if not found then return null; end if;
 if op='event' then
  if k not in ('received','delivered','delivery_delayed','failed','bounced','complained','suppressed') then return null; end if;
  insert into correspondence.mail_event(provider,kind) values((p->>'provider')::uuid,k) on conflict do nothing;
  return 'true';
 end if;
 if not r.enabled and op not in ('accept','block') then return null; end if;
 if op='start' then
  if r.ticket_hash is null or r.ticket_hash is distinct from sha256(convert_to(p->>'ticket','UTF8'))
   or r.expires is null or r.expires<=now_at or r.running_until>now_at then return null; end if;
  update correspondence.runtime set ticket_hash=null,heartbeat=now_at,running_until=now_at+interval '90 seconds';
  return 'true';
 end if;
 if op='next' then
  select * into ev from correspondence.mail_event where due<=now_at
   order by kind in ('complained','bounced','suppressed') desc,kind='received',due limit 1 for update;
  if not found then return null; end if;
  update correspondence.mail_event set attempts=attempts+1,
   due=case when attempts<11 then now_at+interval '4 minutes' end,
   result=case when attempts>=11 then 'review' end where provider=ev.provider and kind=ev.kind;
  return jsonb_build_object('provider',ev.provider,'kind',ev.kind);
 end if;
 if op='receive' then
  select * into ev from correspondence.mail_event where provider=(p->>'provider')::uuid and kind='received'
   and result is distinct from 'done' for update;
  if not found then return null; end if;
  ref:=(p->>'reference')::uuid;
  select x.* into j from correspondence.job x
   join correspondence.entry e on e.id=x.reply join correspondence.contact c on c.thread=e.thread
   join auth.users u on u.id=c.owner_id where c.reference=ref and x.parent=sha256(convert_to(p->>'parent','UTF8'))
   and x.outcome in ('sent','delivered','delayed') and x.recipient=c.address_hash
   and not exists(select from correspondence.suppression where recipient=x.recipient);
  if not found then return null; end if;
  accepted:=correspondence.incoming(ev.provider,ref,j.reply,p->>'from',p->>'text');
  update correspondence.mail_event set due=null,result=case when accepted then 'done' else 'ignored' end
   where provider=ev.provider and kind='received';
  return to_jsonb(accepted);
 end if;
 if op='ignore' then
  update correspondence.mail_event set due=null,result='ignored' where provider=(p->>'provider')::uuid and kind=k;
  return 'true';
 end if;
 if op='status' then
  select * into j from correspondence.job where provider=(p->>'provider')::uuid for update;
  if not found then return null; end if;
  if j.recipient is distinct from sha256(convert_to(lower(p->>'to'),'UTF8')) then
   update correspondence.runtime set blocked=true; return null;
  end if;
  if j.reply is not null and k not in ('bounced','complained','suppressed','failed') then
   select c.reference into ref from correspondence.contact c join correspondence.entry e on c.thread=e.thread where e.id=j.reply;
   if ref is not null and (p->>'route' is distinct from 'reply+'||ref::text||'@mail.socratesreviews.com'
     or p->>'parent' is null) then return null; end if;
  end if;
  if j.reply is not null and p->>'parent' is not null then
   mid:=sha256(convert_to(p->>'parent','UTF8'));
   if j.parent is not null and j.parent<>mid then update correspondence.runtime set blocked=true; return null; end if;
   update correspondence.job set parent=mid where id=j.id;
  end if;
  if k in ('complained','suppressed','bounced') then
   insert into correspondence.suppression values(j.recipient,k,now_at) on conflict do nothing;
   if j.outcome<>'failed' then perform correspondence.mark(j,case when k='bounced' then 'bounced' else 'suppressed' end); end if;
  elsif j.outcome in ('sent','delayed') and k in ('delayed','failed','delivered') then
   perform correspondence.mark(j,k);
  end if;
  if p->>'event'='check' and k in ('sent','delayed') then
   update correspondence.mail_event set due=case when attempts<12 then now_at+interval '30 minutes' end,
    result=case when attempts>=12 then 'review' end where provider=j.provider and kind='check';
  else
   update correspondence.mail_event set due=null,result='done' where provider=j.provider and kind=p->>'event';
  end if;
  return 'true';
 end if;
 if op='block' then update correspondence.runtime set blocked=true; return 'true'; end if;
 if op='accept' then
  if p->>'provider' is null then return null; end if;
  select * into j from correspondence.job where id=(p->>'id')::uuid and lease=(p->>'lease')::uuid
   and provider is null for update;
  if not found then return null; end if;
  if (p->>'stop')::boolean then update correspondence.runtime set blocked=true; end if;
  update correspondence.job set provider=(p->>'provider')::uuid where id=j.id;
  perform correspondence.mark(j,'sent');
  insert into correspondence.mail_event(provider,kind) values((p->>'provider')::uuid,'check') on conflict do nothing;
  return 'true';
 end if;
 if r.blocked or exists(select from correspondence.mail_event where kind in ('complained','suppressed','bounced')
  and result is distinct from 'done' and result is distinct from 'ignored') then return null; end if;
 if op='authorize' then
  select * into j from correspondence.job where id=(p->>'id')::uuid and lease=(p->>'lease')::uuid
   and epoch=r.epoch and outcome='queued' and due>now_at and first_try>now_at-interval '1 hour' for update;
  return to_jsonb(found and correspondence.checked(j) is not null);
 end if;
 if op='claim' then
  for j in select * from correspondence.job where due<=now_at and epoch=r.epoch and outcome='queued'
   order by due,id limit 20 for update skip locked loop
   env:=correspondence.checked(j);
   if env is null then perform correspondence.mark(j,'suppressed'); continue; end if;
   if j.attempts>=3 or j.first_try<=now_at-interval '1 hour' then
    update correspondence.job set due=null,outcome='review',lease=null where id=j.id;
    update correspondence.runtime set blocked=true; return null;
   end if;
   if not correspondence.reserve_unit(10,30) then return null; end if;
   update correspondence.job set lease=gen_random_uuid(),attempts=attempts+1,first_try=coalesce(first_try,now_at),
    due=now_at+interval '4 minutes' where id=j.id returning * into j;
   return env || jsonb_build_object('id',j.id,'lease',j.lease,'notice',j.notice is not null);
  end loop;
 end if;
 return null;
end$$;

create function public.mail_step(p jsonb) returns jsonb language sql security definer set search_path=''
 as $$select correspondence.process_mail(p)$$;
revoke all on function public.mail_step(jsonb) from public,anon,authenticated;
grant execute on function public.mail_step(jsonb) to service_role;
revoke all on function correspondence.process_mail(jsonb),correspondence.checked(correspondence.job),
 correspondence.mark(correspondence.job,text),correspondence.enqueue() from public,anon,authenticated,service_role;
-- Preserve the existing role check and historical simulation labels.
alter function public.inbox_summary() set schema correspondence;
revoke all on function correspondence.inbox_summary() from public,anon,authenticated,service_role;
create function public.inbox_summary() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare original jsonb:=correspondence.inbox_summary();
begin
 return original || jsonb_build_object(
 'alerts',case when exists(select from correspondence.runtime)
 then exists(select from correspondence.preferences where actor=auth.uid() and alerts and live_opt_in)
 else (original->>'alerts')::boolean end,
 'mail_mode',coalesce((select case when enabled and not blocked and boot=pg_postmaster_start_time()
 then 'live' else 'paused' end from correspondence.runtime),'simulation'),
 'mail_ids',(select jsonb_agg(distinct reply) from correspondence.job where reply is not null),
 'mail_review',(select jsonb_agg(reply) from correspondence.job where outcome='review'));
end$$;
revoke all on function public.inbox_summary() from public,anon,service_role;
grant execute on function public.inbox_summary() to authenticated;
notify pgrst,'reload schema';
commit;
