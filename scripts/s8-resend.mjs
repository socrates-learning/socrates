// Server-side only. No listener, browser credentials or default recipient.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

export const liveTrialApproved = false;
const domain = 'mail.socratesreviews.com';
const events = new Map(Object.entries({
  delivered:'delivered', delivery_delayed:'delayed', failed:'failed', bounced:'bounced',
  complained:'complained', suppressed:'suppressed', opened:'delivered', clicked:'delivered',
}));
export function uuid(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value))
    throw Error('Invalid mail identifier');
  return value;
}
export function mailbox(value) {
  if (typeof value !== 'string' || value.length > 254 ||
      !/^[a-z0-9_+.-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)) throw Error('Invalid mailbox');
  return value.toLowerCase();
}
const route = ref => 'reply+' + uuid(ref) + '@' + domain;

// Signed events are hints. Re-read canonical provider records before any database change.
export function verifyEvent(raw, headers, secret, now = Date.now()) {
  const id = headers.get('svix-id'), stamp = headers.get('svix-timestamp');
  if (!Buffer.isBuffer(raw) || raw.length > 262144 || !/^whsec_[A-Za-z0-9+/]+=*$/.test(secret)
    || !id || !/^\d{10}$/.test(stamp) || Math.abs(now / 1000 - Number(stamp)) > 300)
    throw Error('Invalid webhook');
  const key = Buffer.from(secret.slice(6),'base64');
  if (key.length < 16) throw Error('Invalid webhook');
  const expected = createHmac('sha256',key).update(id+'.'+stamp+'.').update(raw).digest();
  const valid = (headers.get('svix-signature') ?? '').split(' ').some(part => {
    if (!part.startsWith('v1,')) return false;
    const signature = Buffer.from(part.slice(3),'base64');
    return signature.length === expected.length && timingSafeEqual(signature,expected);
  });
  if (!valid) throw Error('Invalid webhook');
  const { type, data } = JSON.parse(raw.toString('utf8'));
  if (type !== 'email.received' && !(typeof type === 'string' && type.startsWith('email.') && events.has(type.slice(6)))) return null;
  return { received:type === 'email.received', id:uuid(data.email_id) };
}

export function replyText(message, sender, reference, parent) {
  const from = message.from?.match(/^[^<>\r\n,]*<([^<>]+)>$/)?.[1] ?? message.from;
  const headers = Object.entries(message.headers ?? {});
  const get = name => headers.filter(([k])=>k.toLowerCase()===name).map(([,v])=>v);
  const refs = get('in-reply-to');
  if (!/^<[^<>\s]+@[^<>\s]+>$/.test(parent) || refs.length !== 1 || refs[0] !== parent ||
    message.authentication?.dmarc !== 'pass' || message.authentication?.dkim !== 'pass' ||
    from?.toLowerCase() !== sender || message.to?.length !== 1 ||
    message.to[0].toLowerCase() !== route(reference) || message.cc?.length || message.bcc?.length ||
    get('auto-submitted').some(v=>v!=='no') || get('list-id').length || message.attachments?.length ||
    typeof message.text !== 'string' || message.text.includes('\0')) return null;
  const body = message.text.trim();
  return body && body.length <= 4000 ? body : null;
}

export function transport({ sendKey, readKey, learner, admin, step, request, pause = sleep }) {
  const live = !request;
  if (live && !liveTrialApproved) throw Error('External mail is disabled');
  request ??= fetch;
  let quotaBlocked = false;
  if (!sendKey || !readKey || sendKey === readKey || mailbox(learner) !== learner ||
      mailbox(admin) !== admin || learner === admin) throw Error('Dedicated trial settings required');
  async function api(path, data, id) {
    await pause(650);
    const headers = {Authorization:'Bearer '+(data ? sendKey : readKey), 'User-Agent':'Socrates-S8/1'};
    if (data) Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':'s8/'+uuid(id)});
    if (data && (quotaBlocked || !await step({op:'authorize',id}))) throw Error('Dispatch withheld');
    const res = await request('https://api.resend.com/emails'+path,{
      method:data ? 'POST':'GET', headers, body:data && JSON.stringify(data),
      redirect:'error', signal:AbortSignal.timeout(10000),
    });
    // Provider usage includes traffic that never matched an approved conversation.
    const day = res.headers.get('x-resend-daily-quota');
    const month = res.headers.get('x-resend-monthly-quota');
    if ((day !== null && (!/^\d+$/.test(day) || Number(day)>=90)) ||
        (month !== null && (!/^\d+$/.test(month) || Number(month)>=2900)) ||
        (live && data && (day === null || month === null)) || res.status===429) quotaBlocked=true;
    if (!res.ok) throw Error('Mail provider HTTP '+res.status);
    return res.json();
  }
  async function deliver() {
    if (quotaBlocked) throw Error('Sending paused for quota review');
    const job = await step({op:'claim'});
    if (!job) return false;
    const data = {
      from:(job.notice ? 'notifications':'support')+'@'+domain,
      to:[job.notice ? admin : learner], subject:job.subject, text:job.text,
      ...(!job.notice && {reply_to:route(job.reference)}),
    };
    const result = await api('',data,job.id);
    if (!await step({op:'accept',id:job.id,provider:uuid(result.id)})) throw Error('Reconcile delivery');
    return true;
  }
  async function reconcile(hint) {
    const jobs = await step({op:'list'});
    const parents = new Map();
    for (const job of jobs) {
      if (hint && !hint.received && hint.id !== job.provider) continue;
      const sent = await api('/'+uuid(job.provider));
      if (sent.id !== job.provider || sent.to?.length !== 1 || sent.to[0] !== (job.reply ? learner : admin))
        throw Error('Delivery mismatch');
      const state = events.get(sent.last_event);
      if (state && state !== job.state) await step({op:'status',id:job.id,provider:job.provider,state});
      if (job.reply && sent.message_id && sent.reply_to?.length === 1 && sent.reply_to[0] === route(job.reference)
        && !['failed','bounced','suppressed','complained'].includes(state)) parents.set(sent.message_id,job);
    }
    if (!parents.size || (hint && !hint.received)) return;
    const ref = parents.values().next().value.reference;
    const batch = hint ? {data:[{id:hint.id}]} :
      await api('/receiving?limit=10&to='+encodeURIComponent(route(ref)));
    if (batch.has_more || batch.data.length > 10) throw Error('Trial volume exceeded');
    for (const item of batch.data.slice().reverse()) {
      const msg = await api('/receiving/'+uuid(item.id));
      if (msg.id !== item.id) throw Error('Receipt mismatch');
      for (const [parent, job] of parents) {
        const text = replyText(msg,learner,ref,parent);
        if (text) await step({op:'receive',id:job.id,provider:job.provider,reference:ref,event:item.id,text});
      }
    }
  }
  return { deliver, reconcile, async webhook(raw, headers, secret) {
    const hint = verifyEvent(raw,headers,secret);
    if (hint) await reconcile(hint);
  }};
}
