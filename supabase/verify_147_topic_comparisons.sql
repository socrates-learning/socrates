-- Run after installation and after independent deletion reconciliation,
-- before restored traffic is enabled. No stored aggregate may survive deletion.
do $$
begin
 if exists(select from peer_stats.exposure e
   left join auth.users a on a.id=e.learner
   left join public.account_deletion_state d on d.user_id=e.learner
   where a.id is null or d.state is distinct from 'active')
 or exists(select from peer_stats.observation o left join peer_stats.exposure e using(learner,library,topic)
   where e.learner is null or o.n>e.n)
 then raise exception 'Unreconciled comparison evidence'; end if;
 if (select count(*) from pg_constraint where conrelid in ('peer_stats.exposure'::regclass,'peer_stats.observation'::regclass)
 and contype='f' and confdeltype='c' and convalidated)<>2
 or exists(select from unnest(array['anon','authenticated','service_role']) r where has_schema_privilege(r,'peer_stats','usage'))
 or has_function_privilege('anon','public.study_comparisons(uuid)','execute')
 then raise exception 'Comparison protections incomplete';end if;
end $$;
