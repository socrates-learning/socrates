-- Separate activation step only. Requires pg_cron, pg_net and reviewed migration 152.
begin;
set local lock_timeout='4s';
create function correspondence.wake_mail() returns void language plpgsql set search_path='' as $$
declare t uuid:=gen_random_uuid();
begin
 update correspondence.runtime set ticket_hash=sha256(convert_to(t::text,'UTF8')),
 expires=clock_timestamp()+interval '60 seconds' where enabled and boot=pg_postmaster_start_time()
 and (running_until is null or running_until<=clock_timestamp());
 if found then
  perform net.http_post(url:='https://www.socratesreviews.com/api/correspondence',
   headers:=jsonb_build_object('Content-Type','application/json','x-socrates-ticket',t),
   body:='{}'::jsonb,timeout_milliseconds:=55000);
 end if;
end$$;
revoke all on function correspondence.wake_mail() from public,anon,authenticated,service_role;
select cron.schedule('s87-mail','*/5 * * * *','select correspondence.wake_mail()');
commit;
