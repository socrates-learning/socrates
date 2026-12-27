import { beforeThemes } from './before-themes.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Only for frozen release assertions. First protect the complete current file
// against the accepted commit, then run the original assertions on the exact
// earlier blob. Never select a reference from HEAD or from a failing hash.
const revisions = {
  "6790a70": "6790a70d5ddca5f757bd95b1077efb115fbf500a",
  "01b5f89": "01b5f89d31e9fcfd434aff6c57d8f32ee96866dc",
  "329448d": "329448d2226b74bd0e9cc79ebe7c2e5ae9548e0e",
  "205e786": "205e78669c2e80f4e753ff63b34a53b22bc7b70c",
  "8f67d7a": "8f67d7a621368efc6444903a1ef396a639bc1b19",
  "202fb3c": "202fb3c1288eaa60701565b43cd5399b2a56b757",
  "3504a81": "3504a81bdd01af1fff0c1379015b4903b2813dac"
};
const planner = 'components/StudyPlanner.tsx';
const creator = 'components/CreatorStudioV2Client.tsx';
const allowed = {
  // After the visual release: Inbox, Home scroll, placements, Card tools,
  // private media, role management and the two creation retirements.
  '01b5f89': [planner, creator, 'lib/server-creator-route-access.ts', 'lib/library-context.ts', 'app/home.css', 'app/admin/users/page.tsx',
    'app/admin/users/AdminUsers.module.css', 'lib/creator-capabilities.ts',
    'components/CreatorTopicTreeInteraction.tsx', 'components/StudyCreatorFlaggedBrowser.tsx',
    ...['CreatorStudioChrome', 'CreatorLearnerQuestionsWorkspace', 'PersonalCardField',
      'StandaloneCustomCardWorkspace'].map(name => 'components/creator/' + name + '.tsx')],
  '329448d': [planner], // Study suggestions before independent placements
  '205e786': [planner, 'components/study-planner/StatsFlaggedReview.tsx'], // before 7e8d3bf count badges and 202fb3c private images
  '8f67d7a': ['components/study-planner/PlannerStats.tsx',
    'components/study-planner/StudyGoals.tsx'], // before placement-aware Stats and Goals
  '3504a81': ['components/StudyCreatorFlaggedBrowser.tsx', 'components/creator/CreatorStudioChrome.tsx'],
  '202fb3c': ['lib/account-deletion-recovery.mjs'], // 38cf5bd final-Admin recovery guard
};

function blob(revision, path) {
  return execFileSync('git', ['show', revisions[revision] + ':' + path], {
    cwd: new URL('../../', import.meta.url), encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
  });
}

export function beforeSuggestions(path, source) {
  assert.equal(path, planner);
  assert.ok(source === blob('329448d', path), 'Unexpected planner after independent placement projection');
  return blob('01b5f89', path);
}

export function releaseSource(revision, path, source) {
  assert.ok(allowed[revision]?.includes(path), 'Unreviewed projection: ' + path);
  const current = beforeThemes(path, readFileSync(new URL('../../' + path, import.meta.url), 'utf8'));
  if (source !== undefined) assert.ok(source === current, 'Unexpected input for projection: ' + path);
  assert.ok(current === blob('6790a70', path), 'Unreviewed change since migration 140: ' + path);
  return blob(revision, path);
}
