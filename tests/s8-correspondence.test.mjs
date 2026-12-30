import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { filterInboxMessages, saveInboxMessage, INBOX_CATEGORIES } from '../lib/admin-inbox.ts';
import { beforeS8, beforeCorrespondence } from './fixtures/before-themes.mjs';
import { transport, tick } from '../scripts/s8-simulator.mjs';

test('S8 historical projection accepts only the exact reviewed edits',()=>{
  for (const file of ['components/StudyPlanner.tsx','components/application-shell/SocratesShell.tsx','app/admin/users/AdminUsers.module.css','app/account/page.tsx','app/admin/users/AdminWorkspace.tsx','app/admin/users/AdminInbox.tsx']) {
    const current=beforeCorrespondence(file,readFileSync(file,'utf8'));
    assert.equal(beforeS8(file,current),execFileSync('git',['show','061798ff54b8cfd40b2bdc5735e0b317b2b679d7:'+file],{encoding:'utf8'}));
    assert.equal(beforeS8(file,current+'extra'),current+'extra');
  }
});

test('S8 search includes incoming and outgoing text and preserves category/status filtering',()=>{
  assert.deepEqual([...INBOX_CATEGORIES].sort(),['Account Assistance','Content Correction','Feature Suggestion','New Topic','Other','Technical Support']);
  const row={subject:'General',content:'Test',category:'Other',status:'New',history:[{body:'Help with library'},{body:'Select Biology'}]};
  assert.deepEqual(filterInboxMessages([row],'biology','Other','New'),[row]);
  assert.deepEqual(filterInboxMessages([row],'LIBRARY','',''),[row]);
  assert.deepEqual(filterInboxMessages([row],'biology','','Resolved'),[]);
  assert.deepEqual(filterInboxMessages([row],'biology','New Topic',''),[]);
});

test('official dismissal uses revision checked review, never permanent deletion',async()=>{
  const id=randomUUID(),revision=randomUUID();
  const rpc=async(name,args)=>{
    assert.equal(name,'review_question_feedback');
    assert.deepEqual(args,{p_id:id,p_dismiss:true,p_admin_notes:'Private',p_status:'Resolved',p_expected_revision:revision});
    return {data:{id,revision:randomUUID(),subject:'Report',content:'Error',source:'official_question',sender_name:null,sender_contact:null,
      category:'Content Correction',question_id:randomUUID(),topic_id:null,status:'Resolved',admin_notes:'Private',submitted_at:new Date().toISOString(),updated_at:new Date().toISOString()}};
  };
  assert.equal((await saveInboxMessage({rpc},id,{notes:'Private',status:'Resolved',revision,dismiss:true})).status,'Resolved');
});

test('correspondence simulation refuses a non-synthetic runtime and has no provider credential fallback',()=>{
  assert.equal(transport.externalDelivery,false);
  assert.equal(transport.project,'socrates');
  assert.equal(transport.domain,'mail.socratesreviews.com');
  assert.ok(Object.isFrozen(transport));
  const old=process.env.DOCKER_HOST;
  try { process.env.DOCKER_HOST='invalid';assert.throws(tick,/Isolated synthetic/); }
  finally { if(old===undefined)delete process.env.DOCKER_HOST;else process.env.DOCKER_HOST=old; }
});

test('official reporting reuses an uncertain request but releases the identity after confirmation',()=>{
  const code=readFileSync('components/StudyPlanner.tsx','utf8');
  const start=code.indexOf('if (reportRequest.current?.payload !== payload)');
  assert.ok(start>0);
  const block=code.slice(start,code.indexOf('setIsStudyCardFeedbackSent(true)',start));
  assert.match(block,/crypto\.randomUUID\(\)[\s\S]*p_request_id: reportRequest.current.id[\s\S]*if \(error\)[\s\S]*return;\s*\}[\s\S]*reportRequest.current = null;/);
  assert.equal(block.match(/reportRequest.current = null/g).length,1);
});
