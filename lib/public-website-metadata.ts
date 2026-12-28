import type { Metadata } from 'next';
import type { PublicWebsitePath } from './public-website-routes';

export function canonical(path: PublicWebsitePath) {
  return 'https://www.socratesreviews.com' + path;
}

export function websiteMetadata(path: PublicWebsitePath, title: string, description: string): Metadata {
  return { title, description, alternates: { canonical: canonical(path) } };
}
