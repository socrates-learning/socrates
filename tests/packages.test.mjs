import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeS12 } from './fixtures/before-s12.mjs';
import { preservationFingerprint } from '../scripts/reconcile-account-deletions.mjs';
const read = path => readFileSync(path,'utf8');
const sql = read('supabase/149_synthetic_packages.sql');
const ui = read('components/Packages.tsx');

test('S12 requires explicit activation and the Community integration trigger',()=>{
  assert.match(ui,/SOCRATES_PRIVATE_CATALOG === '1'/);
  assert.match(sql,/a.id=p.member and a.email_confirmed_at is not null/);
  assert.match(sql,/Requires S9 and Community 148/);
  assert.match(sql,/create trigger package_integration after update of state on community.items/);
  assert.match(ui,/NEXT_PUBLIC_PACKAGE_PILOT === 'synthetic'/);
  for(const endpoint of ['http://127.0.0.1:55471','http://127.0.0.1:55470']) assert.ok(ui.includes(endpoint));
  assert.match(read('docs/s12-community.patch'),/tab==='My submissions' && <ContributionProgress/);
  for(const path of ['components/creator/CreatorStudioChrome.tsx','app/account/page.tsx','scripts/reconcile-account-deletions.mjs']){
    const real=read(path);
    const before=beforeS12(path,real);
    assert.notEqual(before,real);
    assert.equal(beforeS12(path,real+'unexpected'),before+'unexpected');
  }
});

test('S12 pilot has no purchase path, topic grants or public enrollment',()=>{
  assert.match(sql,/source<>'Purchase'/);
  assert.match(sql,/if data \?\| array\['topic','topics','price','purchase'\]/);
  assert.doesNotMatch(sql,/insert into packages\.pilot/i);
  assert.match(sql,/on conflict do nothing returning user_id,library_id/);
  assert.match(sql,/unique\(member,package,source\)/);
  assert.match(sql,/primary key\(package,item\)/);
  assert.match(sql,/community\.current_outcomes/);
  assert.doesNotMatch(sql,/update public\.(review_attempts|study_sessions|study_goals|questions|concepts)/i);
});

test('S12 recovery excludes the deleted member, preserves unrelated records and anonymizes actions',()=>{
  const target='departing';
  const signature=(history,awards)=>preservationFingerprint(q=>{
    if(q.includes("schemaname='packages'"))return 't';
    if(q.includes('packages."history"'))return JSON.stringify(history);
    if(q.includes('packages."awards"'))return JSON.stringify(awards);
    if(q.includes('exists(select from pg_tables'))return 'f';
    return '[]';
  },new Set([target]));
  const retained={member:'peer',actor:null};
  const original=signature([{...retained,actor:target},{member:target}], [{member:target}]);
  assert.deepEqual(original,signature([retained],[]));
  assert.notDeepEqual(original,signature([],[]));
  assert.notDeepEqual(original,signature([retained],[{member:'peer'}]));
});

test('S12 recognition runs on final integration and preserves retry evidence',()=>{
  assert.match(sql,/after update of state on community.items/);
  assert.match(sql,/old.state='Accepted' and new.state='Integrated'/);
  assert.match(sql,/apply_rule\(k,u,job.version,job.rule,job.item,job.member\)/);
  assert.match(sql,/Reconcile pending integrations before retirement/);
  assert.ok(read('scripts/reconcile-account-deletions.mjs').includes('from packages.pending'));
});
test('S12 pop-ups keep the title outside the scroll region and label learner history',()=>{
  assert.ok(ui.indexOf('className={styles.bar}')<ui.indexOf('className={styles.scroll}'));
  assert.ok(read('docs/s12-community.patch').includes('className={styles.scroll}'));
  for(const label of ['Qualifying contribution recognized','Package access earned','Administrator granted access','Administrator grant removed','Contribution removed from progress','Contribution reinstated'])assert.ok(ui.includes(label));
  assert.ok(ui.includes('{h.name}') && ui.includes('count automatically'));
});
