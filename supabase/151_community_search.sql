-- SOC-002. Match the standalone Card reader's escape alphabet once, for lookup only.
-- No source, version, rating, permission or learning data is rewritten.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='community.queue(uuid,jsonb)'::regprocedure)
    is distinct from 'a1bf58fa065a6c702fab4c8199898fc5'
 then raise exception 'Expected Community 150 queue'; end if;
end $$;

create or replace function community.queue(u uuid,data jsonb) returns jsonb
language sql stable set search_path='' as $$
 with base as materialized (
 select i.id,i.state,i.kind,i.revision,b.name library_name,v.prompt,v.submitted,
 array(select distinct n.name from public.library_nodes n where n.library_id=i.library and n.id=any(
 case when cardinality(v.topics)>0 then v.topics when i.kind='Card' then community.anchors(i.owner_id,i.library,i.card)
 else array(select library_node_id from public.concept_placements where concept_id=i.target) end) order by n.name) topics,
 coalesce(sum(r.n) filter(where r.positive),0) up,coalesce(sum(r.n) filter(where not r.positive),0) down,
 coalesce(sum(r.n),0) total,coalesce(jsonb_object_agg(r.action,r.n) filter(where r.action is not null),'{}') categories
 from community.items i join community.versions v on v.item=i.id and v.revision=i.revision
 join public.libraries b on b.id=i.library
 left join lateral (select action,positive,count(*) n from community.ratings
 where item=i.id and revision=i.revision and positive is not null group by action,positive) r on true
 where public.is_admin() and community.allowed(u,i.library) and community.allowed(i.owner_id,i.library)
 group by i.id,b.name,v.item,v.revision
 ), filtered as (
 select *,case data->>'sort' when 'Ranking' then (up+2)/(total+4) when 'Positive' then up when 'Negative' then down
 when 'Total' then total when 'Newest' then extract(epoch from submitted)
 else coalesce((categories->>(data->>'sort'))::numeric,0) end score from base
 where (coalesce(data->>'topic','')='' or data->>'topic'=any(topics))
 and (coalesce(data->>'state','')='' or state=data->>'state')
 and (coalesce(data->>'category','')='' or categories ? (data->>'category')
 or (data->>'category'='Unrated' and total=0 and kind='Card')
 or (data->>'category'='Positive' and up>0) or (data->>'category'='Negative' and down>0))
 -- Test the full current Question before pagination. Preserve literal source matches too.
 and (coalesce(data->>'search','')=''
   or strpos(lower(concat_ws(' ',prompt,library_name,kind)),lower(data->>'search'))>0
   or (kind='Card' and strpos(lower(regexp_replace(prompt,$rx$\\([][\\*()>#-])$rx$,$sub$\1$sub$,'g')),lower(data->>'search'))>0))
 ), page as (
 select * from filtered order by case when data->>'sort'='Ranking' then total=0 end,
 case when data->>'sort'='Topic' then topics end,case when data->>'sort'='Status' then state end,
 score desc,submitted desc,id limit 30 offset greatest(0,(data->>'page')::int)*30
 )
 select jsonb_build_object('count',(select count(*) from filtered),'rows',(select jsonb_agg((to_jsonb(p)-'score') || jsonb_build_object('prompt',left(p.prompt,180))) from page p),
 'topics',(select array_agg(distinct t order by t) from base cross join unnest(topics) t),
 'states',(select array_agg(distinct state order by state) from base))
$$;
revoke all on function community.queue(uuid,jsonb) from public,anon,authenticated,service_role;

-- SOC-001. Newly integrated Cards retain the reviewed bytes and use the official
-- visual reader. Pin 148 and change only the two literal format markers.
do $integration$
declare
 publisher regprocedure:='community.publish(community.items,community.versions,uuid,uuid,uuid)'::regprocedure;
 definition text:=pg_get_functiondef(publisher);
begin
 if (select md5(prosrc) from pg_proc where oid=publisher) is distinct from '9e85597066b6c7d4de1f98fa0edbeb59'
 then raise exception 'Expected Community 148 publisher';end if;
 definition:=replace(definition,$old$'p_prompt_format','legacy'$old$,$new$'p_prompt_format','visual_markdown_v1'$new$);
 definition:=replace(definition,$old$'answer_format','legacy'$old$,$new$'answer_format','visual_markdown_v1'$new$);
 if strpos(definition,$old$'legacy'$old$)>0 then raise exception 'Unexpected format markers';end if;
 execute definition;
end $integration$;
commit;
