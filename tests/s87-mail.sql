-- Run in a disposable synthetic database inside BEGIN / ROLLBACK.
do $test$
declare
 historic uuid:=gen_random_uuid(); admin_id uuid; learner uuid; addr text; thread_id uuid; rev uuid; entry_id uuid:=gen_random_uuid();
 epoch_id uuid:=gen_random_uuid(); sent uuid:=gen_random_uuid(); incoming uuid:=gen_random_uuid();
 ctx jsonb:=jsonb_build_object('epoch',epoch_id); job jsonb; again jsonb; msg jsonb; ref uuid;
begin
 if exists(select from auth.users where email not like '%@example.invalid') then raise exception 'Synthetic only'; end if;
 assert not has_function_privilege('anon','public.mail_step(jsonb)','execute');
 assert not has_function_privilege('authenticated','public.mail_step(jsonb)','execute');
 assert has_function_privilege('service_role','public.mail_step(jsonb)','execute');
 assert not exists(select from correspondence.job);
 select r.user_id into strict admin_id from public.user_roles r join auth.users u on u.id=r.user_id
 where r.role='admin' and u.email_confirmed_at is not null limit 1;
 select r.user_id,u.email into strict learner,addr from public.user_roles r join auth.users u on u.id=r.user_id
 where r.role='learner' and u.email_confirmed_at is not null and not exists(select from public.admin_inbox_messages m where m.sender_user_id=r.user_id)
 and not exists(select from correspondence.receipt x where x.actor=r.user_id) order by u.created_at desc limit 1;
 update correspondence.preferences set alerts=false;
 delete from correspondence.usage;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 assert public.inbox_summary()->>'mail_mode'='simulation';
 perform public.inbox_alerts(true);
 perform set_config('request.jwt.claim.sub',learner::text,true);
 thread_id:=public.submit_help(gen_random_uuid(),'Other','Before activation',true);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select revision into rev from public.admin_inbox_messages where id=thread_id;
 perform public.inbox_reply(thread_id,historic,'Simulation only',rev);
 assert not exists(select from correspondence.job);
 insert into correspondence.runtime(boot,epoch,enabled) values(pg_postmaster_start_time(),epoch_id,true);
 assert public.inbox_summary()->>'mail_mode'='live';
 assert public.inbox_summary()->>'alerts'='false';
 perform public.inbox_alerts(true);
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 assert exists(select from correspondence.entry where id=historic and state='queued');
 perform correspondence.wake_mail();
 assert exists(select from net.http_request_queue where url='https://www.socratesreviews.com/api/correspondence');
 select ctx||jsonb_build_object('op','start','ticket',headers->>'x-socrates-ticket') into msg
 from net.http_request_queue where url='https://www.socratesreviews.com/api/correspondence';
 delete from net.http_request_queue where headers->>'x-socrates-ticket'=msg->>'ticket';
 assert found;
 assert public.mail_step(msg||jsonb_build_object('ticket',gen_random_uuid())) is null;
 assert public.mail_step(msg||jsonb_build_object('epoch',gen_random_uuid())) is null;
 update correspondence.runtime set expires=clock_timestamp()-interval '1 second';
 assert public.mail_step(msg) is null;
 update correspondence.runtime set expires=clock_timestamp()+interval '60 seconds';
 assert public.mail_step(msg)='true';
 assert public.mail_step(msg) is null;
 perform set_config('request.jwt.claim.sub',learner::text,true);
 thread_id:=public.submit_help(gen_random_uuid(),'Other','Synthetic',true);
 select reference into ref from correspondence.contact where thread=thread_id;
 job:=public.mail_step(ctx||'{"op":"claim"}');
 assert (job->>'notice')::boolean and job->>'text' not like '%Synthetic%';
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.inbox_alerts(false);
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='false';
 select revision into rev from public.admin_inbox_messages where id=thread_id;
 perform public.inbox_reply(thread_id,entry_id,'Reply',rev);
 perform public.inbox_reply(thread_id,entry_id,'Reply',rev);
 job:=public.mail_step(ctx||'{"op":"claim"}');
 assert job->>'text'='Reply' and job->>'to'=addr;
 update correspondence.job set due=now() where reply=entry_id;
 -- Pausing preserves the job, blocks both new claims and the last dispatch check.
 update correspondence.runtime set enabled=false,ticket_hash=null;
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 assert public.mail_step(ctx||job||'{"op":"authorize"}') is null;
 assert exists(select from correspondence.job where reply=entry_id and outcome='queued' and attempts=1);
 assert exists(select from correspondence.entry where id=entry_id and state='queued' and body='Reply');
 assert not exists(select from correspondence.job where reply=historic);
 update correspondence.runtime set enabled=true;
 -- Charge attempts conservatively, including ambiguous timeouts.
 update correspondence.usage set volume=10;
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 update correspondence.usage set volume=2;
 -- A monthly cap is independent of daily volume. Future dates here model a full
 -- accounting bucket even on day one. The fixture is rolled back.
 insert into correspondence.usage select (clock_timestamp() at time zone 'UTC')::date+n,10 from generate_series(1,3) n;
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 delete from correspondence.usage where day>(clock_timestamp() at time zone 'UTC')::date;
 again:=public.mail_step(ctx||'{"op":"claim"}');
 assert again->>'id'=job->>'id' and again->>'lease'<>job->>'lease';
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='false';
 assert public.mail_step(ctx||again||'{"op":"authorize"}')='true';
 assert public.mail_step(ctx||again||jsonb_build_object('op','accept','provider',sent,'stop',false))='true';
 assert public.mail_step(ctx||'{"op":"next"}')->>'kind'='check';
 msg:=ctx||jsonb_build_object('op','status','provider',sent,'event','check','kind','delivered','to',addr,'route','reply+'||ref::text||'@mail.socratesreviews.com','parent','<x@example.invalid>');
 assert public.mail_step(msg||'{"route":"wrong"}') is null;
 assert public.mail_step(msg)='true';
 assert (select state='delivered' from correspondence.entry where id=entry_id);
 assert public.mail_step(msg||'{"kind":"delayed"}')='true';
 assert (select state='delivered' from correspondence.entry where id=entry_id);
 again:=ctx||jsonb_build_object('op','event','kind','received','provider',incoming);
 perform public.mail_step(again); perform public.mail_step(again);
 assert (select count(*)=1 from correspondence.mail_event where provider=incoming);
 again:=again||jsonb_build_object('op','receive','from',addr,'reference',ref,'parent','<x@example.invalid>','text','Return');
 assert public.mail_step(again)='true';
 assert public.mail_step(again) is null;
 assert (select count(*)=1 from correspondence.entry where event_id=incoming);
 select revision into rev from public.admin_inbox_messages where id=thread_id;
 perform public.inbox_reply(thread_id,gen_random_uuid(),'Second',rev);
 job:=public.mail_step(ctx||'{"op":"claim"}');
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='true';
 perform set_config('request.jwt.claim.sub',learner::text,true);
 perform public.withdraw_help_contact(thread_id);
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='false';
 assert public.mail_step(ctx||'{"op":"claim"}') is null;
 thread_id:=public.submit_help(gen_random_uuid(),'Other','New',true);
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 select revision into rev from public.admin_inbox_messages where id=thread_id;
 perform public.inbox_reply(thread_id,gen_random_uuid(),'Third',rev);
 job:=public.mail_step(ctx||'{"op":"claim"}');
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='true';
 -- Roll back deliberate failure branches, retaining the original in-flight job.
 begin
  update correspondence.job as j set attempts=3,due=now() where id=(job->>'id')::uuid;
  assert public.mail_step(ctx||'{"op":"claim"}') is null;
  assert (select blocked from correspondence.runtime);
  assert (select outcome='review' from correspondence.job as j where id=(job->>'id')::uuid);
  raise exception 'undo branch';
 exception when raise_exception then null; end;
 begin
  perform public.mail_step(msg||'{"kind":"bounced"}');
  assert public.mail_step(ctx||job||'{"op":"authorize"}')='false';
  raise exception 'undo branch';
 exception when raise_exception then null; end;
 update correspondence.runtime set boot=now()-interval '1 day';
 assert public.mail_step(ctx||job||'{"op":"authorize"}') is null;
 update correspondence.runtime set boot=pg_postmaster_start_time();
 update public.account_deletion_state set state='pending',requested_at=now(),receipt_hash=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex') where user_id=learner;
 assert public.mail_step(ctx||job||'{"op":"authorize"}')='false';
 assert public.mail_step(msg||'{"kind":"complained"}')='true';
 assert exists(select from correspondence.suppression);
 delete from auth.users where id=learner;
 set constraints all immediate;
 assert not exists(select from correspondence.job where reply is not null);
 assert public.mail_step(ctx||job||jsonb_build_object('op','accept','provider',gen_random_uuid())) is null;
 assert (select state='complete' from public.account_deletion_state where user_id=learner);
end $test$;
