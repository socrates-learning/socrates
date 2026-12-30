'use client';

import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ContributionProgress } from './Packages';
import styles from './CommunityPilot.module.css';

export const communityEnabled = process.env.SOCRATES_PRIVATE_CATALOG === '1' || (
  process.env.NEXT_PUBLIC_COMMUNITY_PILOT === 'synthetic'
  && process.env.NEXT_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:55471'
  && process.env.NEXT_PUBLIC_SITE_URL === 'http://127.0.0.1:55470'
);

type Copy = { prompt: string; answer: string; citation: string };
type Card = Copy & { id: string; library: string; libraryName: string; topics: string[]; names: string[]; blocked: boolean };
type Contribution = Copy & { id: string; kind: string; library: string; card?: string; target?: string };
type Item = Contribution & {
  revision: number; state: string; libraryName: string;
  events?: { outcome: string; feedback: string; revision: number }[];
  ratings?: { action: string; reason: string; comment: string }[];
};
type Concept = { id: string; name: string; library: string; libraryName: string; version: string };
type Overview = { admin: boolean; cards?: Card[]; items?: Item[]; concepts?: Concept[]; sources?: {id:string;name:string}[] };
type Send = (op: string, data: object) => Promise<boolean>;
const consent = 'private-submission-v1';
const sourceTypes = ['Add source','Correct citation','Outdated reference','Supporting evidence'];
const reasons = ['Accuracy','Clarity','Answer quality','Relevance','References','Duplication'];

function Preview({copy}: {copy: Copy}) {
  return <div className={styles.copy}><strong>{copy.prompt}</strong><p>{copy.answer}</p>
    {copy.citation && <small>Reference · {copy.citation}</small>}</div>;
}

function Confirm({children}: {children: string}) {
  return <><label className={styles.check}><input type="checkbox" required />
    <span>I confirm these copies are for Administrator review, possible private Trial and official Library integration.</span></label>
    <button type="submit">{children}</button></>;
}

function Share({view,send}: {view: Overview; send: Send}) {
  const [scope,setScope] = useState('Share This');
  const [topic,setTopic] = useState('');
  const [children,setChildren] = useState(false);
  const [selection,setSelection] = useState<string[]>([]);
  const [preview,setPreview] = useState(false);
  const [references,setReferences] = useState<string[]>([]);
  const [search,setSearch] = useState('');
  const cards = view.cards || [];
  const submitted = new Set(view.items?.map(i=>i.card));
  const topics = new Map(cards.flatMap(c=>c.topics.map((id,index)=>[id,c.libraryName+' · '+c.names.slice(0,index+1).join(' / ')] as const)));
  const available = cards.filter(c=>!c.blocked && !submitted.has(c.id));
  const scoped = available.filter(c=>scope!=='Share this Topic' || (children ? c.topics.includes(topic) : c.topics.at(-1)===topic));
  const chosen = scoped.filter(c=>selection.includes(c.id));
  const shown = preview ? chosen : scoped.filter(c=>(c.prompt+' '+c.names.join(' ')).toLowerCase().includes(search.toLowerCase()));
  const batch = chosen.map(c=>({id:c.id,library:c.library,kind:'Card',prompt:c.prompt,answer:c.answer,citation:references.includes(c.id)?c.citation:''}));
  const reset = ()=>{setSelection([]);setReferences([]);setSearch('')};
  return <form onSubmit={e=>{e.preventDefault();if(preview)void send('submit',{consent,batch})}}>
    {preview ? <><h3>Review {chosen.length} saved {chosen.length===1?'Card':'Cards'}</h3>
      <p>Only the text below and Library will be sent. Remove names, private information and restricted material before sharing.</p></> :
    <>
      <label>Sharing scope<select value={scope} onChange={e=>{reset();setScope(e.target.value)}}>
        {['Share This','Share this Topic','Share all eligible Cards'].map(s=><option key={s}>{s}</option>)}</select></label>
      {scope==='Share this Topic' && <><label>Topic<select value={topic} onChange={e=>{reset();setTopic(e.target.value)}}>
        <option value="">Choose a Topic</option>{[...topics].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <label className={styles.check}><input type="checkbox" checked={children} onChange={e=>{reset();setChildren(e.target.checked)}} />Include subtopics</label></>}
      <p>Only saved standalone Cards. Cards with images and previously submitted Cards are excluded. Private notes and activity stay private.</p>
      <input type="search" aria-label="Search saved Cards" placeholder="Search saved Cards" value={search} onChange={e=>setSearch(e.target.value)}/>
      {scope!=='Share This' && <div className={styles.row}><button type="button" onClick={()=>setSelection(shown.slice(0,100).map(c=>c.id))}>Select {Math.min(100,shown.length)} shown</button>
        <button type="button" onClick={reset}>Clear</button><small>Up to 100 per submission</small></div>}
    </>}
    {!shown.length && <p>No eligible Cards in this selection.</p>}
    {[...new Set(shown.map(c=>c.library))].map(l=><section key={l}><h3>{shown.find(c=>c.library===l)?.libraryName}</h3>
      {shown.filter(c=>c.library===l).map(c=>preview ? <Preview key={c.id} copy={batch.find(b=>b.id===c.id)!}/> :
      <div key={c.id} className={styles.copy}>
        <label className={styles.check}><input type={scope==='Share This'?'radio':'checkbox'} name="cards" checked={selection.includes(c.id)}
          onChange={e=>{setSelection(e.target.checked ? scope==='Share This' ? [c.id] : [...selection,c.id] : selection.filter(id=>id!==c.id))}}/>
          <span><strong>{c.prompt}</strong><br/>{c.names.join(' / ')}</span></label>
        {selection.includes(c.id) && c.citation && <label className={styles.check}><input type="checkbox" checked={references.includes(c.id)}
          onChange={e=>setReferences(e.target.checked?[...references,c.id]:references.filter(id=>id!==c.id))}/>Include reference · {c.citation}</label>}
      </div>)}</section>)}
    {preview ? <><button type="button" onClick={()=>setPreview(false)}>Back to selection</button><Confirm>Submit for review</Confirm></> :
      <button type="button" disabled={!chosen.length || chosen.length>100} onClick={()=>setPreview(true)}>Review selection ({chosen.length})</button>}
  </form>;
}

function Edit({view,item,send}: {view:Overview; item?:Item; send:Send}) {
  const [kind,setKind]=useState(item?.kind || sourceTypes[0]);
  const [target,setTarget]=useState(item?.target || '');
  const [prompt,setPrompt]=useState(item?.prompt || '');
  const [answer,setAnswer]=useState(item?.answer || '');
  const [citation,setCitation]=useState(item?.citation || '');
  const [preview,setPreview]=useState(false);
  const concept=view.concepts?.find(c=>c.id===target && (!item || c.library===item.library));
  const card=kind==='Card';
  const copy={prompt,answer,citation};
  return <form onSubmit={e=>{
    e.preventDefault();
    if(!preview){setPreview(true);return}
    void send(item?'revise':'submit',{id:item?.id,revision:item?.revision,consent,concept:concept?.id,version:concept?.version,
      batch:[{...copy,kind,id:item?.card,library:item?.library || concept?.library}]});
  }}>
    <h3>{item?'Revise submission':'Sourceror'}</h3>
    {preview ? <><p>{kind} · {concept?.name} · {concept?.libraryName || item?.libraryName}</p><Preview copy={copy}/>
      <button type="button" onClick={()=>setPreview(false)}>Edit copy</button><Confirm>Submit for review</Confirm></> : <>
      {!item && <><label>Contribution<select value={kind} onChange={e=>setKind(e.target.value)}>{sourceTypes.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Official Concept<select required value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose a Concept</option>
        {view.concepts?.map(c=><option key={c.library+c.id} value={c.id}>{c.libraryName} · {c.name}</option>)}</select></label></>}
      <label>{card?'Question':'Source title'}<textarea required maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
      <label>{card?'Answer':'Claim, correction or supporting evidence'}<textarea required maxLength={8000} value={answer} onChange={e=>setAnswer(e.target.value)}/></label>
      <label>{card?'Optional reference':'Citation · author, edition, page or public URL'}<textarea required={!card} maxLength={1500} value={citation} onChange={e=>setCitation(e.target.value)}/></label>
      <button type="submit">Review copy</button></>}
  </form>;
}

function Trial({item,send}:{item:Item;send:Send}) {
  const [open,setOpen]=useState(false);
  const [action,setAction]=useState('');
  const needsReason=action==='Needs improvement'||action==='Report a problem';
  return <form onSubmit={e=>{
    e.preventDefault();const f=new FormData(e.currentTarget);
    void send('rate',{id:item.id,revision:item.revision,action,reason:f.get('reason'),feedback:f.get('feedback')});
  }}>
    <small>{item.libraryName} · Does not affect your progress</small>
    <h3>{item.prompt}</h3>
    {open ? <><p>{item.answer}</p>{item.citation && <small>{item.citation}</small>}
      <label>How is this Card?<select value={action} required onChange={e=>setAction(e.target.value)}>
        <option value="">Choose an assessment</option>{['Ready as written','Needs improvement','Report a problem'].map(t=><option key={t}>{t}</option>)}</select></label>
      {needsReason && <label>Reason<select name="reason" required><option value="">Choose a reason</option>{reasons.map(t=><option key={t}>{t}</option>)}</select></label>}
      <label>Optional feedback for reviewers<textarea name="feedback" maxLength={600}/></label>
      <button type="submit">Send evaluation</button></> : <button type="button" onClick={()=>setOpen(true)}>Show answer</button>}
    <button type="button" onClick={()=>void send('rate',{id:item.id,revision:item.revision,action:'Skip'})}>Skip</button>
  </form>;
}

function Decision({view,item,send}:{view:Overview;item:Item;send:Send}) {
  const [action,setAction]=useState('');
  const [target,setTarget]=useState(item.target||'');
  const concepts=view.concepts?.filter(c=>c.library===item.library);
  const concept=concepts?.find(c=>c.id===target);
  const actions:Record<string,string[]> = {
    Submitted:[item.kind==='Card'?'Trial':'Accepted','Changes requested','Rejected'],
    Trial:['Accepted','Changes requested','Suspended','Rejected'],
    Accepted:['Integrated','Changes requested','Suspended','Rejected'],
    Suspended:['Changes requested','Rejected']
  };
  const labels:Record<string,string>={Trial:'Approve for Trial',Accepted:'Approve for official integration',Integrated:'Integrate into official Library',Suspended:'Suspend',Rejected:'Reject','Changes requested':'Request corrections'};
  return <>
    {item.ratings?.length ? <section><h3>Community evaluations</h3>{item.ratings.map((r,j)=><p key={j}>{[r.action,r.reason,r.comment].filter(Boolean).join(' · ')}</p>)}</section> : null}
    {concept && <p>Concept · {concept.name}</p>}
    {actions[item.state] && <form onSubmit={e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      void send('review',{id:item.id,revision:item.revision,state:item.state,action,confirmed:f.get('confirmed')==='on',feedback:f.get('feedback'),concept:concept?.id,version:concept?.version,source:f.get('source')});
    }}>
      <label>Decision<select required value={action} onChange={e=>setAction(e.target.value)}><option value="">Choose next step</option>
        {actions[item.state].map(s=><option value={s} key={s}>{labels[s]}</option>)}</select></label>
      {action==='Integrated' && (item.kind==='Card' ? <label>Publish a short-answer Question in<select required value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">Choose an official Concept</option>{concepts?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label> :
        <label>Add a reviewed source note without overwriting prior citations<select name="source"><option value="">Create attributed source</option>{view.sources?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>)}
      <label>Feedback visible to contributor<textarea name="feedback" required={['Rejected','Changes requested','Suspended'].includes(action)} maxLength={600}/></label>
      {['Trial','Accepted','Integrated'].includes(action) && <label className={styles.check} key={action}><input type="checkbox" name="confirmed" required/>I checked accuracy, clarity, answer quality, relevance, duplicates, privacy and references for this revision.</label>}
      <button type="submit" disabled={!action}>{labels[action]||'Record decision'}</button>
    </form>}
  </>;
}

function Queue({view,send}:{view:Overview;send:Send}) {
  const [filter,setFilter]=useState('');
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState('');
  const items=view.items||[];
  const active=items.find(i=>i.id===selected);
  if(active) return <>
    <button type="button" onClick={()=>setSelected('')}>← All submissions</button>
    <p>{active.libraryName} · {active.kind} · Revision {active.revision} · {active.state}</p>
    <Preview copy={active}/>
    {active.events?.map(e=><p key={e.outcome+e.revision}><small>Revision {e.revision} · {e.outcome}</small> {e.feedback}</p>)}
    {view.admin ? <Decision item={active} view={view} send={send}/> : <>
      {active.state==='Changes requested' && <Edit view={view} item={active} send={send}/>}
      {!['Withdrawn','Integrated','Rejected'].includes(active.state) && <button type="button" onClick={()=>{
        if(window.confirm('Withdraw this submission and remove it from review and Trial? Your original Card stays private.'))
          void send('withdraw',{id:active.id,revision:active.revision});
      }}>Withdraw submission</button>}
    </>}
  </>;
  const visible=items.filter(i=>(!filter||filter===i.state)&&[i.prompt,i.libraryName,i.kind].join(' ').toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className={styles.row}><input type="search" aria-label="Search submissions" placeholder="Search submissions" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Filter status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All statuses</option>
      {[...new Set(items.map(i=>i.state))].map(s=><option key={s}>{s}</option>)}</select></div>
    {!visible.length && <p>No submissions to show.</p>}
    {visible.map(i=><button type="button" key={i.id} className={styles.item} onClick={()=>setSelected(i.id)}>
      <strong>{i.prompt}</strong><small>{i.kind} · {i.libraryName} · {i.state} · v{i.revision}</small></button>)}
  </>;
}

export default function CommunityPilot({trial=false,admin=false,className}:{trial?:boolean;admin?:boolean;className?:string}) {
  const ref=useRef<HTMLDialogElement>(null);
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [view,setView]=useState<Overview>();
  const [tab,setTab]=useState('My submissions');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [serial,setSerial]=useState(0);
  if(!communityEnabled)return null;
  const title=trial?'Community / Trial Content':admin?'Community review':'Community';
  const send:Send=async(op,body)=>{
    if(lock.current)return false;
    lock.current=true;setBusy(true);setError('');setNotice('');
    let saved=false;
    try {
      if(op!=='view'){
        const {error:failure}=await supabase.rpc('community_pilot',{op,data:body});
        if(failure){setError(failure.code==='P0001'?failure.message:'Action unavailable. Refresh and check your access.');return false}
        saved=true;setNotice(op==='rate'?'Evaluation recorded.':op==='withdraw'?'Submission withdrawn.':'Saved.');
        setTab('My submissions');setView(undefined);
      }
      const {data,error:failure}=await supabase.rpc('community_pilot',{op:'view',data:{mode:trial?'trial':'creator'}});
      if(failure)throw failure;
      setView(data);setSerial(x=>x+1);
      ref.current?.scrollTo(0,0);
      return true;
    } catch {setError(saved?'Saved. Reopen to refresh.':'Community unavailable. Check your access.');return false}
    finally{lock.current=false;setBusy(false)}
  };
  return <>
    <button className={className||styles.entry} type="button" onClick={()=>{
      setView(undefined);setTab('My submissions');ref.current?.showModal();void send('view',{});
    }}>{title}</button>
    <dialog ref={ref} className={trial ? `${styles.dialog} ${styles.trial}` : styles.dialog} aria-label={title} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>setView(undefined)}>
      <div className={styles.bar}><div><small>Private Community</small><h2>{title}</h2></div>
        <button type="button" disabled={busy} onClick={()=>ref.current?.close()}>Close</button></div>
      <div className={styles.scroll}>
      {error && <p role="alert">{error}</p>}
      <div role="status">{busy?'Loading…':notice}</div>
      <fieldset key={serial} disabled={busy}>
        {view && (trial ? view.items?.length ? <Trial item={view.items[0]} send={send}/> : <p>No more vetted Cards to evaluate.</p> :
        <>
          {!view.admin && <div className={styles.row}>{['My submissions','Share','Sourceror'].map(t=>
            <button type="button" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setError('');setNotice('')}}>{t}</button>)}</div>}
          {!view.admin && tab==='My submissions' && <ContributionProgress/>}
          {tab==='Share'?<Share view={view} send={send}/>:tab==='Sourceror'?<Edit view={view} send={send}/>:<Queue view={view} send={send}/>}
        </>)}
      </fieldset>
      </div>
    </dialog>
  </>;
}

