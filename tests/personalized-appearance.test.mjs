import { loadMediaModule } from './fixtures/content-media-images.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadConceptModule } from './fixtures/concept-media-authoring.mjs';
import { beforeThemes, styled } from './fixtures/before-themes.mjs';
import * as appearance from '../lib/appearance.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('app/themes.css');
const vars = text => Object.fromEntries([...text.matchAll(/--(?:theme|appearance)-([\w-]+): (#[0-9a-f]+);/g)]
  .map(([, key, hex]) => [key, hex]));
function luminance(hex) {
  assert.ok(hex);
  const [r,g,b] = hex.slice(1).replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3').match(/../g).map(pair => {
    const x = parseInt(pair, 16) / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  });
  return r * .2126 + g * .7152 + b * .0722;
}
function contrast(a,b,min = 4.5) {
  const [lo,hi] = [luminance(a), luminance(b)].sort((x,y) => x-y);
  assert.ok((hi+.05)/(lo+.05) >= min, a + ' on ' + b);
}

test('legacy metadata resolves independently and unknown themes cannot inject styles', () => {
  for (const value of appearance.APPEARANCES) {
    for (const theme of [undefined, null, 'url(x)', 'unknown', ...appearance.THEMES]) {
      assert.deepEqual(appearance.accountPreference({ socrates_theme: theme, socrates_appearance: value }),
        { theme: appearance.THEMES.includes(theme) ? theme : 'official', appearance: value });
    }
  }
  assert.deepEqual(appearance.accountPreference(), { theme: 'official', appearance: 'light' });
  assert.doesNotMatch(css, /@import|animation:|transition:/);
});

test('theme photography is limited to approved local banner, STUDY and card assets', () => {
  const cards = read('components/AppearanceSelector.module.css');
  let remaining = css;
  for (const [slot, file] of [['header', 'socrates-header-mountains.jpg'], ['study', 'socrates-mountains.jpg']]) {
    const declaration = "--official-" + slot + "-image: url('/images/" + file + "');";
    assert.ok(remaining.includes(declaration));
    remaining = remaining.replace(declaration, '');
  }
  assert.ok(css.includes('--official-card-image: var(--official-header-image)'));
  assert.ok(cards.includes('var(--official-card-image)'));
  for (const theme of ['coastal', 'astro']) {
    for (const slot of ['header', 'study', 'card']) {
      const file = theme + '-' + slot + '.webp';
      const token = '--' + theme + '-' + slot + '-image';
      const declaration = token + ": url('/images/" + file + "');";
      assert.ok(remaining.includes(declaration));
      remaining = remaining.replace(declaration, '');
      assert.ok((slot === 'card' ? cards : css).includes('var(' + token + ')'));
      const bytes = readFileSync(new URL('../public/images/' + file, import.meta.url));
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
      for (let pos = 12; pos < bytes.length;) {
        const length = bytes.readUInt32LE(pos + 4);
        assert.ok(!['EXIF', 'XMP '].includes(bytes.toString('ascii', pos, pos + 4)));
        pos += 8 + length + (length % 2);
      }
    }
  }
  assert.doesNotMatch(remaining, /url\s*\(/i);
});

test('decorative headers and STUDY use distinct approved photos and responsive crops', () => {
  assert.doesNotMatch(css, /--(?:coastal|astro)-art/);
  for (const theme of ['coastal', 'astro', 'simple']) {
    const rules = css.split('}').filter(block => block.includes('[data-theme="' + theme + '"]'));
    const banner = theme === 'simple' ? '--simple-art' : '--' + theme + '-header-image';
    const study = theme === 'simple' ? '--simple-art' : '--' + theme + '-study-image';
    assert.ok(rules[0].includes('--theme-banner: var(' + banner + ')'));
    assert.ok(rules[0].includes('--theme-study: var(' + study + ')'));
    if (theme !== 'simple') {
      for (const placement of ['home', 'workspace', 'session']) {
        const token = '--' + placement + '-position';
        assert.equal(rules.filter(rule => rule.includes(token + ':')).length, 2);
        assert.ok(css.includes('background-position: var(' + token + ')'));
      }
    }
  }
  assert.ok(css.includes('background-image: var(--home-overlay), var(--theme-banner)'));
  assert.ok(css.includes('background-image: var(--workspace-overlay), var(--theme-banner)'));
  assert.ok(css.includes('background-image: var(--study-overlay), var(--theme-study)'));
  assert.ok(css.includes('--banner-limit: 1600px'));
  assert.ok(css.includes('--banner-height: clamp(156px, 16vw, 200px)'));
});

for (const theme of ['coastal', 'astro', 'simple']) {
  const blocks = css.split('}').filter(s => s.includes('[data-theme="' + theme + '"]'));
  for (const mode of ['light', 'navy', 'midnight']) test(theme + ' ' + mode + ' text, controls and feedback contrast', () => {
    const light = mode === 'light';
    const colors = { ...vars(blocks[0]), ...(!light && vars(blocks[1])),
      ...(mode === 'midnight' && vars(css.split('}').find(s => s.includes('="midnight"')))) };
    const feedback = light ? vars(css.split('}').find(s => s.includes('--appearance-danger:'))) : vars(read('app/appearance.css'));
    for (const surface of [colors.surface, colors.soft, colors.canvas]) {
      for (const ink of [colors.text, colors.muted, colors.heading, feedback.success, feedback.danger, feedback.warning]) {
        contrast(ink, surface);
      }
    }
    contrast(colors.line, colors.surface, 3);
    contrast(colors.action, '#fffdf8');
    contrast(colors.hover, '#fffdf8');
    contrast(colors.rail, colors.highlight);
  });
}

test('actual root follows System changes, cleans up listeners and forces website to Official', () => {
  let path = '/', effect, listener;
  const preference = { theme: 'astro', appearance: 'system' };
  const dataset = {};
  const media = { matches: true, addEventListener(_, fn) { listener = fn; }, removeEventListener(_, fn) { assert.equal(listener, fn); listener = null; } };
  const root = loadConceptModule('components/AppearanceRoot.tsx', {
    react: { useLayoutEffect: fn => { effect = fn; } },
    'next/navigation': { usePathname: () => path }, '@/lib/appearance': appearance,
    './AppearanceProvider': { useAppearance: () => ({ preference }) },
  }, { document: { documentElement: { dataset } }, window: { matchMedia: () => media } });
  root.AppearanceRoot();
  const cleanup = effect();
  assert.deepEqual(dataset, { theme: 'astro', appearance: 'navy' });
  media.matches = false; listener();
  assert.equal(dataset.appearance, 'light');
  cleanup(); assert.equal(listener, null);
  for (path of ['/website', '/website/about']) {
    media.matches = true;
    root.AppearanceRoot();
    const stop = effect();
    assert.deepEqual(dataset, { theme: 'official', appearance: 'light' });
    stop();
  }
});

test('Official fallbacks reconstruct the checkpoint and reject unrelated edits', () => {
  for (const path of styled) {
    const current = read(path);
    beforeThemes(path, current);
    assert.throws(() => beforeThemes(path, current + '\nbody { display:none }'), /Unexpected Official/);
  }
  assert.match(read('app/account/page.tsx'), /<AppearanceSummary \/>/);
  assert.doesNotMatch(read('app/account/page.tsx'), /<AppearanceSelector /);
  assert.match(read('app/profile/page.tsx'), /section === 'preferences'/);
  assert.match(read('app/layout.tsx'), /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
});

test('initial palette comes only from authenticated metadata and cannot grant authoring', async () => {
  const response = (kind, value) => ({ kind, value, headers: new Headers(), cookies: { set() {} } });
  let claims = null;
  const client = {
    auth: { getClaims: async () => ({ data: { claims } }) },
    from(table) {
      assert.equal(table, 'user_roles');
      return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { role: 'learner' } }) };
    },
  };
  const { proxy } = loadConceptModule('proxy.ts', {
    '@/lib/website-access': { websiteAccess: () => ({ open:false, published:false }), publicInformation: () => false },
    'next/server': { NextResponse: { next: value => response('next', value), redirect: value => response('redirect', value) } },
    '@supabase/ssr': { createServerClient: () => client },
    '@/lib/request-auth-context': loadMediaModule('lib/request-auth-context.ts'),
    '@/lib/request-performance': loadMediaModule('lib/request-performance.ts'),
    '@/lib/creator-route-access': loadMediaModule('lib/creator-route-access.ts'),
    '@/lib/creator-data-access': loadMediaModule('lib/creator-data-access.ts'),
  }, { crypto, performance, Headers, process: { env: {} } });
  async function visit(path) {
    const nextUrl = new URL('https://fixture.invalid' + path);
    nextUrl.clone = () => new URL(nextUrl);
    const headers = new Headers({ 'x-socrates-palette': 'coastal:navy', 'x-socrates-path': '/website' });
    return proxy({ nextUrl, url: nextUrl.href, headers, cookies: { getAll: () => [] } });
  }
  assert.equal((await visit('/login')).value.request.headers.get('x-socrates-palette'), null);
  claims = { sub: 'owner', user_metadata: { socrates_theme: 'astro', socrates_appearance: 'system', role: 'admin' } };
  const headers = (await visit('/profile')).value.request.headers;
  assert.equal(headers.get('x-socrates-palette'), 'astro:system');
  assert.equal(headers.get('x-socrates-path'), '/profile');
  assert.equal((await visit('/admin/users')).kind, 'redirect');
});
