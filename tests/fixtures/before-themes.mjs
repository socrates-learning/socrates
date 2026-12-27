import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const checkpoint = '927d8967d1d4ef1585f54d631e355b3e335d74b1';
// Only the reviewed S5 integration files are eligible for historical reads.
// Runtime tests still exercise the live source, including Profile and proxy.
const changes = {
  // Only the initial dashboard/Stats hash race guard. Exercised on raw source in planner-stats.
  'components/StudyPlanner.tsx': '61625c8d00c4a6151377de57aa03e687ec6b627709a631c9f23f98bbae9c7262',
  'components/AppearanceProvider.tsx': 'dc1920c205e27617cad017e74419b2d89676c2828a3c6af648b9cea3a7eb0d4c',
  'components/PersonalProfile.tsx': 'cef183522373b305ab3727bd5bb7793923d806668f65a9ae1fae1d65255a4a73',
  'app/api/profile/route.ts': '06510e9b849e223bd7438d4222413ee8212d42647d86be2d2d63e022159aebc5',
  'lib/appearance.ts': 'd07b7612a1398c93f21601e824e614afbe03bd789b42655aac19d10af4cafe95',
  'proxy.ts': '9ff1635a3d33c0b727e4abbfd7ae8613714d696fbb6223ba84de9493d99ef618',
  'app/account/page.tsx': '853caa344fedcf23f8f95bd89835a92cf0067b46a5c24ea1a96f58909dfc6727',
};
export const styled = [
  'app/admin/users/AdminUsers.module.css',
  'components/TopicLocationDialog.module.css',
  'components/TopicDetachment.module.css',
  'components/creator/PersonalCardImageAuthoring.module.css',
  'components/study-planner/StudySuggestion.module.css',
  'components/creator/LearnerCardTools.module.css',
  'components/PersonalProfile.module.css', 'components/AccountSettings.module.css',
  'components/application-shell/SocratesShell.module.css',
  'components/study-planner/StatsProgress.module.css', 'components/study-planner/StudyModeStyles.tsx',
];

export function beforeThemes(path, source) {
  if (!Object.hasOwn(changes, path) && !styled.includes(path)) return source;
  const baseline = execFileSync('git', ['show', checkpoint + ':' + path], { cwd: root, encoding: 'utf8' });
  if (styled.includes(path)) {
    // Only color definitions and the approved mountain image can be wrapped.
    const original = source
      .replace(/var\(--theme-(?:surface|soft|text|muted|line|action|hover|heading|rail|canvas), (#[a-f0-9]{6})\)/g, '$1')
      .replaceAll("var(--theme-banner, url('/images/socrates-header-mountains.jpg'))", "url('/images/socrates-header-mountains.jpg')");
    assert.ok(original === baseline, 'Unexpected Official presentation change in ' + path);
  } else {
    assert.equal(createHash('sha256').update(source).digest('hex'), changes[path], 'Unreviewed S5 change in ' + path);
  }
  return baseline;
}

export function readBeforeThemes(url, options) {
  const source = readFileSync(url, options);
  if (url === 'components/StudyPlanner.tsx' && typeof source === 'string') return beforeThemes(url, source);
  if (typeof source !== 'string' || !(url instanceof URL) || !url.href.startsWith(root.href)) return source;
  return beforeThemes(fileURLToPath(url).slice(fileURLToPath(root).length), source);
}
