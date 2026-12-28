'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { StudyGoal } from '@/lib/study-goals';
import styles from './GoalSession.module.css';

type Topic = { key: string; path: string; items: number; attention: boolean; weak: number; unseen: number; lapses: number };
type Preview = { revision: number; deck: string; graph: string; cram: boolean; topics: Topic[]; open: { id: string; same: boolean } | null };
type Pair = [number, number];
type Comparison = { name: string; responses: number; coverage?: Pair; mastery?: Pair; attempts?: Pair };
type Props = { library: string; goal: StudyGoal | null; close: () => void; enter: (session: string) => void; ended: (session: string) => void };

function reason(t: Topic, coverage: boolean) {
  if (!t.items) return 'No eligible material in your Deck';
  if (t.lapses) return 'Recent difficulty';
  if (coverage && t.unseen) return t.unseen + ' not yet reviewed';
  if (t.weak) return t.weak + ' Concepts below the goal';
  return 'Review';
}

export function GoalSession({ library, goal, close, enter, ended }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [keys, setKeys] = useState<string[]>([]);
  const [generation, reload] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const request = useRef('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let current = true;
    const node = dialog.current;
    if (goal) node?.showModal();
    async function load() {
      if (!goal) {
        const { data, error } = await supabase.rpc('active_goal_study', { p_library: library });
        if (current && !error) setActive(data);
        return;
      }
      const { data, error } = await supabase.rpc('goal_study_preview', { p_library: library, p_goal: goal.id });
      if (!current) return;
      if (error || !data || data.revision !== goal.revision) throw Error();
      const next: Preview = data;
      const suggested = next.topics.filter(t => t.attention);
      setPreview(next);
      setKeys((suggested.length ? suggested : next.topics.filter(t => t.items)).map(t => t.key));
      request.current = crypto.randomUUID();
    }
    void load().catch(() => { if (current) setError('Refresh your goals and check Library access.'); });
    return () => { current = false; mounted.current = false; };
  }, [library, goal, generation]);

  async function run(action: 'start' | 'finish' | 'resume', session?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (action === 'finish' && session) {
        const result = await supabase.rpc('end_study_session', { p_study_session_id: session });
        if (result.error || !result.data) throw Error();
        if (!mounted.current) return;
        ended(session);
        setPreview(undefined);
        setActive(null);
        reload(v => v + 1);
      } else if (action === 'resume' && session) {
        enter(session);
      } else if (goal && preview && keys.length) {
        const { data, error } = await supabase.rpc('begin_goal_study', {
          p_goal: goal.id, p_revision: preview.revision, p_deck: preview.deck,
          p_graph: preview.graph, p_keys: keys, p_request: request.current,
        });
        if (error || !data) throw Error();
        if (mounted.current) enter(data);
      }
    } catch {
      setError('Could not continue. Reopen Study Goals to check the current session and available Topics.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!goal) return active ? <div className={styles.panel}>
    <strong>Goal session in progress</strong>
    <div className={styles.actions}>
      <button disabled={busy} onClick={() => void run('resume', active)}>Resume Study</button>
      <button disabled={busy} onClick={() => void run('finish', active)}>End session</button>
    </div>{error && <p role="alert">{error}</p>}
  </div> : null;
  const open = preview?.open;
  return <dialog className={styles.dialog} ref={dialog} aria-labelledby="focus-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <h3 id="focus-title">Study this goal</h3>
    <strong>{goal.name}</strong>
    {error && <p role="alert">{error}</p>}
    {!preview && !error && <p role="status">Checking your Study Deck…</p>}
    {open ? <p>A Study session is open. Finish any pending answer before ending it.</p> :
      preview?.cram ? <p>Turn off Cram Mode in your Deck to start a goal session.</p> :
      preview && <>
        <p>Recommended Topics are checked. Adjust them for this session only. Your Deck and sliders stay unchanged.</p>
        <div className={styles.options} role="group" aria-label="Recommended focus">
          {preview.topics.map(t => <label key={t.key}>
            <input type="checkbox" disabled={busy || !t.items} checked={keys.includes(t.key)} onChange={e => {
              request.current = crypto.randomUUID();
              setKeys(e.target.checked ? [...keys, t.key] : keys.filter(k => k !== t.key));
            }} />
            <span>{t.path}<small>{reason(t, goal.objective === 'coverage')}</small></span>
          </label>)}
        </div>
        <p>Only eligible material already selected in your Deck is included. Shared material counts once.</p>
        {goal.unavailable_topics > 0 && <p>Some saved Topics are no longer available.</p>}
        {!preview.topics.some(t => t.items > 0) && <p>Select available goal material in your Deck first.</p>}
      </>}
    <div className={styles.actions}>
      <button disabled={busy} onClick={close}>Cancel</button>
      {open ? <>
        <button disabled={busy} onClick={() => void run('finish', open.id)}>End session</button>
        {open.same && <button disabled={busy} onClick={() => void run('resume', open.id)}>Resume Study</button>}
      </> : preview && !preview.cram && <button disabled={busy || !keys.length} onClick={() => void run('start')}>Start Study</button>}
    </div>
  </dialog>;
}

export function Comparisons({ library }: { library: string }) {
  const [results,setResults] = useState<Comparison[]>();
  const [failed,setFailed] = useState(false);
  const [index,setIndex] = useState(0);
  const current = useRef(0);
  useEffect(() => () => { current.current++; }, []);
  async function load() {
    const ticket = ++current.current;
    setFailed(false);
    try {
      const { data,error } = await supabase.rpc('study_comparisons',{p_library:library});
      if (error || !Array.isArray(data)) throw Error();
      if (ticket === current.current) { setResults(data); setIndex(0); }
    } catch { if (ticket === current.current) setFailed(true); }
  }
  const row = results?.[index];
  return <details className={styles.panel} onToggle={e => {
    if (e.currentTarget.open) void load();
    else { current.current++; setResults(undefined); }
  }}>
    <summary>Anonymous comparisons</summary>
    {failed ? <p role="alert">Comparison unavailable. Reopen to retry.</p> :
      !results ? <p role="status">Checking comparable history…</p> :
      !row ? <p>There isn’t enough comparable learning history yet. Your personal progress is unchanged.</p> : <>
        <select aria-label="Topic and response milestone" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {results.map((r,i) => <option key={i} value={i}>{r.name} · {r.responses} responses</option>)}
        </select>
        <table><thead><tr><th>At this milestone</th><th>You</th><th>Peer median</th></tr></thead>
          <tbody>{([['Coverage',row.coverage,'%'],['Mastery',row.mastery,'%'],['Median attempts to first mastery',row.attempts,'']] as const)
            .map(([label,pair,unit]) => pair && <tr key={label}><th scope="row">{label}</th><td>{pair[0]}{unit}</td><td>{pair[1]}{unit}</td></tr>)}</tbody>
        </table>
        <p>Official material directly in this Topic. Each measure uses more than 100 other learners at the same milestone. Peer results are rounded and updated weekly. Attempts include only first mastery reached by this point.</p>
      </>}
  </details>;
}
