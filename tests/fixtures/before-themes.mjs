import { beforeS9 } from './before-s9.mjs';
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

// Only historical projections use the pre-S6 files. Runtime tests use live source.
const s6Presentation = {
  // Additional Admin tab, keyboard navigation and direct URL. Live behavior tested in admin-sunrise.
  'app/admin/users/AdminWorkspace.tsx': 'bc7ef798cdfc587295c5078d63c2f3a8a0959282819540b655b547c1225adc06',
  'components/CreatorStudioV2Client.tsx': 'a1a268dac55835cc9076a9c62bfae5b5a9a33ab0fc941f4c8ae12b9c913bb9b0',
  'components/StudyCreatorFlaggedBrowser.tsx': 'b34309ed247864c2c1b078db8580dcf4bbdc8ed5f40f7b49a4f98bfd9706f02a',
  'components/creator/CreatorQuestionSearchPanel.tsx': '2a9bacac9634e1a72cf5fbecd3153155ac87af7fd45bfbe7a707ba12f1389c79',
  'components/SocratesStudyCreatorBrowser.tsx': '6cfbf062b8d3105ce3207940805e332ff1db2cb67a3d82253e50047ffa87e35f',
  'components/ArticleEditorClient.tsx': '675c83de227a5081528432d673e6033486f6d2bf603732a3d32b83b5371d4480',
};
export function beforeS6(path, source) {
  if (!Object.hasOwn(s6Presentation, path)) return source;
  const baseline = execFileSync('git', ['show', 'd04dd41026d8767b40fc43597dbfeae4aa56fa2b:' + path], { cwd: root, encoding: 'utf8' });
  if (createHash('sha256').update(source).digest('hex') !== s6Presentation[path]) return source;
  return baseline;
}

export function beforeThemes(path, source) {
  // Freeze the exact mobile Study integration for historical layout comparisons only.
  // Current behavior is exercised directly by the mobile Study tests.
  if (path === 'components/StudyPlanner.tsx' &&
      createHash('sha256').update(source).digest('hex') === '9c257d69f5624a058c8bfea6f29c9b635c60c0dd7c27e15bd96b38e15877c849') {
    source = execFileSync('git', ['show', '39b4cd6b4429c77ff5747a031308ad1b251688c9:' + path], { cwd: root, encoding: 'utf8' });
  }
  source = beforeS9(path, source);
  source = beforeS6(path, source);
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
