-- Append to the uncommitted local trial DDL, with ON_ERROR_STOP.
do $$
declare
 a uuid; l uuid; t uuid; rev uuid; k uuid:=gen_random_uuid(); provider uuid:=gen_random_uuid();
 b jsonb:=jsonb_build_object('binding',repeat('a',64)); job jsonb; event jsonb; incoming jsonb;
begin
 assert not has_function_privilege('authenticated','correspondence.mail_step(jsonb)','execute');
 select user_id into strict a from public.user_roles where role='admin' limit 1;
 select r.user_id into strict l from public.user_roles r join auth.users u on u.id=r.user_id
 where r.role='learner' and u.email_confirmed_at is not null and not exists(select from correspondence.receipt x where x.actor=r.user_id)
 order by u.created_at desc limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.inbox_alerts(true);
 perform set_config('request.jwt.claim.sub',l::text,true);
 t:=public.submit_help(gen_random_uuid(),'Technical Support','Synthetic request',true);
 assert correspondence.mail_step(b||jsonb_build_object('op','start','thread',t,'learner',l,'admin',a))='true';
 begin perform public.inbox_summary(); raise exception 'Learner read trial'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 assert public.inbox_summary()->>'trial_thread'=t::text;
 begin perform correspondence.simulate(); raise exception 'Simulator conflict'; exception when insufficient_privilege then null; end;
 -- Avoid depending on previous synthetic usage. Rolled back with this transaction.
 delete from correspondence.usage;
 job:=correspondence.mail_step(b||'{"op":"claim"}');
 assert job->>'notice'='true' and job::text not like '%Synthetic request%';
 assert correspondence.mail_step(b||jsonb_build_object('op','accept','id',job->>'id','provider',gen_random_uuid()))='true';
 perform set_config('request.jwt.claim.sub',a::text,true);
 select revision into strict rev from public.admin_inbox_messages where id=t;
 rev:=(public.save_admin_inbox_message(t,'In Review','NEVER SEND',rev)->>'revision')::uuid;
 perform public.inbox_reply(t,k,'Plain reply',rev);
 job:=correspondence.mail_step(b||'{"op":"claim"}');
 assert job->>'text'='Plain reply' and job::text not like '%NEVER SEND%';
 assert correspondence.mail_step(b||'{"op":"claim"}')='null';
 update correspondence.dispatch set retry_at=now() where reply=k;
 assert correspondence.mail_step(b||'{"op":"claim"}')=job;
 assert (select sum(volume) from correspondence.usage)=2;
 event:=b||jsonb_build_object('id',job->>'id','provider',provider);
 assert correspondence.mail_step(b||jsonb_build_object('op','authorize','id',job->>'id'))='true';
 update correspondence.trial set boot=pg_postmaster_start_time()-interval '1 minute';
 begin perform correspondence.mail_step(b||'{"op":"claim"}'); raise exception 'Restored queue replay'; exception when no_data_found then null; end;
 update correspondence.trial set boot=pg_postmaster_start_time();
 assert correspondence.mail_step(event||'{"op":"accept"}')='true';
 assert jsonb_array_length(correspondence.mail_step(b||'{"op":"list"}'))=2;
 assert correspondence.mail_step(event||'{"op":"status","state":"delivered"}')='true';
 assert correspondence.mail_step(event||'{"op":"status","state":"failed"}')='false';
 incoming:=event||jsonb_build_object('op','receive','event',gen_random_uuid(),'reference',job->>'reference','text','Thanks');
 assert correspondence.mail_step(incoming)='true';
 assert correspondence.mail_step(incoming)='false';
 assert (select count(*) from correspondence.entry where thread=t and direction='in')=1;
 perform set_config('request.jwt.claim.sub',l::text,true);
 begin
  update public.account_deletion_state set state='pending',requested_at=now(),receipt_hash=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex') where user_id=l;
  perform correspondence.mail_step(b||'{"op":"claim"}');
  raise exception 'Pending deletion allowed';
 exception when insufficient_privilege then null; end;
 perform public.withdraw_help_contact(t);
 begin perform correspondence.mail_step(incoming); raise exception 'Consent ignored'; exception when no_data_found then null; end;
 update public.account_deletion_state set state='pending',requested_at=now(),receipt_hash=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex') where user_id=l;
 delete from auth.users where id=l;
 set constraints all immediate;
 assert (select state='complete' from public.account_deletion_state where user_id=l);
 assert not exists(select from correspondence.trial);
 assert not exists(select from correspondence.entry where thread=t);
 assert not exists(select from correspondence.contact where owner_id=l);
 assert not exists(select from correspondence.dispatch);
end $$;
select 'S8 trial SQL checks passed';
rollback;
