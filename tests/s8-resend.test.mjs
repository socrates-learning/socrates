import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { replyText, transport, verifyEvent } from '../scripts/s8-resend.mjs';

const reference=randomUUID(), id=randomUUID(), provider=randomUUID(), event=randomUUID();
const learner='test@example.invalid', admin='admin@example.invalid', parent='<test@example.invalid>';
const to='reply+'+reference+'@mail.socratesreviews.com';
const mail={id:event,authentication:{dkim:'pass',dmarc:'pass'},from:'Test <'+learner+'>',to:[to],
  text:' Thank you ',headers:{'In-Reply-To':parent}};
const options={sendKey:'synthetic-send',readKey:'synthetic-read',learner,admin,pause:async()=>{}};

test('raw signed event requires intact body, fresh timestamp and matching secret',()=>{
  const key=Buffer.alloc(32,3),secret='whsec_'+key.toString('base64');
  const raw=Buffer.from(JSON.stringify({type:'email.received',data:{email_id:event}}));
  const mac=createHmac('sha256',key).update('test.1790000000.').update(raw).digest('base64');
  const headers=new Headers({'svix-id':'test','svix-timestamp':'1790000000','svix-signature':'v1,bad v1,'+mac});
  assert.deepEqual(verifyEvent(raw,headers,secret,1790000000000),{id:event,received:true});
  assert.throws(()=>verifyEvent(Buffer.concat([raw,Buffer.from(' ')]),headers,secret,1790000000000));
  assert.throws(()=>verifyEvent(raw,headers,secret,1790000301000));
  assert.throws(()=>verifyEvent(raw,headers,'whsec_'+Buffer.alloc(32).toString('base64'),1790000000000));
});

test('sender, authentication, conversation and exact parent are independently required',()=>{
  assert.equal(replyText(mail,learner,reference,parent),'Thank you');
  for (const patch of [{from:admin},{authentication:{dkim:'pass'}},{to:[admin]},{cc:[admin]},
    {headers:{'in-reply-to':parent,'Auto-Submitted':'auto-replied'}},{headers:{}},{text:' '},
    {text:'x'.repeat(4001)},{attachments:[{}]}])
    assert.equal(replyText({...mail,...patch},learner,reference,parent),null);
  assert.equal(replyText(mail,learner,randomUUID(),parent),null);
  assert.equal(replyText(mail,learner,reference,'<other@example.invalid>'),null);
});

test('outbound and alerts use separate identities, fixed keys and explicit payload fields',async()=>{
  for (const notice of [true,false]) {
    let accepted=false;
    const worker=transport({...options,step:p=>{
      if(p.op==='authorize') return true;
      if(p.op==='claim') return {notice,reference,id,text:'Synthetic',subject:'Test',notes:'Private'};
      assert.deepEqual(p,{op:'accept',id,provider}); accepted=true; return true;
    },request:async(url,init)=>{
      assert.equal(url,'https://api.resend.com/emails');
      assert.equal(init.headers.Authorization,'Bearer synthetic-send');
      assert.equal(init.headers['Idempotency-Key'],'s8/'+id);
      assert.deepEqual(JSON.parse(init.body),{from:(notice?'notifications':'support')+'@mail.socratesreviews.com',
        to:[notice?admin:learner],text:'Synthetic',subject:'Test',...(!notice&&{reply_to:to})});
      return Response.json({id:provider});
    }});
    await worker.deliver(); assert.ok(accepted);
  }
});

test('polling associates authenticated replies and reconciles delivery without a public endpoint',async()=>{
  const calls=[];
  const worker=transport({...options,step:p=>{
    if(p.op==='list') return [{id,provider,reference,reply:randomUUID(),state:'sent'}];
    calls.push(p);
  },request:async(url,init)=>{
    assert.equal(init.headers.Authorization,'Bearer synthetic-read');
    assert.equal(init.method,'GET');
    if(url.endsWith('/'+provider)) return Response.json({id:provider,message_id:parent,reply_to:[to],to:[learner],last_event:'delivered'});
    if(url.endsWith('/receiving/'+event)) return Response.json(mail);
    assert.ok(url.endsWith('to='+encodeURIComponent(to)));
    return Response.json({data:[{id:event}]});
  }});
  await worker.reconcile();
  assert.deepEqual(calls,[{op:'status',id,provider,state:'delivered'},{op:'receive',id,provider,reference,event,text:'Thank you'}]);
});

test('rate limit never records success or leaks provider body',async()=>{
  const worker=transport({...options,step:p=>{if(p.op==='authorize')return true;assert.equal(p.op,'claim');return {id,notice:true};},
    request:async()=>new Response('private',{status:429})});
  await assert.rejects(worker.deliver(),{message:'Mail provider HTTP 429'});
});

test('worker stays locked and final consent check prevents network dispatch',async()=>{
  const {liveTrialApproved}=await import('../scripts/s8-resend.mjs');
  assert.equal(liveTrialApproved,false);
  assert.throws(()=>transport(options),/disabled/);
  let calls=0;
  const worker=transport({...options,step:p=>p.op==='claim'?{id,reference,notice:false}:false,
    request:async()=>{calls++;}});
  await assert.rejects(worker.deliver(),/withheld/);
  assert.equal(calls,0);
});

test('provider usage freezes new claims while retaining the accepted provider receipt',async()=>{
  for(const header of ['x-resend-daily-quota','x-resend-monthly-quota']){
    const ops=[];
    const worker=transport({...options,step:p=>{ops.push(p.op);return p.op==='claim'?{id,notice:true}:true;},
      request:async()=>Response.json({id:provider},{headers:{[header]:'2999'}})});
    assert.equal(await worker.deliver(),true);
    await assert.rejects(worker.deliver(),/quota/);
    assert.deepEqual(ops,['claim','authorize','accept']);
  }
});
