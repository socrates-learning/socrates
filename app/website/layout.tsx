import type { Metadata } from 'next';
import { requireAdminWebsitePreview } from '@/lib/server-website-preview-access';
import { websiteAccess } from '@/lib/website-access';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const enabled = websiteAccess().published;
  return { robots: { index: enabled, follow: enabled } };
}

export default async function WebsitePreviewLayout({ children }: { children: React.ReactNode }) {
  if (!websiteAccess().open) await requireAdminWebsitePreview();
  return children;
}
