const entries = {
  "app/account/page.tsx": [
    "import Packages from '@/components/Packages';\n",
    "            {context.role === 'learner' && <Packages />}\n"
  ],
  "components/creator/CreatorStudioChrome.tsx": [
    "import Packages from '../Packages';\n",
    "        <Packages admin className={styles.secondaryButton}/>\n"
  ],
  "scripts/reconcile-account-deletions.mjs": [
    "  if (sql(\"select exists(select from pg_tables where schemaname='packages')\") === 't') {\n    for (const name of ['pilot','libraries','catalog','editions','coverage','rules','grants','awards','pending','projected','history']) {\n      const values = JSON.parse(sql(`select coalesce(json_agg(to_jsonb(t)),'[]') from packages.\"${name}\" t`));\n      const kept = values.filter(row => !ids.has(row.member)).map(row => {\n        if (ids.has(row.actor)) row.actor = null;\n        return JSON.stringify(row);\n      });\n      protectedRows.push(['packages.' + name, digest(JSON.stringify(kept.sort()))]);\n    }\n  }\n",
    "        if exists(select from pg_tables where schemaname='packages') then\n          if exists(select from packages.pilot where member=${literal(id)}::uuid)\n            or exists(select from packages.projected where member=${literal(id)}::uuid)\n            or exists(select from packages.history where actor=${literal(id)}::uuid or member=${literal(id)}::uuid)\n            or exists(select from packages.pending where member=${literal(id)}::uuid)\n            or exists(select from packages.awards where member=${literal(id)}::uuid)\n            or exists(select from packages.grants where member=${literal(id)}::uuid)\n          then raise exception 'Residual package evidence'; end if;\n        end if;\n"
  ]
};
export function beforeS12(path, source) {
  for (const change of entries[path] || []) {
    if (source.split(change).length === 2) source = source.replace(change, '');
  }
  return source;
}
