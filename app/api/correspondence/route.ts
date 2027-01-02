import { recordEvent, runMail } from '@/scripts/s87-mail.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

function result(status: number) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

export async function POST(req: Request) {
  const { VERCEL_ENV, SOCRATES_MAIL_EPOCH: epoch, SOCRATES_RESEND_SEND: sendKey,
    SOCRATES_RESEND_READ: readKey, SOCRATES_RESEND_SIGNATURE: signature,
    NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: service } = process.env;
  if (VERCEL_ENV !== 'production' || req.headers.get('host') !== 'www.socratesreviews.com' ||
      url !== 'https://ljmiourzsxwhegshtwee.supabase.co' || !epoch || !service ||
      !sendKey || !readKey || sendKey === readKey || !signature) return result(404);

  async function step(input: object) {
    const res = await fetch(url + '/rest/v1/rpc/mail_step', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { apikey: service!, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json' },
      body: JSON.stringify({p: {...input, epoch}}),
    });
    if (!res.ok) throw Error('Mail operation unavailable');
    return res.json();
  }

  try {
    const ticket = req.headers.get('x-socrates-ticket');
    if (ticket) return result(await runMail({ticket, step, sendKey, readKey}));
    if (!req.headers.has('svix-signature') || !req.body) return result(401);
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 262144) { await reader.cancel(); return result(413); }
      chunks.push(value);
    }
    return result(await recordEvent(Buffer.concat(chunks), req.headers, signature, step));
  } catch {
    return result(503);
  }
}
