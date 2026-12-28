import PublicInformationPage from '@/components/public-website/PublicInformationPage';
import styles from '@/components/public-website/PublicInformationPage.module.css';
import { websiteMetadata } from '@/lib/public-website-metadata';
import { websiteAccess } from '@/lib/website-access';

export const metadata = websiteMetadata('/website/privacy', 'Privacy | Socrates', 'Learn about the information used by the existing learning application and informational website.');

const sections = [
  [
    "Accounts and access",
    "Socrates uses your account identity, email, role and Library permissions to sign you in and determine what you can open. Your profile can contain a display name, photo, other details you provide and appearance preferences."
  ],
  [
    "Study activity",
    "Socrates saves your Deck selections, goals, personal content, notes and study history. It uses recorded responses and preferences to guide review and calculate progress. Authorized administrators can review aggregate Concept Quality measurements."
  ],
  [
    "Anonymous comparisons",
    "Eligible official learning activity can contribute to rounded peer results. Each measure requires more than 100 eligible other selectors and more than 100 other comparable learners. Peer results do not identify participants. Personal Cards are excluded."
  ],
  [
    "Hosting and communication",
    "Vercel hosts the web application. Socrates uses Supabase for authentication, database and file storage. Requests can involve technical information such as an IP address and browser details. The public Contact page does not accept messages. Reports submitted through the learning application may be reviewed by authorized staff."
  ],
  [
    "Your choices",
    "Review your Profile and Account Settings to change preferences or request permanent deletion. Deletion removes eligible personal records and invalidates comparison contributions. Protected backups may contain earlier records. Deletion receipts support reconciliation before recovery. For assistance or questions about your information, contact the administrator who provided your access."
  ]
] as const;

export default function PrivacyPage() {
  return <PublicInformationPage currentPage="/website/privacy"
    eyebrow={websiteAccess().published ? 'Privacy' : 'Privacy · Draft for owner review'}
    title="How Socrates uses information" introduction={metadata.description!}>
    <section className={styles.section} aria-label="Privacy">
      {sections.map(([heading, copy]) => <div key={heading} className={styles.sectionHeading}>
        <h2>{heading}</h2>
        <p>{copy}</p>
      </div>)}
    </section>
  </PublicInformationPage>;
}
