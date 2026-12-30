import {beforeMobile} from './fixtures/before-mobile.mjs';
import {beforeS12} from './fixtures/before-s12.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {beforeS9} from './fixtures/before-s9.mjs';
import {beforeS11} from './fixtures/before-s11.mjs';
import {preservationFingerprint} from '../scripts/reconcile-account-deletions.mjs';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('S11 historical projections remove only the reviewed additions',()=>{
  for (const path of ['components/StudyPlanner.tsx','components/creator/CreatorStudioChrome.tsx','scripts/reconcile-account-deletions.mjs']){
    const source=beforeMobile(path,beforeS12(path,read(path)));
    const prior=beforeS11(path,source);
    assert.notEqual(source,prior);
    // Combined S8 fixtures also carry the approved Study feedback handoff.
    const base=path.endsWith('StudyPlanner.tsx') && source.includes('reportRequest.current')
      ? '262236819c2c0e0822ebab69e8b57c503d62f61c' : '39b4cd6b4429c77ff5747a031308ad1b251688c9';
    const released=execFileSync('git',['show',base+':'+path],{encoding:'utf8'});
    assert.equal(base.startsWith('2622368') ? beforeS9(path,prior) : prior,released);
    assert.notEqual(beforeS11(path,source+'unexpected'),prior);
  }
});

test('Community requires explicit activation and cannot record learning activity',()=>{
  const client=read('components/CommunityPilot.tsx');
  assert.match(client,/NEXT_PUBLIC_COMMUNITY_PILOT === 'synthetic'/);
  assert.match(client,/127\.0\.0\.1:55471/);
  assert.match(client,/127\.0\.0\.1:55470/);
  assert.deepEqual([...new Set([...client.matchAll(/supabase\.rpc\('([^']+)'/g)].map(m=>m[1]))],['community_pilot']);
  const migration=read('supabase/148_community_pilot.sql');
  assert.doesNotMatch(migration,/record_.*attempt|study_sessions|peer_stats|mastery_measurements|insert into community\.pilot/i);
  assert.match(migration,/public\.save_question_with_format/);
  assert.match(client,/SOCRATES_PRIVATE_CATALOG === '1'/);
  assert.match(read('next.config.ts'),/VERCEL_ENV === 'production' && process.env.SOCRATES_PRIVATE_FEATURES === 'enabled'/);
  assert.match(migration,/p.member=u and p.library=l and a.email_confirmed_at is not null/);
  assert.match(migration,/data->'confirmed'\) is distinct from 'true'::jsonb/);
  assert.ok(client.includes('private-submission-v1') && migration.includes('private-submission-v1'));
  assert.match(migration,/public\.is_admin\(\)/);
  assert.match(migration,/content_media_placements/);
});

test('independent reconciliation protects unrelated Community records and permits only targeted deletion',()=>{
  const tables={
    items:[{id:1,owner_id:'a'},{id:2,owner_id:'b'}],
    versions:[{item:1,prompt:'removed'},{item:2,prompt:'retained'}],
    ratings:[{item:1,reviewer:'b'},{item:2,reviewer:'a'},{item:2,reviewer:'c'}],
    events:[{item:1,actor:'b'},{item:2,actor:'a',outcome:'Trial'}],
    pilot:[{member:'a'},{member:'b'}],
  };
  const sql=s=>s.startsWith('select exists') ? (s.includes("'community'")?'t':'f') :
    JSON.stringify(tables[s.match(/community\."(\w+)"/)?.[1]]||[]);
  const fingerprint=()=>preservationFingerprint(sql,['a']);
  const initial=fingerprint();
  tables.items.shift();tables.versions.shift();tables.pilot.shift();
  tables.ratings.splice(0,2);tables.events.shift();tables.events[0].actor=null;
  assert.equal(fingerprint(),initial);
  for(const rows of Object.values(tables)){
    const row=rows.pop();
    assert.notEqual(fingerprint(),initial);
    rows.push(row);
  }
});

