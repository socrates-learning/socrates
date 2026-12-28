import PublicInformationPage from '@/components/public-website/PublicInformationPage';
import styles from '@/components/public-website/PublicInformationPage.module.css';
import { websiteMetadata } from '@/lib/public-website-metadata';
import { websiteAccess } from '@/lib/website-access';

export const metadata = websiteMetadata('/website/cookies', 'Cookies | Socrates', 'Learn how browser storage supports sign-in and selected learning application features.');

const sections = [
  [
    "Sign-in cookies",
    "Socrates uses Supabase authentication cookies to maintain and refresh your signed-in session. Blocking these cookies can prevent sign-in and access to protected pages."
  ],
  [
    "Local storage",
    "Some application tools use browser storage for tasks such as restoring Creator Studio context or signaling catalog updates across tabs. Saved appearance preferences are also associated with your account."
  ],
  [
    "Your controls",
    "Use Log Out before leaving a shared device. Your browser can block or clear cookies and site data. Clearing local data may sign you out or remove local context. It does not delete your account or erase your saved study history."
  ]
] as const;

export default function CookiesPage() {
  return <PublicInformationPage currentPage="/website/cookies"
    eyebrow={websiteAccess().published ? 'Cookies' : 'Cookies · Draft for owner review'}
    title="Cookies and browser storage" introduction={metadata.description!}>
    <section className={styles.section} aria-label="Cookies">
      {sections.map(([heading, copy]) => <div key={heading} className={styles.sectionHeading}>
        <h2>{heading}</h2>
        <p>{copy}</p>
      </div>)}
    </section>
  </PublicInformationPage>;
}
