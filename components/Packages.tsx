'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import styles from './Packages.module.css';

const enabled = process.env.NEXT_PUBLIC_PACKAGE_PILOT === 'synthetic'
  && process.env.NEXT_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:55471'
  && process.env.NEXT_PUBLIC_SITE_URL === 'http://127.0.0.1:55470';

type Option = { id:string; name:string };
type Edition = {
  package:string; version:number; name:string; description:string; terms:string; libraries:string[];
  coverage:string; retired:boolean; pending?:number; revision:number|null; threshold:number|null; kind:string; earned:number;
};
type Grant = {id:string; member:string; package:string; name:string; alias:string; version:number; source:string; coverage:string; terms:string};
type Award = {package:string; event:number; member:string; item:string; rule:number; valid:boolean; alias:string};
type Snapshot = {
  admin:boolean; community:boolean; people:Option[]|null; libraries:Option[]|null;
  catalog:Edition[]|null; grants:Grant[]|null; awards:Award[]|null;
  history:{id:number;name:string;package:string;version:number;rule:number;source:string;action:string;alias:string;reviewer:string;recorded:string}[]|null;
};
type Send = (op:string, data?:Record<string,unknown>)=>void;
async function request(op:string,data:Record<string,unknown>={}):Promise<Snapshot|null> {
  const response=await supabase.rpc('package_pilot',{op,data});
  return response.error ? null : response.data;
}

function Progress({view,inline=false}:{view:Snapshot;inline?:boolean}) {
  const rules=view.catalog?.filter(p=>p.threshold);
  return <section>
    {!inline && <h3>Contribution progress</h3>}
    {!rules?.length && <p>No reward rules published yet.</p>}
    {rules?.map(p=>{
      const goal=p.threshold!;
      const unlocked=view.grants?.find(g=>g.package===p.package && g.source==='Earned');
      return <div key={p.package}>
        <strong>{p.name}</strong>
        <progress aria-label={p.name} max={goal} value={Math.min(p.earned,goal)}/>
        <p>{p.earned} qualifying · {unlocked?'Access earned':p.earned>=goal?'Awaiting reconciliation':(goal-p.earned)+' remaining'}</p>
        <small>Rule {p.revision} · {p.kind==='All'?'All contribution types':p.kind} · {goal} official {goal===1?'integration':'integrations'} required. Earlier awards count.</small>
        {view.awards?.filter(a=>a.package===p.package && !a.valid).map(a=><p key={a.item}>Integration #{a.event} reversed · Rule {a.rule}</p>)}
      </div>;
    })}
    <small>Pending submissions do not count. Qualifying contributions count automatically after official integration. Corrections preserve earned access.</small>
  </section>;
}

// Slot for the S11 My submissions pop-up in combined builds.
export function ContributionProgress() {
  const [view,setView]=useState<Snapshot|null>(null);
  useEffect(()=>{
    let live=true;
    if(enabled) void request('view').then(v=>{if(live)setView(v)});
    return ()=>{live=false};
  },[]);
  if(!view || view.admin) return null;
  return <details className={styles.progress}><summary>Contribution progress · Synthetic</summary><Progress view={view} inline/></details>;
}

function historyLabel(entry: NonNullable<Snapshot['history']>[number]) {
  switch (entry.action) {
    case 'Qualified': return 'Qualifying contribution recognized';
    case 'Granted': return entry.source === 'Earned' ? 'Package access earned' : 'Administrator granted access';
    case 'Removed': return 'Administrator grant removed';
    case 'Reversed': return 'Contribution removed from progress';
    case 'Reinstated': return 'Contribution reinstated';
    default: return entry.action;
  }
}

function MyAccess({view}:{view:Snapshot}) {
  return <>
    <section><h3>Accessible Libraries</h3><p>{view.libraries?.map(l=>l.name).join(' · ')||'None'}</p></section>
    <section><h3>My packages</h3>
      {!view.grants?.length && <p>No package grants yet.</p>}
      {view.grants?.map(g=><div key={g.id}><strong>{g.name} · v{g.version}</strong>
        <p>{g.source} · {g.coverage}</p><small>{g.terms}</small></div>)}
    </section>
    <Progress view={view}/>
    <details><summary>Contribution history</summary>
      {view.history?.map(h=><div className={styles.event} key={h.id}>
        <strong>{historyLabel(h)}</strong>
        <p>{h.name}{h.rule && h.source !== 'Administrator' && ' · Rule '+h.rule}</p>
        <small>{new Date(h.recorded).toLocaleDateString()}</small>
      </div>)}
      {!view.history?.length && <p>No activity yet.</p>}
    </details>
  </>;
}

function Edit({p,view,send}:{p?:Edition;view:Snapshot;send:Send}) {
  return <form onSubmit={e=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    send(p?'edition':'create',{...Object.fromEntries(fields),libraries:fields.getAll('libraries')});
  }}>
    <label>Package name<input required name="name" maxLength={80} defaultValue={p?.name}/></label>
    <label>Description<textarea required name="description" maxLength={500} defaultValue={p?.description}/></label>
    <label>Synthetic access terms<input required name="terms" maxLength={300} defaultValue={p?.terms}/></label>
    <fieldset><legend>Included Libraries</legend>
      {view.libraries?.map(l=><label className={styles.check} key={l.id}>
        <input type="checkbox" name="libraries" value={l.id} defaultChecked={p?.libraries.includes(l.id)}/>{l.name}</label>)}
    </fieldset>
    <small>Whole Libraries only. Existing grants retain their original edition.</small>
    <button type="submit">Publish synthetic edition</button>
  </form>;
}

function Manage({view,send,p,select}:{view:Snapshot;send:Send;p?:Edition;select:(id:string)=>void}) {
  const grants=view.grants?.filter(g=>g.package===p?.package);
  return <>
    <div className={styles.row}>
      <select aria-label="Package" value={p?.package||''} onChange={e=>select(e.target.value)}>
        {view.catalog?.map(x=><option key={x.package} value={x.package}>{x.name} · v{x.version}{x.retired?' · Retired':''}</option>)}
        <option value="">New package</option>
      </select>
      {p && <button type="button" onClick={()=>select('')}>New package</button>}
    </div>
    {!p ? <Edit view={view} send={send}/> : <>
      <section><h3>{p.name}</h3><p>{p.description}</p><p>{p.coverage}</p><small>{p.terms}</small>
        {!p.retired && <details><summary>New edition</summary><Edit p={p} view={view} send={send}/></details>}
      </section>
      <section><h3>Contribution rules</h3>
        <p>{p.threshold?'Rule '+p.revision+' · '+p.kind+' · '+p.threshold+' official '+(p.threshold===1?'integration':'integrations'):'No rule published'}</p>
        {!p.retired && <>
          <details><summary>New rule</summary><form onSubmit={e=>{
            e.preventDefault();send('rule',Object.fromEntries(new FormData(e.currentTarget)));
          }}>
            <label>Eligible integrations<select name="kind" defaultValue={p.kind||'All'}>
              {['All','Card','Add source','Correct citation','Outdated reference','Supporting evidence'].map(x=><option key={x}>{x}</option>)}
            </select></label>
            <label>Synthetic threshold<input type="number" min="1" max="2147483647" name="threshold" required defaultValue={p.threshold||''}/></label>
            <small>Earlier awards remain valid. Reconciliation includes qualifying uncredited pilot history.</small>
            <button type="submit">Publish rule</button>
          </form></details>
          {!!p.pending && <small>Recognition pending. Reconcile integrations to retry.</small>}
          {p.threshold && view.community && <button type="button" onClick={()=>send('collect')}>Reconcile integrations</button>}
        </>}
        {view.awards?.filter(a=>a.package===p.package).map(a=><div className={styles.row} key={a.item}>
          <span>{a.alias} · #{a.event} · Rule {a.rule}</span>
          <button type="button" onClick={()=>send(a.valid?'reverse':'reinstate',{member:a.member,item:a.item})}>{a.valid?'Reverse':'Reinstate'}</button>
        </div>)}
        <small>Adjustments do not remove earned access.</small>
      </section>
      <section><h3>Access grants</h3>
        {grants?.map(g=><div key={g.id} className={styles.row}><span>{g.alias} · {g.source} · v{g.version}</span>
          {g.source==='Administrator' && <button type="button" onClick={()=>send('remove',{member:g.member})}>Remove grant</button>}</div>)}
        {!p.retired && <form className={styles.row} onSubmit={e=>{
          e.preventDefault();send('grant',{member:new FormData(e.currentTarget).get('member')});
        }}>
          <select aria-label="Learner" name="member" required defaultValue="">
            <option value="">Choose learner</option>
            {view.people?.filter(x=>!grants?.some(g=>g.member===x.id && g.source==='Administrator')).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <button type="submit">Grant access</button>
        </form>}
      </section>
      <details><summary>Recent activity</summary><div className={styles.audit} tabIndex={0}>
        {view.history?.filter(h=>h.package===p.package).map(h=><p key={h.id}>
          {new Date(h.recorded).toLocaleString()} · {h.action} {h.source} {h.alias} {h.rule && '· Rule '+h.rule} {h.version && '· v'+h.version} {h.reviewer && '· '+h.reviewer}
        </p>)}
      </div></details>
      {!p.retired && <details><summary>Retire package</summary><p>Stop new grants and keep existing access.</p>
        <button type="button" onClick={()=>send('retire')}>Confirm retirement</button></details>}
    </>}
  </>;
}

export default function Packages({admin=false,className}:{admin?:boolean;className?:string}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [view,setView]=useState<Snapshot|null>(null);
  const [selected,select]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  if(!enabled) return null;
  const p=view?.catalog?.find(x=>x.package===selected);
  const title=admin?'Manage Packages':'My Access';
  async function send(op:string,data:Record<string,unknown>={}) {
    if(busy)return;
    setBusy(true);setNotice('');
    try {
      const next=await request(op,{package:p?.package,version:p?.version,rule:p?.revision,...data});
      if(!next || next.admin!==admin) throw Error();
      setView(next);
      if(op==='create')select(next.catalog?.find(x=>!view?.catalog?.some(y=>x.package===y.package))?.package);
      else if(op==='view')select(next.catalog?.[0]?.package);
      if(op!=='view')setNotice('Synthetic records updated.');
    } catch {setNotice('Unable to update. Check your inputs and pilot access, then reopen to refresh.')}
    finally {setBusy(false)}
  }
  return <>
    <button type="button" className={className||styles.entry} onClick={()=>{setView(null);ref.current?.showModal();void send('view')}}>{title}</button>
    <dialog className={styles.dialog+' '+styles.trial} ref={ref} aria-label={title}>
      <div className={styles.bar}><h2>{title}</h2><button type="button" onClick={()=>ref.current?.close()}>Close</button></div>
      <div className={styles.scroll}>
      <p>Synthetic examples only · No purchases or real rewards</p>
      <div role="status">{busy?'Loading…':notice}</div>
      <fieldset key={[selected,p?.version,p?.revision].join('/')} disabled={busy}>
        {view && (admin?<Manage view={view} send={send} p={p} select={id=>{select(id);setNotice('')}}/>:<MyAccess view={view}/>)}
      </fieldset>
      </div>
    </dialog>
  </>;
}
