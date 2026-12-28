import { isPublicWebsitePath } from './public-website-routes';

// Server settings only. Hosting Previews and unconfigured installations stay private.
export function websiteAccess() {
  const mode = process.env.SOCRATES_WEBSITE_ACCESS;
  const local = mode === 'local' && !process.env.VERCEL_ENV &&
    /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(process.env.NEXT_PUBLIC_SITE_URL ?? '');
  const published = mode === 'public' && process.env.VERCEL_ENV === 'production' &&
    process.env.SOCRATES_WEBSITE_POLICIES === 'approved';
  return { open: local || published, published };
}

export function publicInformation(path: string) {
  return websiteAccess().open && isPublicWebsitePath(path);
}
