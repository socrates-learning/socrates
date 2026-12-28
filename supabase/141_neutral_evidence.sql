-- S6.1. Only replace the two installed bodies. Preserve all metadata,
-- including the legacy argument and candidate payload for older readers.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog,public;
do $migration$
declare f regprocedure; src text; ddl text;
begin
 if not exists(select from pg_policy where polname='personal_topics_retired_editor_insert_restriction') then
   raise exception 'Migration 140 required';
 end if;
 f:='public.apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'::regprocedure;
 select prosrc,pg_get_functiondef(oid) into strict src,ddl from pg_proc where oid=f;
 if md5(src)<>'ffb5cdf4501bb3af8d7ebda8837b8a50' then raise exception 'Unexpected S5 body: %',f; end if;
 ddl:=replace(ddl,$old$  if p_question_difficulty not in ('easy', 'medium', 'hard') then
    raise exception 'Unsupported question difficulty: %', p_question_difficulty;
  end if;

  -- Exact Phase 2 raw response x authored-difficulty coefficient table.
  select
    coefficients.mastery_delta,
    coefficients.retrievability_delta,
    coefficients.stability_delta,
    coefficients.uncertainty_delta
  into
    mastery_delta,
    retrievability_delta,
    stability_delta,
    uncertainty_delta
  from (
    values
      ('easy',        'easy',    0.162::numeric,  0.198::numeric,  0.135::numeric, -0.108::numeric),
      ('easy',        'medium',  0.180::numeric,  0.220::numeric,  0.150::numeric, -0.120::numeric),
      ('easy',        'hard',    0.198::numeric,  0.242::numeric,  0.165::numeric, -0.132::numeric),
      ('average',     'easy',    0.090::numeric,  0.108::numeric,  0.072::numeric, -0.072::numeric),
      ('average',     'medium',  0.100::numeric,  0.120::numeric,  0.080::numeric, -0.080::numeric),
      ('average',     'hard',    0.110::numeric,  0.132::numeric,  0.088::numeric, -0.088::numeric),
      ('hard',        'easy',    0.036::numeric,  0.045::numeric,  0.027::numeric, -0.036::numeric),
      ('hard',        'medium',  0.040::numeric,  0.050::numeric,  0.030::numeric, -0.040::numeric),
      ('hard',        'hard',    0.044::numeric,  0.055::numeric,  0.033::numeric, -0.044::numeric),
      ('didnt_know',  'easy',   -0.242::numeric, -0.275::numeric, -0.088::numeric, -0.110::numeric),
      ('didnt_know',  'medium', -0.220::numeric, -0.250::numeric, -0.080::numeric, -0.100::numeric),
      ('didnt_know',  'hard',   -0.198::numeric, -0.225::numeric, -0.072::numeric, -0.090::numeric),
      ('forgot',      'easy',   -0.088::numeric, -0.330::numeric, -0.132::numeric, -0.066::numeric),
      ('forgot',      'medium', -0.080::numeric, -0.300::numeric, -0.120::numeric, -0.060::numeric),
      ('forgot',      'hard',   -0.072::numeric, -0.270::numeric, -0.108::numeric, -0.054::numeric),
      ('too_hard',    'easy',   -0.050::numeric, -0.125::numeric, -0.025::numeric,  0.030::numeric),
      ('too_hard',    'medium', -0.040::numeric, -0.100::numeric, -0.020::numeric,  0.040::numeric),
      ('too_hard',    'hard',   -0.020::numeric, -0.050::numeric, -0.010::numeric,  0.060::numeric)
  ) as coefficients(
    result,
    question_difficulty,
    mastery_delta,
    retrievability_delta,
    stability_delta,
    uncertainty_delta
  )
  where coefficients.result = p_result
    and coefficients.question_difficulty = p_question_difficulty;

$old$,$new$  -- S6: evidence depends on the learner response alone.
  select v.dm,v.dr,v.ds,v.du
  into mastery_delta,retrievability_delta,stability_delta,uncertainty_delta
  from (values
    ('easy',        0.180,  0.220,  0.150, -0.120),
    ('average',     0.100,  0.120,  0.080, -0.080),
    ('hard',        0.040,  0.050,  0.030, -0.040),
    ('didnt_know', -0.220, -0.250, -0.080, -0.100),
    ('forgot',     -0.080, -0.300, -0.120, -0.060),
    ('too_hard',   -0.040, -0.100, -0.020,  0.040)
  ) v(response,dm,dr,ds,du)
  where v.response=p_result;

$new$);
 execute ddl;
 if (select md5(prosrc) from pg_proc where oid='public.apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'::regprocedure) is distinct from 'c5c485cd42edf1dcb662801dc59bedd0' then raise exception 'S6 mismatch: apply_user_concept_evidence(uuid,uuid,text,text,timestamptz,text)'; end if;
 f:='public.select_next_study_question_hardened(uuid,boolean)'::regprocedure;
 select prosrc,pg_get_functiondef(oid) into strict src,ddl from pg_proc where oid=f;
 if md5(src)<>'7b78d7e2869bdbaea2370503e1a93943' then raise exception 'Unexpected S5 body: %',f; end if;
 ddl:=replace(ddl,$old$        traversal.minimum_attempt_count,
        abs(
          case question.difficulty
            when 'easy' then 0
            when 'medium' then 1
            when 'hard' then 2
          end
          -
          case
            when concept.is_unseen then 1
            when concept.mastery_estimate < 0.40::double precision then 0
            when concept.mastery_estimate <= 0.75::double precision then 1
            else 2
          end
        ) as difficulty_distance
$old$,$new$        traversal.minimum_attempt_count
$new$);
 ddl:=replace(ddl,$old$        ranked.difficulty_distance,
$old$,$new$$new$);
 ddl:=replace(ddl,$old$      selected.session_latest_position as overall_session_latest_position,
      case question.difficulty
        when 'easy' then 0
        when 'medium' then 1
        when 'hard' then 2
      end as difficulty_number,
      case
        when selected.is_unseen then 1
        when selected.last_result = 'too_hard' then 0
        when selected.last_result = 'forgot' then
          case
            when selected.live_retrievability < 0.45::double precision then 0
            else 1
          end
        when selected.last_result = 'didnt_know' then 0
        when (
          0.65::double precision * selected.mastery_estimate
          + 0.35::double precision * selected.live_retrievability
        ) < 0.40::double precision then 0
        when (
          0.65::double precision * selected.mastery_estimate
          + 0.35::double precision * selected.live_retrievability
        ) <= 0.72::double precision then 1
        else 2
      end as target_difficulty_number
$old$,$new$      selected.session_latest_position as overall_session_latest_position
$new$);
 ddl:=replace(ddl,$old$      abs(pool.difficulty_number - pool.target_difficulty_number),
      case
        when pool.difficulty_number <= pool.target_difficulty_number then 0
        else 1
      end,
$old$,$new$$new$);
 ddl:=replace(ddl,$old$        'target_difficulty_number', selected.target_difficulty_number,
$old$,$new$        'target_difficulty_number', null,
$new$);
 execute ddl;
 if (select md5(prosrc) from pg_proc where oid='public.select_next_study_question_hardened(uuid,boolean)'::regprocedure) is distinct from 'a8d58be37ecb249e3198bb1696ae9a62' then raise exception 'S6 mismatch: select_next_study_question_hardened(uuid,boolean)'; end if;
end $migration$;
commit;
