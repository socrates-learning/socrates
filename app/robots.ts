import type { MetadataRoute } from 'next';
import { websiteAccess } from '@/lib/website-access';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return websiteAccess().published ? {
    rules: { userAgent: '*', allow: ['/website', '/images/', '/brand/', '/_next/'], disallow: '/' },
    sitemap: 'https://www.socratesreviews.com/sitemap.xml',
  } : { rules: { userAgent: '*', disallow: '/' } };
}
