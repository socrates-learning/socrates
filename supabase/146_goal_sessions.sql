-- Independent of 144/145. Never change Deck membership to start a Goal.
begin;
set local lock_timeout='5s';
create schema goal_study;
revoke all on schema goal_study from public,anon,authenticated,service_role;
-- Keep the exact released eligibility rules, restricting roots and excluded paths.
do $$
declare src text;
begin
 select prosrc into strict src from pg_proc where oid='public.m123_goal_items(uuid)'::regprocedure;
 if md5(src)<>'9542626ef8d71a87f85375d281671efd' then raise exception 'Unexpected Goal resolver';end if;
 src:=replace(src,'return query with recursive', $body$
 if p_key like 'official:%' and substring(p_key from 10)::uuid=any(g.official_location_ids) then
  g.official_location_ids:=array[substring(p_key from 10)::uuid]; g.personal_topic_ids:='{}';
 elsif p_key like 'personal:%' and substring(p_key from 10)::uuid=any(g.personal_topic_ids) then
  g.personal_topic_ids:=array[substring(p_key from 10)::uuid]; g.official_location_ids:='{}';
 else raise invalid_parameter_value; end if;
 return query with recursive
 $body$);
 src:=replace(src,'c.ancestor_id=any(g.official_location_ids)',
 'c.ancestor_id=any(g.official_location_ids) and exists(select from public.m132_location_states(p_deck) st where st.location_id=c.location_id and st.included)');
 execute format('create function goal_study.items(p_goal uuid,p_deck uuid,p_key text) returns table(kind text,id uuid,concept_id uuid) language plpgsql stable set search_path='''' as %L',src);
end $$;

create function goal_study.focus(g public.study_goals,d uuid)
returns table(key text,path text,items integer,unseen integer,weak integer,lapses integer,attention boolean)
language sql stable set search_path='' as $$
 with candidates as materialized (select candidate_type,candidate_id from public.resolve_study_candidates(d)),
 roots as (select source||':'||id key,path from public.m132_goal_topics(g.library_id)
 where (source='official' and id=any(g.official_location_ids)) or (source='personal' and id=any(g.personal_topic_ids))),
 totals as (
 select r.key,r.path,count(c.candidate_id)::int n,
 count(*) filter(where c.candidate_id is not null and case i.kind when 'official' then
  not exists(select from public.review_attempts a where a.user_id=g.user_id and a.question_id=i.id)
 else not exists(select from public.personal_review_attempts a where a.user_id=g.user_id and a.personal_card_id=i.id) end)::int fresh,
 count(distinct i.concept_id) filter(where c.candidate_id is not null and coalesce(m.mastery_estimate,0)<=.75)::int low,
 count(distinct i.concept_id) filter(where c.candidate_id is not null and m.last_result in ('forgot','too_hard','didnt_know'))::int trouble
 from roots r left join lateral goal_study.items(g.id,d,r.key) i on true
 left join candidates c on c.candidate_type=i.kind and c.candidate_id=i.id
 left join public.user_concept_mastery m on m.user_id=g.user_id and m.concept_id=i.concept_id
 group by r.key,r.path)
 select *,n>0 and (trouble>0 or case g.objective when 'coverage' then fresh>0 else low>0 end)
 from totals order by trouble>0 desc,case g.objective when 'coverage' then fresh>0 else low>0 end desc,path,key
$$;

create function public.goal_study_preview(p_library uuid,p_goal uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=public.m123_require_library(p_library); g public.study_goals; d public.study_decks;
begin
 select * into strict g from public.study_goals where user_id=u and id=p_goal and library_id=p_library;
 select * into strict d from public.study_decks where user_id=u and library_id=p_library and is_active;
 return jsonb_build_object('revision',g.revision,'deck',d.id,'cram',d.cram_mode,
 'graph',public.m132_graph_revision(p_library),
 'open',(select jsonb_build_object('id',id,'same',coalesce(selection_snapshot->'goal_scope'->>'goal'=g.id::text,false))
 from public.study_sessions where user_id=u and study_deck_id=d.id and ended_at is null order by started_at desc,id limit 1),
 'topics',coalesce((select jsonb_agg(to_jsonb(f)) from goal_study.focus(g,d.id) f),'[]'));
end $$;

-- The snapshot is stored on the owned session. Intersect the original allowlist
-- with current Deck, location and Goal authorization on every request.
create function goal_study.allowed(s public.study_sessions) returns jsonb
language plpgsql stable set search_path='' as $$
declare x jsonb:=s.selection_snapshot->'goal_scope'; g public.study_goals; result jsonb;
begin
 if x is null then return null; end if;
 if s.user_id is distinct from auth.uid() or s.ended_at is not null or not public.account_is_active()
 or not exists(select from public.study_decks where id=s.study_deck_id and user_id=s.user_id and library_id=s.library_id and is_active)
 then raise insufficient_privilege;end if;
 select * into g from public.study_goals where id=(x->>'goal')::uuid and user_id=s.user_id and library_id=s.library_id;
 if not found or g.revision<>(x->>'revision')::bigint or x->>'graph'<>public.m132_graph_revision(s.library_id)
 then raise exception 'Goal changed. End this session and review your Topics.'; end if;
 select jsonb_object_agg(i.kind||':'||coalesce(i.concept_id,i.id),true) into result
 from jsonb_array_elements_text(x->'keys') k(v)
 cross join lateral goal_study.items(g.id,s.study_deck_id,k.v) i
 join public.resolve_study_candidates(s.study_deck_id) c on c.candidate_type=i.kind and c.candidate_id=i.id;
 return coalesce(result,'{}');
end $$;
create function goal_study.scope(s public.study_sessions) returns jsonb
language plpgsql stable set search_path='' as $$
declare a jsonb:=goal_study.allowed(s);
begin
 if a is not null and a is distinct from s.selection_snapshot->'goal_scope'->'allowed'
 then raise exception 'Available material changed. End this session and review your Topics.';end if;
 return a;
end $$;

-- Serialize normal starts against goal starts. Ordinary sessions retain their
-- original eligibility. An open goal must be explicitly resumed or ended.
create function goal_study.guard_start() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('goal:'||new.study_deck_id,0));
 if exists(select from public.study_sessions where study_deck_id=new.study_deck_id and user_id=new.user_id
 and ended_at is null and selection_snapshot ? 'goal_scope') then
 raise exception 'End or resume your active goal in Study Goals first.'; end if;
 return new;
end $$;
create trigger goal_start before insert on public.study_sessions for each row execute function goal_study.guard_start();

create function public.begin_goal_study(p_goal uuid,p_revision bigint,p_deck uuid,p_graph text,p_keys text[],p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();g public.study_goals;s public.study_sessions; x jsonb; a jsonb; sid uuid;
begin
 perform public.m127_assert_writable(u);
 perform pg_advisory_xact_lock(hashtextextended('goal:'||p_deck,0));
 select * into strict g from public.study_goals where id=p_goal and user_id=u and revision=p_revision for share;
 perform public.m123_require_library(g.library_id);
 if p_request is null or cardinality(p_keys) not between 1 and 200 or p_keys is null or array_position(p_keys,null) is not null
 or p_graph is distinct from public.m132_graph_revision(g.library_id)
 or not exists(select from public.study_decks where id=p_deck and user_id=u and library_id=g.library_id and is_active and not cram_mode for share)
 then raise invalid_parameter_value; end if;
 x:=jsonb_build_object('goal',p_goal,'keys',p_keys,'revision',p_revision,'graph',p_graph,'request',p_request);
 select * into s from public.study_sessions where user_id=u and study_deck_id=p_deck and selection_snapshot->'goal_scope'->>'request'=p_request::text;
 if found then
  if s.ended_at is not null or (s.selection_snapshot->'goal_scope')-'allowed'<>x then raise invalid_parameter_value;end if;
  perform goal_study.scope(s);return s.id;
 end if;
 if exists(select from public.study_sessions where user_id=u and study_deck_id=p_deck and ended_at is null)
 then raise exception 'Finish the active session first.';end if;
 if exists(select from unnest(p_keys) k where not exists(select from goal_study.focus(g,p_deck) f where f.key=k and f.items>0))
 then raise invalid_parameter_value;end if;
 sid:=public.start_study_session(p_deck,50);
 select * into strict s from public.study_sessions where id=sid;
 s.selection_snapshot:=s.selection_snapshot||jsonb_build_object('goal_scope',x);
 a:=goal_study.allowed(s);
 if a='{}' then raise invalid_parameter_value;end if;
 update public.study_sessions set selection_snapshot=jsonb_set(s.selection_snapshot,'{goal_scope,allowed}',a) where id=sid;
 return sid;
end $$;

-- Narrow only the inputs to the released selector and response validators.
do $$
declare f record; ddl text; old text; repl text;
begin
 for f in select p.oid,p.prosrc,p.proname,v.pin from (values
 ('select_next_personal_study_card(uuid,boolean)','6d4cfb5a3e2ef36f2678c7f3b0dafaad'),
 ('select_next_study_question_hardened(uuid,boolean)','a8d58be37ecb249e3198bb1696ae9a62'),
 ('record_personal_study_attempt(uuid,uuid,uuid,uuid,text)','88d31b33f3a16bb39cd00cc830372149'),
 ('record_study_session_attempt(uuid,uuid,uuid,text)','85e3d6b10ae6622dc97a4994448307f0'),
 ('select_next_study_candidate(uuid,boolean)','ccfc7994c4aee935710d8cf46a6026d3')
 ) v(sig,pin) join pg_proc p on p.oid=('public.'||v.sig)::regprocedure loop
 if md5(f.prosrc)<>f.pin then raise exception 'Unexpected S6 contract %',f.proname;end if;
 ddl:=pg_get_functiondef(f.oid);
 foreach old in array array['public.resolve_study_candidates(target_session.study_deck_id)','public.resolve_study_deck(target_session.study_deck_id)'] loop
  repl:='(select d.* from '||old||' d cross join (select goal_study.scope(target_session) a offset 0) gs where gs.a is null or gs.a ? ('||
    case when old like '%candidates%' then 'd.candidate_type||'':''||coalesce(d.official_concept_id,d.personal_card_id)'
    else '''official:''||d.concept_id' end||'))';
  ddl:=replace(ddl,old,repl);
 end loop;
 if ddl=pg_get_functiondef(f.oid) then raise exception 'Unpatched selector'; end if;
 execute ddl;
 end loop;
end $$;
revoke all on all functions in schema goal_study from public,anon,authenticated,service_role;
revoke all on function public.goal_study_preview(uuid,uuid),public.begin_goal_study(uuid,bigint,uuid,text,text[],uuid) from public,anon,authenticated,service_role;
grant execute on function public.goal_study_preview(uuid,uuid),public.begin_goal_study(uuid,bigint,uuid,text,text[],uuid) to authenticated;
create function public.active_goal_study(p_library uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=public.m123_require_library(p_library);
begin
 return (select s.id from public.study_sessions s join public.study_decks d on d.id=s.study_deck_id
 where s.user_id=u and s.library_id=p_library and d.is_active and s.ended_at is null
 and s.selection_snapshot ? 'goal_scope' order by s.started_at desc limit 1);
end $$;
revoke all on function public.active_goal_study(uuid) from public,anon,authenticated,service_role;
grant execute on function public.active_goal_study(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
