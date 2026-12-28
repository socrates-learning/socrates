// Disposable S6 VM only. Run once per newly installed local synthetic fixture.
import { readFileSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { preservationFingerprint } from '../scripts/reconcile-account-deletions.mjs';

assert.equal(process.env.DOCKER_HOST, 'unix://' + process.cwd() + '/.git/v6/config/colima/s6/docker.sock');
const argv = ['exec','-i','s5db','psql','-XqAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'];
const sql = input => execFileSync('docker',argv,{input,encoding:'utf8'}).trim();
assert.equal(sql("select bool_and(email like '%@example.invalid') from auth.users"), 't');
sql("begin; set local socrates.synthetic='s6';\n" + readFileSync('tests/fixtures/s6-learners.sql','utf8') + `
do $$ begin
 for i in 1..30 loop
  perform pg_temp.respond(i,'average');
  if i<=15 then perform pg_temp.respond(i,'average'); perform pg_temp.respond(i,'average'); end if;
 end loop;
end $$;
commit;`);
const uid = sql("select md5('s6-user-31')::uuid");
const statement = k => `begin;set local role authenticated; set local "request.jwt.claim.sub"='${uid}';
 select public.record_study_session_attempt(md5('s6-session-31')::uuid,q.id,q.concept_id,'average','${k}')
 from questions q join concepts c on q.concept_id=c.id where c.name='Mercury' and q.status='published';
 select pg_sleep(.12);commit;`;
const run = async k => JSON.parse((await promisify(execFile)('docker',[...argv,'-c',statement(k)])).stdout.trim());
const same = randomUUID();
const results = await Promise.all([run(same),run(same),run(randomUUID()),run(randomUUID())]);
assert.deepEqual(results[0],results[1]);
assert.equal(new Set(results.map(r=>r.attempt_id)).size,3);
assert.equal(sql(`select attempts||':'||status from concept_mastery_measurements where user_id='${uid}'`),'3:mastered');
assert.equal(sql(`select count(*) from concept_mastery_attempt_evidence where user_id='${uid}'`),'3');
assert.equal(sql(`select count(*) from review_attempts where user_id='${uid}'`),'3');
console.log('Concurrent duplicate and distinct responses PASS');
const before = preservationFingerprint(sql,[uid]);
sql(`begin;update account_deletion_state set state='pending',requested_at=now(),receipt_hash=repeat('e',64)
 where user_id='${uid}'; delete from auth.users where id='${uid}'; commit;`);
assert.equal(sql(`select state from account_deletion_state where user_id='${uid}'`),'complete');
for(const table of ['concept_mastery_measurements','concept_mastery_attempt_evidence','review_attempts','study_response_submissions']){
 assert.equal(sql(`select count(*) from public.${table} where user_id='${uid}'`),'0');
}
assert.equal(preservationFingerprint(sql,[uid]),before);
console.log('Synthetic purge, recovery projection and unaffected row fingerprints PASS');
