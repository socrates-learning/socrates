-- Isolated database only, inside the migration rehearsal transaction.
-- Exercise existing identities without creating users, content or awards.
do $$
declare
 l uuid; learner uuid; reviewer uuid; uid uuid;
begin
 if exists(select from auth.users where email is null or email not like '%@example.invalid')
 or exists(select from community.pilot) or exists(select from packages.pilot)
 then raise exception 'Requires unenrolled synthetic fixture';end if;
 select m.library_id,m.user_id into strict l,learner from public.user_libraries m
 join public.libraries b on b.id=m.library_id and b.status='active'
 join public.user_roles r on r.user_id=m.user_id and r.role='learner'
 join auth.users a on a.id=m.user_id and a.email_confirmed_at is not null
 join public.account_deletion_state d on d.user_id=m.user_id and d.state='active'
 limit 1;
 select r.user_id into strict reviewer from public.user_roles r
 join auth.users a on a.id=r.user_id and a.email_confirmed_at is not null
 join public.account_deletion_state d on d.user_id=r.user_id and d.state='active'
 where r.role='admin' limit 1;
 foreach uid in array array[learner,reviewer] loop
  perform set_config('request.jwt.claim.sub',uid::text,true);
  begin perform public.community_pilot('view');raise exception 'Unenrolled Community';exception when insufficient_privilege then null;end;
  begin perform public.package_pilot('view');raise exception 'Unenrolled packages';exception when insufficient_privilege then null;end;
 end loop;
 insert into community.pilot values(learner,l),(reviewer,l);
 insert into packages.pilot values(learner,'Learner'),(reviewer,'Administrator');
 insert into packages.libraries values(l);
 perform set_config('test.learner',learner::text,true);
 perform set_config('test.reviewer',reviewer::text,true);
end $$;
set local role authenticated;
do $$
declare uid uuid; staff boolean; x jsonb;
begin
 foreach uid in array array[current_setting('test.reviewer')::uuid,current_setting('test.learner')::uuid] loop
  perform set_config('request.jwt.claim.sub',uid::text,true);
  staff:=uid=current_setting('test.reviewer')::uuid;
  x:=public.community_pilot('view','{"mode":"creator"}');
  assert (x->>'admin')::boolean=staff;
  assert public.community_pilot('view','{"mode":"trial"}')->'items'='null'::jsonb;
  x:=public.package_pilot('view');
  assert (x->>'admin')::boolean=staff and jsonb_array_length(x->'libraries')>0;
  assert (x->'people'='null'::jsonb)= (not staff);
  perform count(*) from public.questions;
  assert exists(select from public.libraries);
 end loop;
 begin perform public.package_pilot('create');raise exception 'Learner authoring';exception when insufficient_privilege then null;end;
 begin perform public.community_pilot('submit');raise exception 'Confirmation bypass';
 exception when raise_exception then if sqlerrm <> 'Confirm the submitted copies' then raise;end if;end;
end $$;
reset role;
