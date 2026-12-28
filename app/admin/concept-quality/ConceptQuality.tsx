'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { reviewSuggestion, reviewThresholds as limits, type QualityRow } from '@/lib/concept-quality';
import styles from '../users/AdminUsers.module.css';
import css from './quality.module.css';

const columns = { name: 'Concept', available: 'Questions', mean: 'Avg. attempts', review: 'Review status' };
type Column = keyof typeof columns;
const keys = Object.keys(columns) as Column[];
const pageSize = 25;

function status(row: QualityRow) {
  if (!row.sample) return 'Insufficient data';
  if (!row.sample.outcomes) return 'Withheld for privacy';
  return reviewSuggestion(row).split('.')[0];
}

function Measurements({ row }: { row: QualityRow }) {
  const s = row.sample, o = s?.outcomes;
  return <div className={css.detail}>
    <strong>{row.placements.map(p => p.library + ' / ' + p.topic).join(' · ')}</strong>
    {!s ? <p>Fewer than 10 eligible learners. Measurements are hidden.</p> : <>
      <dl className={css.metrics}>
        <div><dt>Eligible learners</dt><dd>{s.eligible}</dd></div>
        {o && <>
          <div><dt>Median attempts</dt><dd>{o.median}</dd></div>
          <div><dt>Reached mastery</dt><dd>{o.achieved} ({o.rate}%)</dd></div>
          <div><dt>Still working</dt><dd>{o.working}</dd></div>
        </>}
        <div><dt>Coverage</dt><dd>{s.coverage}%</dd></div>
        <div><dt>Repetition</dt><dd>{s.repetition}%</dd></div>
        <div><dt>Study / Cram responses</dt><dd>{s.modes ? s.modes.study + ' / ' + s.modes.cram : 'Withheld'}</dd></div>
        <div><dt>History unavailable</dt><dd>{s.historical ?? 'Withheld'}</dd></div>
        <div><dt>Interrupted by reset</dt><dd>{s.interrupted ?? 'Withheld'}</dd></div>
      </dl>
      <p>{o ? reviewSuggestion(row) : 'Mastery outcomes are withheld to protect small groups.'}</p>
    </>}
  </div>;
}

export function ConceptQuality() {
  const [rows, setRows] = useState<QualityRow[] | null>();
  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const { data, error } = await supabase.rpc('admin_concept_quality').abortSignal(request.signal);
        if (!request.signal.aborted) setRows(!error && Array.isArray(data) ? data : null);
      } catch {
        if (!request.signal.aborted) setRows(null);
      }
    }
    void load();
    return () => request.abort();
  }, []);
  if (rows === undefined) return <p role="status">Loading Concepts…</p>;
  if (!rows) return <p role="alert">Concept diagnostics are unavailable. Reload to try again.</p>;
  return <QualityTable rows={rows} />;
}

export function QualityTable({ rows }: { rows: QualityRow[] }) {
  const [library, setLibrary] = useState('');
  const [topic, setTopic] = useState('');
  const [search, setSearch] = useState('');
  const [column, setColumn] = useState<Column>('name');
  const [descending, setDescending] = useState(false);
  const [expanded, setExpanded] = useState('');
  const [page, setPage] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const placements = useMemo(() => rows.flatMap(row => row.placements), [rows]);
  const libraries = useMemo(() => new Map(placements.map(p => [p.libraryId, p.library])), [placements]);
  const topics = useMemo(() => new Map(placements.filter(p => p.libraryId === library)
    .map(p => [p.topicId, p.topic])), [placements, library]);
  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter(row => row.name.toLowerCase().includes(query) && (!library ||
      row.placements.some(p => p.libraryId === library && (!topic || p.topicId === topic))))
      .sort((a, b) => {
        const x = a.sample?.outcomes?.mean, y = b.sample?.outcomes?.mean;
        if (column === 'mean' && (x === undefined || y === undefined))
          return Number(x === undefined) - Number(y === undefined) || a.name.localeCompare(b.name);
        const diff = column === 'mean' ? Number(x) - Number(y)
          : column === 'available' ? a.available - b.available
          : column === 'review' ? status(a).localeCompare(status(b)) : a.name.localeCompare(b.name);
        return (descending ? -diff : diff) || a.name.localeCompare(b.name);
      });
  }, [rows, search, library, topic, column, descending]);
  const start = page * pageSize;
  function move(next = 0) {
    setPage(next);
    setExpanded('');
    if (scroller.current) scroller.current.scrollTop = 0;
  }
  function sort(key: Column) {
    setDescending(key === column ? !descending : key === 'mean' || key === 'available');
    setColumn(key);
    move();
  }

  return <div className={css.workspace}>
    <div className={css.filters}>
      <label>Search Concepts<input type="search" value={search} placeholder="Concept name"
        onChange={e => { setSearch(e.target.value); move(); }} /></label>
      <label>Library<select value={library} onChange={e => { setLibrary(e.target.value); setTopic(''); move(); }}>
        <option value="">All Libraries</option>
        {[...libraries].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Topic<select disabled={!library} value={topic} onChange={e => { setTopic(e.target.value); move(); }}>
        <option value="">All Topics</option>
        {[...topics].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    <div className={css.scroll} ref={scroller} role="region" aria-label="Concept results" tabIndex={0}>
      <table className={css.table} aria-label="Concept Quality">
        <thead><tr>{keys.map(key => {
          const Icon = column !== key ? ArrowUpDown : descending ? ArrowDown : ArrowUp;
          return <th key={key} scope="col" aria-sort={column !== key ? 'none' : descending ? 'descending' : 'ascending'}>
            <button onClick={() => sort(key)}>{columns[key]}<Icon size={14} aria-hidden="true" /></button>
          </th>;
        })}</tr></thead>
        <tbody>{results.slice(start, start + pageSize).map(row => {
          const open = expanded === row.id, outcome = row.sample?.outcomes;
          return <Fragment key={row.id}>
            <tr className={css.row}>
              <th scope="row"><button aria-expanded={open} onClick={() => setExpanded(open ? '' : row.id)}>
                <ChevronRight size={16} aria-hidden="true" />{row.name}
              </button></th>
              <td>{row.available}</td>
              <td>{outcome ? <>{outcome.mean}<small>{outcome.achieved} of {row.sample?.eligible} mastered</small></> :
                <span aria-label={status(row)}>—</span>}</td>
              <td><span className={outcome ? styles.statusBadge : css.muted}>{status(row)}</span></td>
            </tr>
            {open && <tr><td colSpan={4}><Measurements row={row} /></td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
      {!results.length && <p className={styles.empty}>No matching Concepts.</p>}
    </div>
    <div className={css.footer}>
      <span role="status">{results.length ? start + 1 + '–' + Math.min(start + pageSize, results.length) + ' of ' : ''}{results.length} Concepts</span>
      {results.length > pageSize && <div>
        <button className={styles.secondary} disabled={!page} onClick={() => move(page - 1)}>Previous</button>
        <button className={styles.secondary} disabled={start + pageSize >= results.length} onClick={() => move(page + 1)}>Next</button>
      </div>}
    </div>
    <details className={css.note}><summary>How to read these results</summary>
      <p>The Question count shows current availability. Average and median count Study and Cram attempts through first mastery above 75%, for learners who reached it. Filters show direct placements without splitting a shared Concept’s sample.</p>
      <p>Coverage averages the share of distinct Questions seen out of those available during each learner’s responses. Repetition averages the share of repeat responses. Observation stops at first mastery or the latest attempt.</p>
      <p>Incomplete prior histories and resets before mastery are excluded. Results require 10 eligible learners. Small groups and their complements are withheld for privacy. A dash or withheld value never means zero.</p>
      <p>Review suggestions require {limits.minimumLearners} learners, median attempts of {limits.minimumMedian} or more, achievement at most {limits.maximumAchievement}% and coverage of at least {limits.minimumCoverage}%. A small pool has up to {limits.smallInventory} Questions. Frequent repetition starts at {limits.highRepetition}%. These signals alone cannot establish poor quality.</p>
    </details>
  </div>;
}
