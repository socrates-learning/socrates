import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { recordEvent, runMail } from '../scripts/s87-mail.mjs';

const basic = {ticket:randomUUID(),sendKey:'fake-send',readKey:'fake-read',pause:async()=>{}};
const job = (notice=false)=>({id:randomUUID(),lease:randomUUID(),notice,reference:randomUUID(),
  subject:'Subject',text:'Test',notes:'PRIVATE',to:randomUUID()+'@example.invalid'});
const headers={'x-resend-daily-quota':'5','x-resend-monthly-quota':'10'};

test('signed delivery, bounce, suppression and complaint persist only event IDs and kinds',async()=>{
  const key=Buffer.alloc(32,4), secret='whsec_'+key.toString('base64');
  for (const kind of ['delivered','delivery_delayed','bounced','suppressed','complained','failed','received']) {
    const provider=randomUUID(), stamp=Math.floor(Date.now()/1000);
    const raw=Buffer.from(JSON.stringify({type:'email.'+kind,data:{email_id:provider,extra:'PRIVATE'}}));
    const mac=createHmac('sha256',key).update('x.'+stamp+'.').update(raw).digest('base64');
    const h=new Headers({'svix-id':'x','svix-timestamp':String(stamp),'svix-signature':'v1,'+mac});
    assert.equal(await recordEvent(raw,h,secret,async p=>{
      assert.deepEqual(p,{op:'event',provider,kind}); return true;
    }),204);
    assert.equal(await recordEvent(raw,h,secret,async()=>null),503);
    assert.equal(await recordEvent(Buffer.concat([raw,Buffer.from(' ')]),h,secret,assert.fail),401);
  }
});

test('multi-account sends use current envelopes, stable keys, no notes and a bounded tick',async()=>{
  const jobs=[job(),job(true),job(),job(true),job()];
  const sent=[];
  const step=async p=>{
    if(p.op==='claim') return jobs[sent.length];
    if(p.op==='next') return null;
    if(p.op==='accept') assert.equal(p.stop,false);
    return true;
  };
  const request=async(url,init)=>{
    const j=jobs[sent.length];
    assert.equal(url,'https://api.resend.com/emails');
    assert.equal(init.headers.Authorization,'Bearer fake-send');
    assert.equal(init.headers['Idempotency-Key'],'s87/'+j.id);
    assert.equal(init.redirect,'error');
    assert.deepEqual(JSON.parse(init.body),{to:[j.to],text:j.text,subject:j.subject,
      from:(j.notice?'notifications':'support')+'@mail.socratesreviews.com',
      ...(!j.notice && {reply_to:'reply+'+j.reference+'@mail.socratesreviews.com'})});
    sent.push(j.id);
    return Response.json({id:randomUUID()},{headers});
  };
  assert.equal(await runMail({...basic,step,request}),204);
  assert.equal(sent.length,4);
});

test('unknown, simulated or withdrawn dispatch cannot send',async()=>{
  for(const deny of ['start','authorize']) {
    const step=async p=>p.op==='claim'?job():p.op==='next'?null:p.op!==deny;
    const run=runMail({...basic,step,request:assert.fail});
    if(deny==='start') assert.equal(await run,403);
    else await assert.rejects(run,/Withheld/);
  }
});
test('provider limits, missing counters and ambiguous outcomes stop the batch',async()=>{
  for (const h of [{},{...headers,'x-resend-daily-quota':'90'},{...headers,'x-resend-monthly-quota':'2900'},429,503]){
    const calls=[];
    const step=async p=>{calls.push(p); return p.op==='next'?null:p.op==='claim'?job():true;};
    const request=async()=>typeof h==='number'?new Response('',{status:h}):Response.json({id:randomUUID()},{headers:h});
    const run=runMail({...basic,step,request});
    if(typeof h==='number'){
      await assert.rejects(run,/Provider unavailable/);
      assert.equal(calls.some(p=>p.op==='block'),h===429);
      assert.ok(!calls.some(p=>p.op==='accept'));
    }else{await run;assert.equal(calls.at(-1).stop,true);}
    assert.equal(calls.filter(p=>p.op==='claim').length,1);
  }
});
test('provider reconciliation binds exact incoming parent and preserves adverse events',async()=>{
  const j=job(), parent='<msg@example.invalid>';
  const events=['complained','bounced','received','received'].map(kind=>({kind,provider:randomUUID()}));
  let index=0;
  const calls=[];
  const step=async p=>{
    if(p.op==='next') return events[index++];
    if(p.op==='claim') return null;
    if(p.op!=='start') calls.push(p);
    return true;
  };
  const request=async(url,init)=>{
    assert.equal(init.headers.Authorization,'Bearer fake-read');
    assert.equal(init.method,'GET');
    const id=events[index-1].provider;
    assert.ok(url.endsWith('/'+id));
    return Response.json(index<=2 ? {id,last_event:'delivered',to:[j.to],message_id:parent} :
      {id,from:j.to,to:['reply+'+j.reference+'@mail.socratesreviews.com'],text:'Return',
        authentication:{dkim:'pass',dmarc:index===3?'pass':'fail'},headers:{'In-Reply-To':parent}});
  };
  await runMail({...basic,step,request});
  assert.deepEqual(calls.map(x=>x.op),['status','status','receive','ignore']);
  assert.equal(calls[0].kind,'complained');
  assert.equal(calls[1].kind,'bounced');
  assert.equal(calls[2].reference,j.reference);
  assert.equal(calls[2].parent,parent);
});

import {loadConceptModule} from './fixtures/concept-media-authoring.mjs';

test('POST route refuses previews, missing configuration, other hosts and forged events before RPC',async()=>{
  const env={VERCEL_ENV:'preview',SOCRATES_MAIL_EPOCH:randomUUID(),SOCRATES_RESEND_SEND:'send-test',
    SOCRATES_RESEND_READ:'read-test',SOCRATES_RESEND_SIGNATURE:'whsec_'+Buffer.alloc(32,1).toString('base64'),
    NEXT_PUBLIC_SUPABASE_URL:'https://ljmiourzsxwhegshtwee.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'local-test'};
  let calls=0;
  const {POST}=loadConceptModule('app/api/correspondence/route.ts',{
    '@/scripts/s87-mail.mjs':{runMail,recordEvent},
  },{process:{env},fetch:async()=>{calls++;return Response.json(null);}});
  const post=(headers={},body='{}')=>POST(new Request('https://www.socratesreviews.com/api/correspondence',{
    method:'POST',headers:{host:'www.socratesreviews.com',...headers},body}));
  assert.equal((await post()).status,404);
  env.VERCEL_ENV='production';
  assert.equal((await post({host:'localhost'})).status,404);
  assert.equal((await post()).status,401);
  assert.equal((await post({'svix-signature':'x'})).status,401);
  assert.equal((await post({'svix-signature':'x'},'x'.repeat(262145))).status,413);
  assert.equal(calls,0);
  assert.equal((await post({'x-socrates-ticket':randomUUID()})).status,403);
  assert.equal(calls,1);
  delete env.SOCRATES_RESEND_READ;
  assert.equal((await post()).status,404);
});
