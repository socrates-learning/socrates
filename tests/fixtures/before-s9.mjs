// Invert only the reviewed Goal session integration. Unknown bytes are retained
// so existing full-file comparisons continue to detect all other changes.
const deltas = {
  "scripts/reconcile-account-deletions.mjs": [
  [
    "  // S9 holds contain no identities and must change on deletion. Preserve\n  // every other learner's measurements and the exact milestone policy.\n  if (sql(\"select exists(select from pg_tables where schemaname='peer_stats')\") === 't') {\n    for (const name of ['exposure','observation','milestones']) {\n      const values = JSON.parse(sql(`select coalesce(json_agg(to_jsonb(t)),'[]') from peer_stats.\"${name}\" t`));\n      const retained = values.filter(row => !ids.has(row.learner)).map(row => JSON.stringify(row)).sort();\n      protectedRows.push(['peer_stats.' + name, digest(JSON.stringify(retained))]);\n    }\n  }\n  return tableDigests ? protectedRows",
    "  return tableDigests ? protectedRows"
  ],
  [
    "        if exists(select from pg_tables where schemaname='peer_stats') then\n          if exists(select from peer_stats.exposure where learner=${literal(id)}::uuid)\n            or exists(select from peer_stats.observation where learner=${literal(id)}::uuid)\n          then raise exception 'Residual comparison evidence'; end if;\n        end if;\n        if exists(select 1 from storage.objects where owner=",
    "        if exists(select 1 from storage.objects where owner="
  ]
],
  "components/StudyPlanner.tsx": [
    [
      "            {statsTab === 'progress' && userId && <StudyGoals key={`${userId}:${activeLibrary.id}`} libraryId={activeLibrary.id} requestScope={userId}\n              enter={id => {\n                if (studyModeOpenLock.current || studySessionCreatePromiseRef.current || isSaving) return;\n                studySessionIdRef.current = id;\n                void openStudyMode();\n              }}\n              ended={id => {\n                if (studySessionIdRef.current === id) studySessionIdRef.current = null;\n              }} />}\n",
      "            {statsTab === 'progress' && userId && <StudyGoals key={`${userId}:${activeLibrary.id}`} libraryId={activeLibrary.id} requestScope={userId} />}\n"
    ]
  ],
  "components/study-planner/StudyGoals.tsx": [
    [
      "import { GoalSession, Comparisons } from './GoalSession';\n",
      ""
    ],
    [
      "type Props = { libraryId: string; requestScope: string; enter?: (id: string) => void; ended?: (id: string) => void };\n",
      "type Props = { libraryId: string; requestScope: string };\n"
    ],
    [
      "export function StudyGoals({ libraryId, requestScope, enter, ended }: Props) {\n  const [focus, setFocus] = useState<StudyGoal | null>(null);\n",
      "export function StudyGoals({ libraryId, requestScope }: Props) {\n"
    ],
    [
      "        <div className={styles.actions}>\n          {enter && <button type=\"button\" className={styles.primary} disabled={busy || loading || !!draft || !!removeId} onClick={() => setFocus(goal)}>Study this goal</button>}\n          <button type=\"button\" disabled={busy || loading || !!draft} onClick={() => edit(goal)}>Edit {goal.name}</button><button type=\"button\" className={styles.danger} disabled={busy || loading || !!draft} onClick={() => setRemoveId(goal.id)}>Remove {goal.name}</button></div>\n",
      "        <div className={styles.actions}><button type=\"button\" disabled={busy || loading || !!draft} onClick={() => edit(goal)}>Edit {goal.name}</button><button type=\"button\" className={styles.danger} disabled={busy || loading || !!draft} onClick={() => setRemoveId(goal.id)}>Remove {goal.name}</button></div>\n"
    ],
    [
      "  </section>\n    {enter && ended && <GoalSession key={focus?.id ?? 'active'} library={libraryId} goal={focus} enter={enter} ended={ended} close={() => setFocus(null)} />}\n    {enter && <Comparisons library={libraryId} />}\n    <StudyAdvisor libraryId={libraryId} requestScope={requestScope} goals={loading || error ? null : data} />\n",
      "  </section><StudyAdvisor libraryId={libraryId} requestScope={requestScope} goals={loading || error ? null : data} />\n"
    ]
  ]
};
export function beforeS9(path, source) {
  const hunks = deltas[path];
  if (!hunks || !hunks.every(([edit]) => source.split(edit).length === 2)) return source;
  for (const [edit, prior] of hunks) source = source.replace(edit, () => prior);
  return source;
}
