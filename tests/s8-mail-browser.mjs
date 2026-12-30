import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
// Opt-in only. Requires the isolated Studio trial launcher and disposable synthetic database.
const root=process.cwd();
if(process.env.DOCKER_CONTEXT || process.env.DOCKER_HOST!=='unix://'+root+'/.git/v6/config/colima/s6/docker.sock')
 throw Error('Isolated synthetic profile required');
const dir=mkdtempSync(root+'/.next/s8-chrome-');
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--use-mock-keychain','--password-store=basic','--disable-features=HttpsUpgrades','--user-data-dir='+dir,'--disable-sync','--disable-background-networking','--disable-component-update','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let buffer='',id=0,sessionId;
const callbacks=new Map();
chrome.stdio[4].setEncoding('utf8').on('data',s=>{
 buffer+=s;
 while(buffer.includes('\0')){
 const i=buffer.indexOf('\0'),r=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);
 if(callbacks.has(r.id)){callbacks.get(r.id)(r);callbacks.delete(r.id)}
 }
});
function rpc(method,params={}){return new Promise((resolve,reject)=>{
 if(method!=='Runtime.evaluate')console.log(method);const timer=setTimeout(()=>reject(Error('Timeout '+method)),45000);
 callbacks.set(++id,r=>{clearTimeout(timer);if(r.error)reject(Error(method));else resolve(r.result)});
 chrome.stdio[3].write(JSON.stringify({method,id,params,sessionId})+'\0');
})}
async function js(expression){const r=await rpc('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('UI action failed');return r.result.value}
async function wait(expression){for(let i=0;i<100;i++){if(await js(expression).catch(()=>false))return;await pause(125)}console.log(await js('[location.pathname,document.title,document.querySelectorAll("button").length,document.querySelectorAll("[role=alert]").length]'));throw Error('Missing '+expression)}
const go=async path=>{await rpc('Page.navigate',{url:'http://127.0.0.1:55460'+path});await wait('location.pathname==='+JSON.stringify(path)+'&&document.readyState==="complete"');await pause(450)};
const find=label=>'[...document.querySelectorAll("button")].find(b=>b.innerText.trim()==='+JSON.stringify(label)+')';
const click=async label=>{await wait('!!'+find(label));await js(find(label)+'.click()')};
async function auth(role){
 const helper=spawn(process.execPath,['.git/info/s6/s86/review.cjs',role],{stdio:['ignore','pipe','ignore']});
 await new Promise((resolve,reject)=>{helper.stdout.on('data',s=>{if(s.toString().includes('55462'))resolve()});helper.once('exit',()=>reject(Error('local sign in failed')))});
 await rpc('Page.navigate',{url:'http://127.0.0.1:55462/review'});
 await wait('location.port==="55460"&&document.readyState==="complete"');await pause(500)
}
try{
 const {targetId}=await rpc('Target.createTarget',{url:'about:blank'});
 sessionId=(await rpc('Target.attachToTarget',{targetId,flatten:true})).sessionId;
 const {execFileSync}=await import('node:child_process');
 const {randomUUID,createHmac}=await import('node:crypto');
 const {trialStep}=await import(root+'/scripts/s8-mail-worker.mjs');
 const {transport}=await import(root+'/scripts/s8-resend.mjs');
 const sql=input=>execFileSync('docker',['exec','-i','s86db','psql','-U','postgres','-XqAt','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8',stdio:['pipe','pipe','ignore']}).trim();
 const binding='b'.repeat(64),step=data=>trialStep({...data,binding});
 await auth('admin');await go('/admin/inbox');
 await wait('!!document.querySelector("#admin-tab-inbox")');
 await wait('!![...document.querySelectorAll("label")].find(l=>l.innerText.includes("Email alerts"))');
 await js('[...document.querySelectorAll("label")].find(l=>l.innerText.includes("Email alerts")).click()');
 await pause(750);
 const admin=sql("select user_id from user_roles r join auth.users u on u.id=r.user_id join correspondence.preferences p on p.actor=u.id where r.role='admin' and p.alerts order by u.created_at desc limit 1");
 const main=sessionId;
 sessionId=undefined;const blank=await rpc('Target.createBrowserContext');const fresh=await rpc('Target.createTarget',{url:'about:blank',browserContextId:blank.browserContextId});
 sessionId=(await rpc('Target.attachToTarget',{targetId:fresh.targetId,flatten:true})).sessionId;
 await auth('learner');
 await go('/account');await click('Help & Feedback');
 await wait('!!document.querySelector("dialog[open] textarea")');
 await js(`{const d=document.querySelector('dialog[open]');d.querySelector('select').value='Technical Support';d.querySelector('textarea').value='S86 synthetic correspondence check';d.querySelector('input[type=checkbox]').click();d.querySelector('form').requestSubmit()}`);
 await wait('document.body.innerText.includes("Your message reached")');
 console.log('Authenticated learner submission passed');
 const [thread,learner]=sql("select c.thread,c.owner_id from correspondence.contact c join public.admin_inbox_messages m on m.id=c.thread where m.content='S86 synthetic correspondence check' order by c.consent_at desc limit 1").split('|');
 assert.equal(step({op:'start',thread,learner,admin}),true);
 const sent=[];
 const mailbox='trial@example.invalid',alerts='notice@example.invalid';
 const inbound=randomUUID();
 const mock=transport({sendKey:'test-send',readKey:'test-read',learner:mailbox,admin:alerts,step,pause:async()=>{},request:async(url,init)=>{
  if(init.method==='POST'){const id=randomUUID();sent.push({...JSON.parse(init.body),id});return Response.json({id})}
  if(url.includes('/receiving?'))return Response.json({data:[{id:inbound}]});
  if(url.endsWith('/receiving/'+inbound))return Response.json({id:inbound,from:mailbox,to:[sent[1].reply_to],authentication:{dkim:'pass',dmarc:'pass'},headers:{'in-reply-to':'<thread@example.invalid>'},text:'Synthetic external response'});
  const msg=sent.find(s=>url.endsWith('/'+s.id));
  return Response.json({...msg,last_event:'delivered',message_id:'<thread@example.invalid>',reply_to:[msg.reply_to]});
 }});
 assert.ok(await mock.deliver());assert.deepEqual(sent[0].to,[alerts]);
 sessionId=main;
 await go('/admin/inbox');
 await wait('document.body.innerText.includes("External test email")');
 const open=async()=>{await wait('!!document.querySelector("button[aria-pressed]")');await js('document.querySelector("button[aria-pressed]").click()');await wait('!!document.querySelector("#inbox-reply")')};
 await open();
 await wait('document.body.innerText.includes("S86 synthetic correspondence check")');
 const fill=async(id,body)=>js(`{const t=document.querySelector('#${id}');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'${body}');t.dispatchEvent(new Event('input',{bubbles:true}))}`);
 await fill('inbox-admin-notes','PRIVATE MARKER');
 await click('Save Changes');await wait('document.body.innerText.includes("Changes saved.")');
 await fill('inbox-reply','Synthetic reply');await click('Send Reply');
 await wait('document.body.textContent.includes("Test email · queued")');
 assert.ok(await mock.deliver());assert.deepEqual(sent[1].to,[mailbox]);assert.equal(sent[1].text,'Synthetic reply');
 const signatureKey=Buffer.alloc(32,7);
 const raw=Buffer.from(JSON.stringify({type:'email.received',data:{email_id:inbound}}));
 const timestamp=String(Math.floor(Date.now()/1000));
 const mac=createHmac('sha256',signatureKey).update('sample.'+timestamp+'.').update(raw).digest('base64');
 const headers=new Headers({'svix-id':'sample','svix-timestamp':timestamp,'svix-signature':'v1,'+mac});
 for(let attempt=0;attempt<2;attempt++) await mock.webhook(raw,headers,'whsec_'+signatureKey.toString('base64'));
 await mock.reconcile();
 assert.ok(await mock.deliver());assert.deepEqual(sent[2].to,[alerts]);
 assert.ok(!JSON.stringify(sent).includes('PRIVATE MARKER'));
 await click('Reload messages');
 await wait('document.body.textContent.includes("Test email · delivered") && document.body.innerText.includes("Synthetic external response")');
 assert.equal(sql("select count(*) from correspondence.entry where thread='"+thread+"' and direction='in'"),'1');
 console.log('Browser roundtrip, status, notifications, note isolation and replay PASS');
}finally{
 chrome.kill();await pause(600);rmSync(dir,{recursive:true,force:true});
}
