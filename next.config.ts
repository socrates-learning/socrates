import type { NextConfig } from 'next';

// The shared Preview environment inherits Production's public Supabase settings.
// Isolate this review build at compile time, including browser bundles.
const isolatedReview = process.env.VERCEL_ENV === 'preview' &&
  process.env.VERCEL_GIT_COMMIT_REF === 'review/consolidated-mobile';

const config: NextConfig = {
  ...(process.env.VERCEL_ENV === 'production' && process.env.SOCRATES_PRIVATE_FEATURES === 'enabled' && {
    env: { SOCRATES_PRIVATE_CATALOG: '1' },
  }),
  ...(isolatedReview && {
    env: {
      SOCRATES_DISCONNECTED_REVIEW: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'https://disconnected.invalid',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'disconnected',
      NEXT_PUBLIC_SITE_URL: 'https://disconnected.invalid',
    },
  }),
  serverExternalPackages: ['socrates-media-sharp'],
  outputFileTracingIncludes: {
    '/api/content-media/cards/*/drafts/*': [
      './lib/content-media/decoder-worker.cjs',
      './node_modules/socrates-media-sharp/**/*',
      './node_modules/@img/colour/**/*',
      './node_modules/detect-libc/**/*',
      './node_modules/semver/**/*',
    ],
    '/api/profile/photo': [
      './lib/content-media/decoder-worker.cjs',
      './node_modules/socrates-media-sharp/**/*',
      './node_modules/@img/colour/**/*',
      './node_modules/detect-libc/**/*',
      './node_modules/semver/**/*',
    ],
    '/api/content-media/uploads/*': [
      './lib/content-media/decoder-worker.cjs',
      './node_modules/socrates-media-sharp/**/*',
      './node_modules/@img/colour/**/*',
      './node_modules/detect-libc/**/*',
      './node_modules/semver/**/*',
    ],
  },
};

export default config;
