// Project only the exact S11 entry points and deletion checks onto released S9.
// Runtime tests use the real components. Unknown edits remain visible.
const additions = {
  "components/StudyPlanner.tsx": [
    [
      "\nimport CommunityPilot, { communityEnabled } from './CommunityPilot';\n",
      ""
    ],
    [
      "                  {communityEnabled ? <CommunityPilot trial /> : <label className=\"home-v2-study-option home-v2-study-option-soon\">\n",
      "                  <label className=\"home-v2-study-option home-v2-study-option-soon\">\n"
    ],
    [
      "                  </label>}\n",
      "                  </label>\n"
    ]
  ],
  "components/creator/CreatorStudioChrome.tsx": [
    [
      "\nimport CommunityPilot from '../CommunityPilot';\n",
      ""
    ],
    [
      "  if (learnerPresentation) return <header className={styles.localHeader}><h1>Creator Studio</h1><div className={styles.headerActions}><CommunityPilot className={styles.secondaryButton}/><button className={styles.secondaryButton} type=\"button\" onClick={onBack}>← Back</button></div></header>;\n",
      "  if (learnerPresentation) return <header className={styles.localHeader}><h1>Creator Studio</h1><div className={styles.headerActions}><button className={styles.secondaryButton} type=\"button\" onClick={onBack}>← Back</button></div></header>;\n"
    ],
    [
      "        <CommunityPilot admin className={styles.secondaryButton}/>\n",
      ""
    ]
  ],
  "scripts/reconcile-account-deletions.mjs": [
    [
      "  // Preserve all unrelated Community material. Only the target's item tree,\n  // pilot membership, ratings and event attribution can be removed.\n  if (sql(\"select exists(select from pg_tables where schemaname='community')\") === 't') {\n    const removed = new Set();\n    for (const name of ['items','versions','events','ratings','pilot']) {\n      const values = JSON.parse(sql(`select coalesce(json_agg(to_jsonb(t)),'[]') from community.\"${name}\" t`));\n      const retained = [];\n      for (const row of values) {\n        if (name === 'items' && ids.has(row.owner_id)) {\n          removed.add(row.id);\n          continue;\n        }\n        if (removed.has(row.item) || ids.has(row.member) || ids.has(row.reviewer)) continue;\n        if (ids.has(row.actor)) row.actor = null;\n        retained.push(JSON.stringify(row));\n      }\n      protectedRows.push(['community.' + name, digest(JSON.stringify(retained.sort()))]);\n    }\n  }\n",
      ""
    ],
    [
      "        if exists(select from pg_tables where schemaname='community') then\n          if exists(select from community.items where owner_id=${literal(id)}::uuid)\n            or exists(select from community.pilot where member=${literal(id)}::uuid)\n            or exists(select from community.ratings where reviewer=${literal(id)}::uuid)\n            or exists(select from community.events where actor=${literal(id)}::uuid)\n          then raise exception 'Residual Community records'; end if;\n        end if;\n",
      ""
    ]
  ]
};
export function beforeS11(path, source) {
  const edits = additions[path];
  if (!edits || !edits.every(([added]) => source.split(added).length === 2)) return source;
  for (const [added, prior] of edits) source = source.replace(added, () => prior);
  return source;
}
