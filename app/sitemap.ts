import type { MetadataRoute } from 'next';
import { websiteAccess } from '@/lib/website-access';
import { websitePaths } from '@/lib/public-website-routes';
import { canonical } from '@/lib/public-website-metadata';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  return websiteAccess().published ? websitePaths.map(path => ({ url: canonical(path) })) : [];
}
