'use client';

import {PersonalCardField} from './creator/PersonalCardField';
import {CommunityCardText} from './CommunityCardText';
import {cardMarkdownSummary, questionMarkdownSummary} from './MarkdownContent';
import {submitCommunityCards,type ShareCopy} from '@/lib/community-batches';
import {positive,negative} from './CommunityStudy';
import { useEffect, useRef, useState } from 'react';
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
  totals?: Summary[];
  ratings?: { action: string; reason: string; comment: string }[];
};
type Concept = { id: string; name: string; library: string; libraryName: string; version: string };
type Overview = { participation?:{total:number;month:number;agreement:number|null;compared:number|null}; admin: boolean; cards?: Card[]; items?: Item[]; concepts?: Concept[]; sources?: {id:string;name:string}[] };
type Send = (op: string, data: object) => Promise<boolean>;
const consent = 'private-submission-v1';
const sourceTypes = ['Add source','Correct citation','Outdated reference','Supporting evidence'];
function summary(copy: {kind:string; prompt:string}) {
  return copy.kind==='Card' ? cardMarkdownSummary(copy.prompt) : copy.prompt;
}
function Preview({copy}: {copy: Copy & {kind:string}}) {
  return <div className={styles.copy}>
    {copy.kind==='Card' ? <>
      <CommunityCardText as="strong" source={copy.prompt}/>
      <CommunityCardText as="p" source={copy.answer}/>
    </> : <><strong>{copy.prompt}</strong><p>{copy.answer}</p></>}
    {copy.citation && <small>Reference · {copy.citation}</small>}</div>;
}

function Confirm({children}: {children: string}) {
  return <><label className={styles.check}><input type="checkbox" required />
    <span>I confirm these copies are for private Community evaluation, Administrator review and possible official Library integration.</span></label>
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
  const cards = view.cards||[];
  const submitted = new Set(view.items?.map(i=>i.card));
  const topics = new Map(cards.flatMap(c=>c.topics.map((id,index)=>[id,c.libraryName+' · '+c.names.slice(0,index+1).join(' / ')] as const)));
  const available = cards.filter(c=>!c.blocked && !submitted.has(c.id));
  const matches=available.filter(c=>scope!=='Share this Topic' || (children ? c.topics.includes(topic) : c.topics.at(-1)===topic));
  const scoped=[...new Map(matches.map(c=>[c.id,c])).values()];
  const selected=new Set(selection);
  const chosen = scoped.filter(c=>selected.has(c.library+c.id));
  const shown = preview ? chosen : scoped.filter(c=>!search || (cardMarkdownSummary(c.prompt)+' '+c.names.join(' ')).toLowerCase().includes(search.toLowerCase()));
  const batch = chosen.map(c=>({id:c.id,library:c.library,kind:'Card',prompt:c.prompt,answer:c.answer,citation:references.includes(c.id)?c.citation:''}));
  const byId=new Map(batch.map(b=>[b.id,b]));
  const reset = ()=>{setSelection([]);setReferences([]);setSearch('')};
  return <form onSubmit={e=>{e.preventDefault();if(preview)void send('submit',{consent,batch})}}>
    {preview ? <><h3>Review {chosen.length} saved {chosen.length===1?'Card':'Cards'}</h3>
      <p>Only the text below, Library and associated official Topics will be shared. Remove names, private information and restricted material before sharing.</p></> :
    <>
      <label>Sharing scope<select value={scope} onChange={e=>{reset();setScope(e.target.value)}}>
        {['Share This','Share selected Cards','Share this Topic','Share all eligible Cards'].map(s=><option key={s}>{s}</option>)}</select></label>
      {scope==='Share this Topic' && <><label>Topic<select value={topic} onChange={e=>{reset();setTopic(e.target.value)}}>
        <option value="">Choose a Topic</option>{[...topics].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <label className={styles.check}><input type="checkbox" checked={children} onChange={e=>{reset();setChildren(e.target.checked)}} />Include subtopics</label></>}
      <p>Only saved standalone Cards. Cards with images and previously submitted Cards are excluded. Private notes and activity stay private.</p>
      <input type="search" aria-label="Search saved Cards" placeholder="Search saved Cards" value={search} onChange={e=>setSearch(e.target.value)}/>
      {scope!=='Share This' && <div className={styles.row}><button type="button" onClick={()=>setSelection(shown.map(c=>c.library+c.id))}>Select {shown.length} shown</button>
        <button type="button" onClick={reset}>Clear</button><small>{chosen.length} selected · Batches of up to 100</small></div>}
    </>}
    {!shown.length && <p>No eligible Cards in this selection.</p>}
    {[...new Set(shown.map(c=>c.library))].map(l=><section key={l}><h3>{shown.find(c=>c.library===l)?.libraryName}</h3>
      {shown.filter(c=>c.library===l).map(c=>preview ? <Preview key={c.id} copy={byId.get(c.id)!}/> :
      <div key={c.id} className={styles.copy}>
        <label className={styles.check}><input type={scope==='Share This'?'radio':'checkbox'} name="cards" checked={selected.has(c.library+c.id)}
          onChange={e=>{setSelection(e.target.checked ? scope==='Share This' ? [c.library+c.id] : [...selection,c.library+c.id] : selection.filter(id=>id!==c.library+c.id))}}/>
          <span><strong>{cardMarkdownSummary(c.prompt)}</strong><br/>{c.names.join(' / ')}</span></label>
        {selected.has(c.library+c.id) && c.citation && <label className={styles.check}><input type="checkbox" checked={references.includes(c.id)}
          onChange={e=>setReferences(e.target.checked?[...references,c.id]:references.filter(id=>id!==c.library+c.id))}/>Include reference · {c.citation}</label>}
      </div>)}</section>)}
    {preview ? <><button type="button" onClick={()=>setPreview(false)}>Back to selection</button><Confirm>Submit for review</Confirm></> :
      <button type="button" disabled={!chosen.length} onClick={()=>setPreview(true)}>Review selection ({chosen.length})</button>}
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
  const [editingPrompt,setEditingPrompt]=useState(false);
  const [editingAnswer,setEditingAnswer]=useState(false);
  const ready=!!prompt.trim() && !!answer.trim() && !editingPrompt && !editingAnswer;
  return <form onSubmit={e=>{
    e.preventDefault();
    if(!ready)return;
    if(!preview){setPreview(true);return}
    void send(item?'revise':'submit',{id:item?.id,revision:item?.revision,consent,concept:concept?.id,version:concept?.version,
      batch:[{...copy,kind,id:item?.card,library:item?.library || concept?.library}]});
  }}>
    <h3>{item?'Revise submission':'Sourceror'}</h3>
    {preview ? <><p>{kind} · {concept?.name} · {concept?.libraryName || item?.libraryName}</p><Preview copy={{...copy,kind}}/>
      <button type="button" onClick={()=>setPreview(false)}>Edit copy</button><Confirm>Submit for review</Confirm></> : <>
      {!item && <><label>Contribution<select value={kind} onChange={e=>setKind(e.target.value)}>{sourceTypes.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Official Concept<select required value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose a Concept</option>
        {view.concepts?.map(c=><option key={c.library+c.id} value={c.id}>{c.libraryName} · {c.name}</option>)}</select></label></>}
      {card ? <>
        <PersonalCardField label="Question" value={prompt} onChange={setPrompt} maxLength={4000} onComposing={setEditingPrompt}/>
        <PersonalCardField label="Answer" value={answer} onChange={setAnswer} maxLength={8000} onComposing={setEditingAnswer}/>
      </> : <>
        <label>Source title<textarea required maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
        <label>Claim, correction or supporting evidence<textarea required maxLength={8000} value={answer} onChange={e=>setAnswer(e.target.value)}/></label>
      </>}
      <label>{card?'Optional reference':'Citation · author, edition, page or public URL'}<textarea required={!card} maxLength={1500} value={citation} onChange={e=>setCitation(e.target.value)}/></label>
      <button type="submit" disabled={!ready}>Review copy</button></>}
  </form>;
}

function Decision({view,item,send}:{view:Overview;item:Item;send:Send}) {
  const [action,setAction]=useState('');
  const [target,setTarget]=useState(item.target||'');
  const concepts=view.concepts?.filter(c=>c.library===item.library);
  const concept=concepts?.find(c=>c.id===target);
  // Official Questions and standalone Cards have distinct readers. Keep the reviewed text intact.
  const incompatible=action==='Integrated' && item.kind==='Card' && [item.prompt,item.answer].some(
    source=>cardMarkdownSummary(source)!==questionMarkdownSummary(source,'visual_markdown_v1')
  );
  const comments=item.ratings?.filter(r=>r.reason || r.comment);
  const actions:Record<string,string[]> = {
    Submitted:['Accepted','Changes requested',...(item.kind==='Card'?['Suspended']:[]),'Rejected'],
    Trial:['Accepted','Changes requested','Suspended','Rejected'],
    Accepted:['Integrated','Changes requested','Suspended','Rejected'],
    Suspended:['Changes requested','Rejected']
  };
  const labels:Record<string,string>={Accepted:'Approve for official integration',Integrated:'Integrate into official Library',Suspended:'Suspend',Rejected:'Reject','Changes requested':'Request corrections'};
  return <>
    {comments?.length ? <section><h3>Reviewer comments</h3>{comments.map((r,j)=><p key={j}>{[r.action,r.reason,r.comment].filter(Boolean).join(' · ')}</p>)}</section> : null}
    {concept && <p>Concept · {concept.name}</p>}
    {actions[item.state] && <form onSubmit={e=>{
      e.preventDefault();
      if(incompatible)return;
      const f=new FormData(e.currentTarget);
      void send('review',{id:item.id,revision:item.revision,state:item.state,action,confirmed:f.get('confirmed')==='on',feedback:f.get('feedback'),concept:concept?.id,version:concept?.version,source:f.get('source')});
    }}>
      <label>Decision<select required value={action} onChange={e=>setAction(e.target.value)}><option value="">Choose next step</option>
        {actions[item.state].map(s=><option value={s} key={s}>{labels[s]}</option>)}</select></label>
      {action==='Integrated' && (item.kind==='Card' ? <label>Publish a short-answer Question in<select required value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">Choose an official Concept</option>{concepts?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label> :
        <label>Add a reviewed source note without overwriting prior citations<select name="source"><option value="">Create attributed source</option>{view.sources?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>)}
      <label>Feedback visible to contributor<textarea name="feedback" required={['Rejected','Changes requested','Suspended'].includes(action)} maxLength={600}/></label>
      {['Accepted','Integrated'].includes(action) && <label className={styles.check} key={action}><input type="checkbox" name="confirmed" required/>I checked accuracy, clarity, answer quality, relevance, duplicates, privacy and references for this revision.</label>}
      {incompatible && <p role="alert">The official Question would display different text. Request a correction before integrating this Card.</p>}
      <button type="submit" disabled={!action || incompatible}>{labels[action]||'Record decision'}</button>
    </form>}
  </>;
}

type Summary={revision:number;up:number|null;down:number|null;categories:Record<string,number>};
type Listing={topics:string[];states:string[];count:number;rows:({id:string;kind:string;prompt:string;library_name:string;topics:string[];state:string;total:number}&Summary)[]|null};

function Reception({item}:{item:Item}) {
  if(item.kind!=='Card')return null;
  const current=item.totals?.find(t=>t.revision===item.revision);
  const earlier=item.totals?.filter(t=>t.revision!==item.revision);
  const counts=(r:Summary)=><div className={styles.copy} key={r.revision}>
    <strong>Revision {r.revision} · {(r.up||0)+(r.down||0)} evaluations</strong>
    <p>{r.up||0} positive · {r.down||0} negative</p>
    <small>{Object.entries(r.categories).map(([label,n])=>label+' '+n).join(' · ')}</small>
  </div>;
  return <section><h3>Community feedback</h3>
    {current?counts(current):<p>Unrated · Current revision</p>}
    {!!earlier?.length && <details><summary>Earlier feedback</summary>{earlier.map(counts)}</details>}
  </section>;
}

function Reviews({send}:{send:Send}) {
  const [query,change]=useState({search:'',category:'',topic:'',state:'',sort:'Newest',page:0});
  const [listing,setListing]=useState<Listing>();
  const [loading,setLoading]=useState(true);
  const request=useRef(0);
  const [detail,setDetail]=useState<Overview>();
  const [error,setError]=useState('');
  const [id,select]=useState('');
  useEffect(()=>{
    const current=++request.current;
    let cancelled=false;
    const activeRequest=()=>!cancelled && current===request.current;
    const timer=setTimeout(async()=>{
      try {
        const {data,error}=await supabase.rpc('community_pilot',id?{op:'view',data:{mode:'creator',id}}:{op:'queue',data:query});
        if(!activeRequest())return;
        if(error || !data || (id && !data.items?.length))throw new Error();
        if(id)setDetail(data);
        else setListing(data);
      } catch {
        if(activeRequest())setError('Could not load submissions. Reopen to refresh.');
      } finally {
        if(activeRequest())setLoading(false);
      }
    },180);
    return ()=>{cancelled=true;clearTimeout(timer)};
  },[query,id]);
  const active=detail?.items?.[0];
  if(id)return <>
    <button type="button" onClick={()=>{select('');setDetail(undefined);setLoading(true);setError('')}}>← All submissions</button>
    {active && detail ? <>
      <p>{active.libraryName} · {active.kind} · Revision {active.revision} · {active.state}</p>
      <Preview copy={active}/><Reception item={active}/>
      {active.events?.map(e=><small key={e.outcome+e.revision}>Revision {e.revision} · {e.outcome} {e.feedback}</small>)}
      <Decision item={active} view={detail} send={send}/>
    </>:<p>{error||'Loading…'}</p>}
  </>;
  const update=(fields:Partial<typeof query>)=>{
    request.current++; // Invalidate in-flight work before the next debounced effect.
    setLoading(true);
    setError('');
    change(previous=>({...previous,page:0,...fields}));
  };
  const categories=[...positive,...negative];
  const field=(key:'category'|'topic'|'state'|'sort',name:string,values:string[])=>
    <label>{name}<select value={query[key]} onChange={e=>update({[key]:e.target.value})}>
      {key!=='sort' && <option value="">All</option>}{values.map(v=><option key={v}>{v}</option>)}
    </select></label>;
  return <>
    <input type="search" aria-label="Search submissions" placeholder="Search submissions" value={query.search} onChange={e=>update({search:e.target.value})}/>
    <div className={styles.filters}>
      {field('topic','Topic',listing?.topics||[])}
      {field('state','Status',listing?.states||[])}
      {field('category','Feedback',['Unrated','Positive','Negative',...categories])}
      {field('sort','Sort by',['Newest','Ranking','Positive','Negative','Total',...categories,'Topic','Status'])}
    </div>
    {error?<p role="alert">{error}</p>:loading || !listing?<small role="status">{listing?'Updating submissions…':'Loading submissions…'}</small>:<>
      <div className={styles.row}><small>{listing.count} submissions · Current revisions</small>
        {listing.count>30 && <><button disabled={!query.page} onClick={()=>update({page:query.page-1})}>Previous</button>
        <button disabled={(query.page+1)*30>=listing.count} onClick={()=>update({page:query.page+1})}>Next</button></>}</div>
      {listing.rows?.map(r=><button key={r.id} className={styles.item} onClick={event=>{event.currentTarget.closest('.'+styles.scroll)?.scrollTo(0,0);select(r.id)}}>
        <strong>{summary(r)}</strong>
        <small>{r.topics?.join(' / ')||r.library_name} · {r.kind} · {r.state} · v{r.revision}</small>
        {r.kind==='Card' && <span>{r.total?r.up+' positive · '+r.down+' negative · '+r.total+' total':'Unrated'}
          {categories.includes(query.sort)?' · '+query.sort+' '+(r.categories[query.sort]||0):''}</span>}
      </button>)}
    </>}
  </>;
}

function Participation({view}:{view:Overview}) {
  const totals=view.items?.flatMap(i=>i.totals||[])||[];
  const up=totals.reduce((n,t)=>n+(t.up||0),0);
  const down=totals.reduce((n,t)=>n+(t.down||0),0);
  const p=view.participation;
  return <details className={styles.copy}><summary>Community statistics</summary>
    <h3>My Cards · All revisions</h3>
    <p>{up+down?up+' positive · '+down+' negative · '+(up+down)+' evaluations':'No evaluations yet'}</p>
    {p && <><h3>My evaluations</h3>
      <p>{p.total} completed · {p.month} this month</p>
      <p>Peer agreement · {p.agreement==null?'Insufficient history':p.agreement+'% across '+p.compared+' revisions'}</p>
      <small>Compared with a majority of at least five other evaluators. Ties are excluded. Shown after five comparable revisions. This never affects access or rewards.</small></>}
  </details>;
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
    <Preview copy={active}/><Reception item={active}/>
    {active.events?.map(e=><p key={e.outcome+e.revision}><small>Revision {e.revision} · {e.outcome}</small> {e.feedback}</p>)}
      {(active.state==='Changes requested'||(active.kind==='Card'&&['Submitted','Trial'].includes(active.state))) && <Edit view={view} item={active} send={send}/>}
      {!['Withdrawn','Integrated','Rejected'].includes(active.state) && <button type="button" onClick={()=>{
        if(window.confirm('Withdraw this submission and remove it from review and evaluation? Your original Card stays private.'))
          void send('withdraw',{id:active.id,revision:active.revision});
      }}>Withdraw submission</button>}
  </>;
  const visible=items.filter(i=>(!filter||filter===i.state)&&(!search || [summary(i),i.libraryName,i.kind].join(' ').toLowerCase().includes(search.toLowerCase())));
  return <>
    <div className={styles.row}><input type="search" aria-label="Search submissions" placeholder="Search submissions" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Filter status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All statuses</option>
      {[...new Set(items.map(i=>i.state))].map(s=><option key={s}>{s}</option>)}</select></div>
    {!visible.length && <p>No submissions to show.</p>}
    {visible.map(i=><button type="button" key={i.id} className={styles.item} onClick={event=>{event.currentTarget.closest('.'+styles.scroll)?.scrollTo(0,0);setSelected(i.id)}}>
      <strong>{summary(i)}</strong><small>{i.kind} · {i.libraryName} · {i.state} · v{i.revision}</small></button>)}
  </>;
}

export default function CommunityPilot({admin=false,className}:{admin?:boolean;className?:string}) {
  const ref=useRef<HTMLDialogElement>(null);
  const lock=useRef(false);
  const submitted=useRef(new Set<string>());
  const [busy,setBusy]=useState(false);
  const [view,setView]=useState<Overview>();
  const [tab,setTab]=useState('My submissions');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [serial,setSerial]=useState(0);
  if(!communityEnabled)return null;
  const title=admin?'Community review':'Community';
  const send:Send=async(op,body)=>{
    if(lock.current)return false;
    lock.current=true;setBusy(true);setError('');setNotice('');
    let saved=false;
    try {
      if(op!=='view'){
        const batch=op==='submit' && 'batch' in body && Array.isArray(body.batch) && body.batch[0]?.kind==='Card'
          ? body.batch as ShareCopy[] : null;
        async function write(payload:object){
          const {error:failure}=await supabase.rpc('community_pilot',{op,data:payload});
          if(failure)throw failure;
          saved=true;
        }
        try {
          if(batch)await submitCommunityCards(batch,submitted.current,
            chunk=>write({...body,batch:chunk}),
            done=>setNotice('Submitting Cards · '+done+' of '+batch.length+' saved'));
          else await write(body);
        } catch(failure){
          const problem=failure as {code?:string;message?:string};
          setNotice('');
          setError((problem?.code==='P0001'?problem.message:'Could not confirm this action.')+
            (batch?' Retry to resume, or reopen Share to refresh saved Cards.':''));
          return false;
        }
        setNotice(op==='withdraw'?'Submission withdrawn.':'Saved.');
        setTab('My submissions');setView(undefined);
      }
      const {data,error:failure}=await supabase.rpc('community_pilot',{op:'view',data:{mode:'creator'}});
      if(failure)throw failure;
      setView(data);setSerial(x=>x+1);
      ref.current?.querySelector('.'+styles.scroll)?.scrollTo(0,0);
      return true;
    } catch {setError(saved?'Some changes were saved. Reopen to resume with remaining items.':'Community unavailable. Check your access.');return false}
    finally{lock.current=false;setBusy(false)}
  };
  return <>
    <button className={className||styles.entry} type="button" onClick={()=>{
      submitted.current.clear();setView(undefined);setTab('My submissions');ref.current?.showModal();void send('view',{});
    }}>{title}</button>
    <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>setView(undefined)}>
      <div className={styles.bar}><div><small>Private Community</small><h2>{title}</h2></div>
        <button type="button" disabled={busy} onClick={()=>ref.current?.close()}>Close</button></div>
      <div className={styles.scroll}>
      {error && <p role="alert">{error}</p>}
      <div role="status">{busy&&!notice?'Loading…':notice}</div>
      <fieldset key={serial} disabled={busy}>
        {view && (view.admin ? <Reviews send={send}/> :
        <>
          {!view.admin && <div className={styles.row}>{['My submissions','Share','Sourceror'].map(t=>
            <button type="button" key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setError('');setNotice('')}}>{t}</button>)}</div>}
          {!view.admin && tab==='My submissions' && <><Participation view={view}/><ContributionProgress/></>}
          {tab==='Share'?<Share view={view} send={send}/>:tab==='Sourceror'?<Edit view={view} send={send}/>:<Queue view={view} send={send}/>}
        </>)}
      </fieldset>
      </div>
    </dialog>
  </>;
}

