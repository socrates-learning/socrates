import { beforeMobile } from './before-mobile.mjs';
import { beforeS10 } from './before-s10.mjs';
import { beforeS11 } from './before-s11.mjs';
import { beforeS12 } from './before-s12.mjs';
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
// S8 boundary for historical projections only. Exact complete files, including
// authorization and handlers. Never substitute a blob for an unrecognized edit.
const correspondence = {
  "app/account/page.tsx": "7e71daebdf1ec09e038e79712864a3f582093c9b75ebcf8cc75639ea9ef44536",
  "app/admin/users/AdminInbox.tsx": "594e337a868318fb0d7b2d036aa3e61ad72775ef3eef39aacbbf8a38b27f69bc",
  "app/admin/users/AdminUsers.module.css": "eadd1ea336f1d469bae09b50237ca4ef7458faef654458d11c1eb212f94eae04",
  "app/admin/users/AdminWorkspace.tsx": "d5128ee148c473381a8fb39639c6b24724d2ea046d32c021b8b994f3bc508156",
  "components/StudyPlanner.tsx": "de19d582492e014f0142e876e5079f30fc62c9d5cebfaf56bd0cb8547dbb5518",
  "components/application-shell/SocratesShell.tsx": "3b3df4adfa6ebf1917d6f393d0e9685cf644d506d432620272fd3d83137f4fff"
};
export function beforeS8(path, source) {
  // S8.7 exact projection. Any other edit must remain visible to preservation tests.
  if (path === 'app/admin/users/AdminInbox.tsx' && createHash('sha256').update(source).digest('hex') === '917b22711ed0982d8cda24556321fd0bb662bb94b89d6f340853425db2b5f83f') {
    source = execFileSync('git', ['show', '5a96a3fb68e29ea862496ee988e1aca0d487ff7a:' + path], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8',
    });
  }
  // Only the trial indicator and delivery labels differ from the accepted S8.5 Inbox.
  if (path === 'app/admin/users/AdminInbox.tsx' && createHash('sha256').update(source).digest('hex') === '683b43acee17b3acb99033eb81bea45650344f91cedd73d2cbe15f2fadcc639f') {
    source = execFileSync('git', ['show', 'cf59644d4118f373dfe80319c82710970693ca40:' + path], { cwd: root, encoding: 'utf8' });
  }
  if (!Object.hasOwn(correspondence, path) || createHash('sha256').update(source).digest('hex') !== correspondence[path]) return source;
  return execFileSync('git', ['show', '061798ff54b8cfd40b2bdc5735e0b317b2b679d7:' + path], { cwd: root, encoding: 'utf8' });
}

export function beforeS6(path, source) {
  source = beforeS8(path, source);
  if (!Object.hasOwn(s6Presentation, path)) return source;
  const baseline = execFileSync('git', ['show', 'd04dd41026d8767b40fc43597dbfeae4aa56fa2b:' + path], { cwd: root, encoding: 'utf8' });
  if (createHash('sha256').update(source).digest('hex') !== s6Presentation[path]) return source;
  return baseline;
}

export function beforeCorrespondence(path, source) {
  return beforeS9(path, beforeS11(path, beforeS12(path, beforeS10(path, beforeMobile(path, source)))));
}

export function beforeThemes(path, source) {
  source = beforeCorrespondence(path, source);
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
