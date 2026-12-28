import PublicHomepage from '@/components/public-homepage/PublicHomepage';
import { websiteViewer } from '@/lib/server-website-preview-access';
import { websiteMetadata } from '@/lib/public-website-metadata';

export const metadata = websiteMetadata('/website', 'Socrates | Learn Anything. Master What Matters.',
  'Explore active recall, personalized review, Study Goals and progress tracking with Socrates.');

export default async function Website() {
  return <PublicHomepage authenticated={await websiteViewer('/website')} />;
}
