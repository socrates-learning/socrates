// Interactive Mac Studio test worker only. No automatic startup or HTTP listener.
import { pathToFileURL } from 'node:url';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { transport, mailbox, uuid, liveTrialApproved } from './s8-resend.mjs';

function prompt(label) {
  // Never interpolate an answer into AppleScript source, argv, the environment or logs.
  const input = `set answer to text returned of (display dialog "Socrates S8 test — ${label}" default answer "" with hidden answer buttons {"Cancel", "Continue"} default button "Continue")
try
 if (the clipboard as text) is answer then set the clipboard to ""
end try
return answer`;
  return execFileSync('/usr/bin/osascript',['-'],{input,stdio:['pipe','pipe','ignore'],encoding:'utf8'}).trim();
}

export function trialStep(payload) {
  if (process.env.DOCKER_CONTEXT || process.env.DOCKER_HOST !== 'unix://'+process.cwd()+'/.git/v6/config/colima/s6/docker.sock')
    throw Error('Isolated trial required');
  // Fixed SQL with COPY data on stdin. Only synthetic Inbox data reaches Postgres.
  const input = `begin;
set local statement_timeout='5s';
set local socrates.synthetic='s8';
create temporary table request(data text) on commit drop;
copy request from stdin;
${Buffer.from(JSON.stringify(payload)).toString('base64')}
\\.
select correspondence.mail_step(convert_from(decode(data,'base64'),'UTF8')::jsonb) from request;
commit;
`;
  return JSON.parse(execFileSync('docker',['exec','-i','s86db','psql','-XqAt','-U','postgres','-v','ON_ERROR_STOP=1'],
    { input, stdio:['pipe','pipe','ignore'],encoding:'utf8',timeout:10000 }));
}

async function run() {
  // Locked until account billing, DNS and both domain capabilities are confirmed.
  if (!liveTrialApproved) throw Error('External mail is disabled');
  const [, , mode, thread, learnerId, adminId] = process.argv;
  if (!['--start-approved-trial','--resume-approved-trial'].includes(mode) ||
    process.env.DOCKER_CONTEXT || process.env.DOCKER_HOST !== 'unix://'+process.cwd()+'/.git/v6/config/colima/s6/docker.sock')
    throw Error('Isolated profile required');
  [thread,learnerId,adminId].forEach(uuid);
  const file = '.git/info/s8-trial-recipients.json';
  const metadata = lstatSync(file);
  if (realpathSync(file) !== process.cwd()+'/'+file || !metadata.isFile() ||
      metadata.uid !== process.getuid() || (metadata.mode & 0o077) !== 0)
    throw Error('Private trial routing required');
  const recipients = JSON.parse(readFileSync(file,'utf8'));
  const learner = mailbox(recipients.correspondent);
  const admin = mailbox(recipients.notifications);
  if (learner === admin) throw Error('Separate mailboxes required');
  const binding = createHash('sha256').update(JSON.stringify([thread,learnerId,adminId,learner,admin])).digest('hex');
  const step = data => trialStep({...data,binding});
  const sendKey = prompt('Socrates domain sending key');
  const readKey = prompt('Socrates retrieval key');
  if (![sendKey,readKey].every(key=>/^re_[a-zA-Z0-9_-]+$/.test(key))) throw Error('Invalid settings');
  const worker = transport({sendKey,readKey,admin,learner,step});
  if (mode === '--start-approved-trial') step({op:'start',thread,learner:learnerId,admin:adminId});
  for (let i=0;i<80;i++) {
    await worker.reconcile();
    if (await worker.deliver()) console.log('Test delivery accepted by provider.');
    await sleep(15000);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run().catch(()=>{ console.error('Trial stopped. Check consent, queue state, provider access and limits before resuming.'); process.exitCode=1; });
