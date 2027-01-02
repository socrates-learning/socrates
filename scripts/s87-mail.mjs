// Server-only. All persistent state and authorizations belong to the existing Inbox.
import { setTimeout as sleep } from 'node:timers/promises';
import { mailbox, replyText, uuid, verifyEvent } from './s8-resend.mjs';

const domain = 'mail.socratesreviews.com';
const adverse = ['complained', 'suppressed', 'bounced'];
const statuses = ['sent','delivered','delivery_delayed','failed',...adverse];

export async function recordEvent(raw, headers, secret, step) {
  let hint;
  try { hint = verifyEvent(raw, headers, secret); }
  catch { return 401; }
  if (!hint) return 204;
  const kind = JSON.parse(raw.toString('utf8')).type.slice(6);
  if (kind !== 'received' && !statuses.includes(kind)) return 204;
  return await step({op:'event',provider:hint.id,kind}) ? 204 : 503;
}

function stopForQuota(headers) {
  return [['daily',90],['monthly',2900]].some(([period,limit]) => {
    const value = headers.get('x-resend-'+period+'-quota');
    return !value || !/^\d+$/.test(value) || Number(value)>=Number(limit);
  });
}

export async function runMail({ticket,step,sendKey,readKey,request=fetch,pause=sleep}) {
  if (!sendKey || !readKey || sendKey===readKey || !await step({op:'start',ticket:uuid(ticket)})) return 403;
  const deadline = Date.now()+27000;
  async function api(path,job) {
    await pause(650);
    const headers = {Authorization:'Bearer '+(job ? sendKey : readKey),'User-Agent':'Socrates-S8.7/1'};
    let body;
    if (job) {
      body = JSON.stringify({
        from:(job.notice?'notifications':'support')+'@'+domain,to:[mailbox(job.to)],
        subject:job.subject,text:job.text,
        ...(!job.notice && {reply_to:'reply+'+uuid(job.reference)+'@'+domain}),
      });
      headers['Content-Type']='application/json';
      headers['Idempotency-Key']='s87/'+uuid(job.id);
      if (!await step({op:'authorize',id:job.id,lease:job.lease})) throw Error('Withheld');
    }
    const res=await request('https://api.resend.com/emails'+path,{
      method:job?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      if (res.status===429 || (res.status<500 && res.status!==408 && res.status!==409))
        await step({op:'block'});
      throw Error('Provider unavailable');
    }
    return {data:await res.json(),stop:!!job && stopForQuota(res.headers)};
  }

  for (let i=0; i<8 && Date.now()<deadline; i++) {
    const event=await step({op:'next'});
    if (!event) break;
    const provider=uuid(event.provider);
    const inbound=event.kind==='received';
    const {data}=await api((inbound?'/receiving/':'/')+provider);
    if (data.id!==provider) throw Error('Provider mismatch');
    if (inbound) {
      const reference=data.to?.[0]?.toLowerCase().match(/^reply\+([0-9a-f-]{36})@mail\.socratesreviews\.com$/)?.[1];
      const parent=Object.entries(data.headers??{}).find(([name])=>name.toLowerCase()==='in-reply-to')?.[1];
      const from=(data.from?.match(/^[^<>\r\n,]*<([^<>]+)>$/)?.[1]??data.from)?.toLowerCase();
      let text;
      try { text=replyText(data,mailbox(from),uuid(reference),parent); } catch { text=null; }
      if (!text) await step({op:'ignore',...event});
      else await step({op:'receive',provider,from,reference,parent,text});
    } else {
      if (data.to?.length!==1) throw Error('Unexpected recipient');
      // A later open or delivery must never erase a signed complaint or bounce.
      let kind=adverse.includes(event.kind) ? event.kind : data.last_event;
      if (kind==='delivery_delayed') kind='delayed';
      if (kind==='clicked'||kind==='opened') kind='delivered';
      const parent=data.message_id;
      if (!statuses.includes(data.last_event) && !['clicked','opened'].includes(data.last_event)
          && !adverse.includes(kind)) continue;
      if (kind==='sent' && event.kind!=='check') continue;
      const route=data.reply_to?.length===1 ? data.reply_to[0] : null;
      await step({op:'status',event:event.kind,provider,kind,route,to:mailbox(data.to[0]),parent});
    }
  }
  for (let i=0; i<4 && Date.now()<deadline; i++) {
    const job=await step({op:'claim'});
    if (!job) break;
    const {data,stop}=await api('',job);
    if (!await step({op:'accept',id:job.id,lease:job.lease,provider:uuid(data.id),stop}))
      throw Error('Reconciliation required');
    if (stop) break;
  }
  return 204;
}
