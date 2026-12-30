import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { loadConceptModule } from './fixtures/concept-media-authoring.mjs';
import { loadMediaModule } from './fixtures/content-media-images.mjs';
import { beforeS10 } from './fixtures/before-s10.mjs';

const routes = loadMediaModule('lib/public-website-routes.ts');
function site(env) {
  const access = loadConceptModule('lib/website-access.ts', { './public-website-routes': routes }, { process: { env } });
  const imports = {
    '@/lib/website-access': access,
    '@/lib/public-website-routes': routes,
    '@/lib/public-website-metadata': loadMediaModule('lib/public-website-metadata.ts'),
  };
  return { ...access, robots: loadMediaModule('app/robots.ts', imports).default(),
    urls: [...loadMediaModule('app/sitemap.ts', imports).default()].map(item => item.url) };
}
const local = { SOCRATES_WEBSITE_ACCESS: 'local', NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:55480' };
const published = { VERCEL_ENV: 'production', SOCRATES_WEBSITE_ACCESS: 'public', SOCRATES_WEBSITE_POLICIES: 'approved' };

test('private by default, local access cannot enable a hosted preview or Production', () => {
  for (const env of [{}, { ...local, VERCEL_ENV: 'production' }, { ...published, VERCEL_ENV: 'preview' },
    { ...published, SOCRATES_WEBSITE_POLICIES: '' }, { ...local, NEXT_PUBLIC_SITE_URL: 'https://www.socratesreviews.com' }]) {
    const current = site(env);
    assert.equal(current.websiteAccess().open, false);
    assert.equal(current.robots.rules.disallow, '/');
    assert.deepEqual(current.urls, []);
  }
  assert.equal(site(local).websiteAccess().open, true);
  assert.deepEqual(site(local).urls, []);
});

test('only exact informational destinations are eligible for indexing and anonymous navigation', () => {
  const current = site(published);
  assert.equal(current.urls.length, 10);
  assert.equal(current.robots.sitemap, 'https://www.socratesreviews.com/sitemap.xml');
  for (const path of routes.websitePaths) {
    assert.ok(current.publicInformation(path));
    assert.ok(current.urls.includes('https://www.socratesreviews.com' + path));
  }
  for (const path of ['/website/admin','/website/contact/send','/website/../admin','/website%2fadmin',
    '/website2','/admin','/account','/profile','/creator','/api/profile','/api/contact','/login','/auth/callback','/']) {
    assert.equal(current.publicInformation(path),false);
  }
});

test('preview images retain the original dimensions without private image metadata', async () => {
  const previews = loadMediaModule('components/public-homepage/public-application-previews.ts').publicApplicationPreviews;
  for (const [key,width,height] of [['dashboard',1360,820],['study',1345,829]]) {
    const info = await sharp('public'+previews[key].src).metadata();
    assert.deepEqual([info.width,info.height,info.format],[width,height,'webp']);
    assert.ok(!info.exif && !info.xmp && !info.iptc);
  }
});

test('the approved routing projection cannot conceal another change to the proxy', () => {
  const actual = readFileSync('proxy.ts','utf8');
  assert.notEqual(beforeS10('proxy.ts',actual),actual);
  assert.equal(beforeS10('proxy.ts',actual+'extra'),actual+'extra');
});

test('consolidated Preview cannot inherit shared public Supabase settings', () => {
  const review = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'review/consolidated-mobile' };
  const config = env => loadConceptModule('next.config.ts', {}, { process: { env } }).default;
  assert.equal(config(review).env.SOCRATES_DISCONNECTED_REVIEW, '1');
  assert.equal(config(review).env.NEXT_PUBLIC_SUPABASE_URL, 'https://disconnected.invalid');
  for (const env of [{}, { ...review, VERCEL_ENV: 'production' }, { ...review, VERCEL_GIT_COMMIT_REF: 'main' }]) {
    assert.equal(config(env).env, undefined);
  }
});
