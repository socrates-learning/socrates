// Only for the disposable internal S9 clone with Community fixtures, never a hosted database.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
assert.equal(process.env.DOCKER_HOST,'unix://'+process.cwd()+'/.git/v6/config/colima/s6/docker.sock');
assert.equal(execFileSync('docker',['inspect','s9db','--format','{{.HostConfig.NetworkMode}}'],{encoding:'utf8'}).trim(),'mobile144rc');
const args=['exec','-i','s9db','psql','-U','postgres','-XqAt','-v','ON_ERROR_STOP=1'];
function sql(input) {
  return new Promise((resolve,reject)=>{
    const child=spawn('docker',args);
    let out='',err='';
    child.stdout.on('data',b=>out+=b);
    child.stderr.on('data',b=>err+=b);
    child.on('exit',code=>code?reject(Error(err)):resolve(out.trim()));
    child.stdin.end(input);
  });
}
assert.equal(await sql("select bool_and(email like '%@example.invalid' and email is not null) from auth.users"),'t');
const u=randomUUID(),d=randomUUID();
const asUser="set request.jwt.claim.sub='"+u+"';";
const s=await sql(`
do $$ declare l uuid;t uuid;q jsonb;sid uuid;begin
select n.library_id,n.id into strict l,t from library_nodes n join libraries b on b.id=n.library_id where b.name='S5 Demonstration' and n.name='Solar system';
perform set_config('request.jwt.claim.sub',(select user_id::text from user_roles where role='admin' limit 1),true);
insert into auth.users(id,email,email_confirmed_at) values('${u}','${u}@example.invalid',now());
insert into user_roles(user_id,role) values('${u}','learner');
insert into user_libraries(user_id,library_id,is_primary,assigned_by) values('${u}',l,true,auth.uid());
insert into community.pilot(member,library) values('${u}',l);
perform set_config('request.jwt.claim.sub','${u}',true);
insert into study_decks(id,user_id,library_id,name,is_active,cram_mode) values('${d}','${u}',l,'Rotation test',true,false);
insert into user_study_node_selections(user_id,library_id,node_id,deck_id) values('${u}',l,t,'${d}');
sid:=start_study_session('${d}',50);
for i in 1..9 loop
 q:=select_next_study_question_hardened(sid,true);
 perform record_study_session_attempt(sid,(q->>'question_id')::uuid,(q->>'concept_id')::uuid,'easy',gen_random_uuid());
end loop;
end $$;
select id from study_sessions where user_id='${u}' and ended_at is null;`);
assert.match(s,/^[0-9a-f-]{36}$/);
const data={deck:d,session:s};
const rpc=(op,body)=>sql(asUser+`begin; select community_pilot('${op}','${JSON.stringify(body)}');select pg_sleep(.25);commit;`);
const offers=await Promise.all([rpc('offer',data),rpc('offer',data)]);
assert.equal(offers.filter(Boolean).length,1);
const {id,revision,token}=JSON.parse(offers.find(Boolean));
const rate=()=>rpc('rate',{...data,id,revision,token,action:'Helpful'});
const results=await Promise.allSettled([rate(),rate()]);
assert.equal(results.filter(r=>r.status==='fulfilled'&&r.value==='true').length,1);
assert.match(results.find(r=>r.status==='rejected').reason.message,/no longer available/);
assert.equal(await sql("select count(*) from community.ratings where reviewer='"+u+"'"),'1');
assert.equal(await sql("select count(*) from review_attempts where user_id='"+u+"'"),'9');
console.log('Concurrent requests produced one offer and one rating, preserving nine attempts');
