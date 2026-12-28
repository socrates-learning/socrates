-- Run via psql inside the disposable S6 installation transaction.
do $$ begin
 if current_setting('socrates.synthetic',true) is distinct from 's6'
 or not exists(select from public.libraries where name='S5 Demonstration')
 or exists(select from auth.users where email is null or email not like '%@example.invalid')
 then raise exception 'Local synthetic S6 database required'; end if;
end $$;
create temporary table original_tables as select schemaname,tablename from pg_tables
where schemaname='public' or (schemaname='auth' and tablename='users');
create function pg_temp.snapshot() returns jsonb language plpgsql as $$
declare t record; fingerprint text; result jsonb:='{}';
begin
 for t in select * from original_tables loop
  execute format('select md5(coalesce(string_agg(to_jsonb(r)::text,chr(10) order by to_jsonb(r)::text),'''')) from %I.%I r',t.schemaname,t.tablename) into fingerprint;
  result:=result||jsonb_build_object(t.schemaname||'.'||t.tablename,fingerprint);
 end loop;
 return result;
end $$;
create temporary table original_rows as select pg_temp.snapshot() fingerprints;
