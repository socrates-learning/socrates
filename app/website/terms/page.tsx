import PublicInformationPage from '@/components/public-website/PublicInformationPage';
import styles from '@/components/public-website/PublicInformationPage.module.css';
import { websiteMetadata } from '@/lib/public-website-metadata';
import { websiteAccess } from '@/lib/website-access';

export const metadata = websiteMetadata('/website/terms', 'Terms | Socrates', 'These terms describe existing account access, educational use and the status of planned services.');

const sections = [
  [
    "Access",
    "Use your own administrator-provided account. Keep your sign-in details private and use only the Libraries and tools available to your account. Do not attempt to access another learner’s information."
  ],
  [
    "Educational use",
    "Socrates supports study and review. Progress estimates and comparison results describe recorded learning activity. They cannot guarantee an examination result or professional competence."
  ],
  [
    "Materials",
    "Use only material you have permission to add. Personal Cards and notes are distinct from official content. Access to a Library does not grant permission to republish it. Official authoring is restricted to authorized administrators."
  ],
  [
    "Availability and purchases",
    "Public registration, purchases and public message submissions are closed. The planned educational packages do not currently grant any purchase or lifetime-access entitlement. Prices, contents and future updates are undecided."
  ],
  [
    "Account questions",
    "Contact the administrator who provided your access for help. Review the deletion instructions in Account Settings before confirming a permanent deletion."
  ]
] as const;

export default function TermsPage() {
  return <PublicInformationPage currentPage="/website/terms"
    eyebrow={websiteAccess().published ? 'Terms' : 'Terms · Draft for owner review'}
    title="Using Socrates" introduction={metadata.description!}>
    <section className={styles.section} aria-label="Terms">
      {sections.map(([heading, copy]) => <div key={heading} className={styles.sectionHeading}>
        <h2>{heading}</h2>
        <p>{copy}</p>
      </div>)}
    </section>
  </PublicInformationPage>;
}
