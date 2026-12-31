-- Existing isolated S9 fixture only. No persisted test data.
begin;
set local plpgsql.check_asserts=on;
do $test$
declare
 lib uuid; node uuid; learner uuid; staff uuid; payload jsonb; result jsonb; first_page jsonb;
 card_id uuid; question_text text; term text; candidate jsonb; old_prompt text; target jsonb;
begin
 if not exists(select from auth.users) or exists(select from auth.users where email is null or email not like '%@example.invalid')
 then raise exception 'Synthetic only';end if;
 select l.id,n.id into strict lib,node from libraries l join library_nodes n on n.library_id=l.id
 where l.name='S5 Demonstration' and n.name='Solar system';
 select user_id into strict staff from user_roles join user_libraries using(user_id)
 where role='admin' and library_id=lib and user_id not in (select member from community.pilot) limit 1;
 select user_id into strict learner from user_roles join user_libraries using(user_id)
 where role='learner' and library_id=lib and user_id not in (select member from community.pilot) limit 1;
 insert into community.pilot(member,library) values(learner,lib),(staff,lib);
 perform set_config('request.jwt.claim.sub',learner::text,true);
 for n in 1..32 loop
  question_text:=case when n<=3 then format($q$\[Community UAT 2026\-12\-31 \#%s\] What organ pumps blood through the circulatory system?$q$,n)
    else format($q$Community UAT %s %s C:\\Cards\\Notes \alpha$q$,n,repeat('a',184)) end;
  insert into personal_cards(owner_id,library_id,library_node_id,question,answer)
   values(learner,lib,node,question_text,'**Heart**') returning id into card_id;
 end loop;
 select jsonb_build_object('consent','private-submission-v1','batch',jsonb_agg(to_jsonb(c)||'{"kind":"Card"}'))
 into payload from community.cards(learner) c where c.prompt like '%Community UAT%';
 assert community_pilot('submit',payload)='32'::jsonb;
 assert not exists(select from community.versions v join community.items i on v.item=i.id
   join personal_cards c on c.id=i.card where i.owner_id=learner and (v.prompt<>c.question or v.answer<>c.answer));
 begin perform community_pilot('queue','{}');raise exception 'learner accessed queue';
 exception when raise_exception then if sqlerrm<>'Submission unavailable' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 foreach term in array array['2026','2026-12-31','[Community UAT 2026-12-31 #','#','[',']'] loop
  result:=community_pilot('queue',jsonb_build_object('search',term,'topic','Solar system','state','Submitted','category','Unrated','sort','Ranking','page',0));
  assert result->>'count'='3',term;
 end loop;
 assert community_pilot('queue','{"search":"2026-12-31","topic":"Other"}')->>'count'='0';
 assert community_pilot('queue','{"search":"2026-12-31","category":"Clear"}')->>'count'='0';
 assert community_pilot('queue',jsonb_build_object('search',$q$C:\Cards\Notes \alpha$q$))->>'count'='29';
 first_page:=community_pilot('queue','{"search":"community uat","page":0}');
 result:=community_pilot('queue','{"search":"community uat","page":1}');
 assert first_page->>'count'='32' and jsonb_array_length(first_page->'rows')=30 and jsonb_array_length(result->'rows')=2;
 assert not exists(select from jsonb_array_elements(first_page->'rows') a join jsonb_array_elements(result->'rows') b on a->>'id'=b->>'id');
 assert not exists(select from jsonb_array_elements(first_page->'rows') a where length(a->>'prompt')>180 or a?'score');
 perform set_config('request.jwt.claim.sub',learner::text,true);
 select value into strict candidate from jsonb_array_elements(community_pilot('view')->'items') where value->>'prompt' like '%#1%';
 old_prompt:=candidate->>'prompt';
 perform community_pilot('revise',candidate||jsonb_build_object('consent','private-submission-v1','batch',
   jsonb_build_array(jsonb_build_object('id',candidate->'card','kind','Card','library',lib,'prompt',$q$\[Revised \#1\]$q$,'answer','Heart','citation',''))));
 assert (select prompt from community.versions where item=(candidate->>'id')::uuid and revision=1)=old_prompt;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 assert community_pilot('queue','{"search":"2026-12-31"}')->>'count'='2';
 assert community_pilot('queue','{"search":"[Revised #1]"}')->>'count'='1';
 -- Integrate a different synthetic copy through the approved review steps, then roll back.
 select value into strict candidate from jsonb_array_elements(community_pilot('queue','{"search":"2026-12-31"}')->'rows') limit 1;
 perform community_pilot('review',candidate||'{"action":"Accepted","confirmed":true}');
 target:=community_pilot('view','{"mode":"creator"}')->'concepts'->0;
 perform community_pilot('review',candidate||jsonb_build_object('concept',target->'id','version',target->'version',
    'state','Accepted','action','Integrated','confirmed',true));
 assert exists(select from community.events e join question_versions q on q.id=e.official_version
   join question_accepted_answers a on a.question_id=e.official_id
   where e.item=(candidate->>'id')::uuid and q.prompt=candidate->>'prompt' and a.answer_text='**Heart**'
   and q.prompt_format='visual_markdown_v1' and a.answer_format='visual_markdown_v1'
   and q.accepted_answers_snapshot->0->>'answer_format'='visual_markdown_v1');
end $test$;
rollback;
