import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {beforeCommunityStudy} from './fixtures/before-community-study.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const moduleText=ts.transpileModule(read('lib/community-batches.ts'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {submitCommunityCards}=await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));

test('Community integration projects only its exact Study Planner changes',()=>{
  const path='components/StudyPlanner.tsx';
  const prior=execFileSync('git',['show','7b79a720f780366164ffa2537578ae834ade6a2e:'+path],{encoding:'utf8'});
  assert.equal(beforeCommunityStudy(path,read(path)),prior);
  assert.notEqual(beforeCommunityStudy(path,read(path).replace('mixedSession','changed')),prior);
});
test('347 Cards resume after partial success without replaying acknowledged batches',async()=>{
  const cards=Array.from({length:347},(_,id)=>({id:String(id)}));
  const saved=new Set(),sizes=[];
  const write=async chunk=>sizes.push(chunk.length);
  await assert.rejects(submitCommunityCards(cards,saved,async chunk=>{
    if(sizes.length===2)throw Error('offline');
    await write(chunk);
  },()=>{}),/offline/);
  assert.equal(saved.size,200);
  await submitCommunityCards(cards,saved,write,()=>{});
  assert.deepEqual(sizes,[100,100,100,47]);
  assert.equal(saved.size,347);
});
test('Multibyte content respects payload and count limits',async()=>{
  const saved=new Set();
  await submitCommunityCards(Array.from({length:128},(_,id)=>({id,answer:'星'.repeat(8000)})),saved,async chunk=>{
    assert.ok(Buffer.byteLength(JSON.stringify(chunk))<950000 && chunk.length<=100);
  },()=>{});
  assert.equal(saved.size,128);
});
test('Community client and migration never call a learning writer or alter selectors',()=>{
  const source=read('components/CommunityStudy.tsx')+read('supabase/150_community_study.sql');
  assert.doesNotMatch(source,/record_(personal_study_attempt|study_session_attempt)|recordPersonalStudyAttempt|select_next_study|update public\.study_sessions/i);
  for(const label of ['Clear','Helpful','Well explained','Incorrect','Incomplete','Confusing'])assert.ok(source.includes(label));
});
