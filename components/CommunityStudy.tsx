'use client';

import {CommunityCardText} from './CommunityCardText';
import {useRef, useState} from 'react';
import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import styles from './CommunityStudy.module.css';

export const positive = ['Clear','Helpful','Well explained'];
export const negative = ['Confusing','Incorrect','Incomplete'];
type Copy = {id:string; revision:number; token:string; prompt:string; answer:string; citation:string};
export type CommunityTurn = {deck:string; session:string|null; copy:Copy|null; unavailable?:boolean};

export async function offerCommunity(deck:string, session:string|null):Promise<CommunityTurn> {
  try {
    const {data,error}=await supabase.rpc('community_pilot',{op:'offer',data:{deck,session}});
    return {deck,session,copy:error ? null : data,unavailable:Boolean(error)};
  } catch {
    return {deck,session,copy:null,unavailable:true};
  }
}

export function CommunityStudy({phone,turn,exit,advance}:{phone:boolean; turn:CommunityTurn; exit:()=>void; advance:()=>Promise<void>}) {
  const {copy,session,deck}=turn;
  const [answer,setAnswer]=useState(false);
  const [choices,setChoices]=useState<string[]>([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  async function rate(action:string) {
    if(!copy || lock.current)return;
    lock.current=true;
    setBusy(true);
    setError('');
    try {
      const {error}=await supabase.rpc('community_pilot',{op:'rate',data:{
        deck,session,id:copy.id,revision:copy.revision,token:copy.token,action
      }});
      if(error)throw error;
      await advance();
    } catch {
      setError('Feedback could not be confirmed. Continue to check for another Card.');
    } finally {
      lock.current=false;
      setBusy(false);
    }
  }
  return <main className={phone?'study-v2-page phone-session':'study-v2-page'}>
    <section className="study-v2-shell" aria-label="Community evaluation">
      <article className={`study-v2-card ${styles.card}`} aria-label="Community Content" aria-busy={busy}>
        <div className="study-v2-card-topline">
          <div className={styles.bar}>
            <strong>Community Content</strong>
            {copy && !error && <button disabled={busy} onClick={()=>void rate('Skip')}>Skip</button>}
            <button disabled={busy} onClick={exit}>Exit</button>
          </div>
        </div>
        {!copy ? <div className="study-v2-question-content"><h1>{turn.unavailable?'Community unavailable':'No eligible Community Cards are available for this selection right now.'}</h1></div>
        : !answer ? <div className="study-v2-question-content" role="button" tabIndex={0}
          onClick={()=>setAnswer(true)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setAnswer(true)}}}>
          <CommunityCardText as="h1" source={copy.prompt}/><span className={styles.hint}>Show answer</span>
        </div> : <>
          <div className="study-v2-answer-body" tabIndex={0}>
            <section className="study-v2-revealed-question"><CommunityCardText as="h2" source={copy.prompt}/></section>
            <section className="study-v2-answer-section"><CommunityCardText as="p" source={copy.answer}/>
              {copy.citation && <small>Reference · {copy.citation}</small>}</section>
          </div>
          {!error && <div className={styles.controls}>
            <small>{choices.length?'Choose one description':'Rate this Card · No effect on learning progress'}</small>
            <div className={styles.buttons}>
              <button disabled={busy} onClick={()=>choices.length?setChoices([]):setAnswer(false)}>Back</button>
              {choices.length ? choices.map(label=><button key={label} disabled={busy} onClick={()=>void rate(label)}>{label}</button>) :
                <><button aria-label="Positive feedback" onClick={()=>setChoices(positive)}><ThumbsUp/></button>
                  <button aria-label="Negative feedback" onClick={()=>setChoices(negative)}><ThumbsDown/></button></>}
            </div>
          </div>}
        </>}
        {error && <div role="alert" className={styles.controls}>{error} <button disabled={busy} onClick={()=>void advance()}>Continue</button></div>}
      </article>
    </section>
  </main>;
}
