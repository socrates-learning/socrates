import PublicInformationPage from '@/components/public-website/PublicInformationPage';
import styles from '@/components/public-website/PublicInformationPage.module.css';
import { websiteMetadata } from '@/lib/public-website-metadata';

export const metadata = websiteMetadata('/website/faq', 'Frequently asked questions | Socrates', 'Find answers about signing in, choosing what to study, understanding your progress and managing your account.');

const sections = [
  [
    "How can I get an account?",
    "An administrator provides access. Public registration is closed. If you already have an account, choose Sign In or, if signed in, Back to App."
  ],
  [
    "What if I forget my password?",
    "Use the password recovery link on the sign-in page. For other account issues, contact the administrator who provided your access. Never send anyone your password."
  ],
  [
    "Where can I study?",
    "Open Socrates in a current web browser on a computer, tablet or phone. You can use the web application without installing an app."
  ],
  [
    "How do Study and Cram differ?",
    "Study uses your learning history and preferences to guide review. Cram focuses on the material you select. Accepted responses in either mode can contribute to mastery. How difficult a Question is for you depends on your experience."
  ],
  [
    "What do coverage and mastery mean?",
    "Coverage tracks how much eligible material you have reviewed. Mastery tracks how well you know official Concepts. For Study Goals a Concept counts as mastered when its estimate exceeds 75%. Seeing a Question once does not mean you have mastered its Concept."
  ],
  [
    "Can Socrates help me choose Topics?",
    "Set a goal with a deadline and Topics. In Stats, choose Study this goal to see a suggested focus drawn from your goal and eligible Deck selections. Check or uncheck Topics before starting. Your saved Deck stays unchanged. You can also keep choosing Topics manually."
  ],
  [
    "Where can I review my progress?",
    "Open Stats for progress, Study Goals and Study History. Overlapping goals share progress. A deadline is a planning aid. Estimates depend on the history available."
  ],
  [
    "When can I see anonymous comparisons?",
    "Comparisons use the same official Topic, Library and compatible versions of the material. At 25, 50 or 100 accepted responses, more than 100 other eligible learners must have selected the material and more than 100 must have comparable evidence for each measure. Earlier activity cannot always be compared. Your personal progress remains available even when no comparison is shown."
  ],
  [
    "What do the peer results show?",
    "You may see rounded peer medians for coverage, mastery and attempts to first mastery. The last measure includes only first mastery reached by that milestone. Peer results refresh weekly. There are no names or rankings. Comparisons never change your mastery or which Questions you receive."
  ],
  [
    "How can I change the appearance?",
    "In Profile Preferences, choose Socrates Official, Coastal, Astro or Simple. Select Light, Dark Navy, Midnight Black or System Default independently. Save to keep the changes on your account or discard the preview."
  ],
  [
    "Can I use my own study material?",
    "You can create personal Cards and Topics in Creator Studio within your available Libraries. Personal notes help you remember explanations. Personal material is excluded from anonymous comparisons."
  ],
  [
    "Can I buy a package?",
    "No. Affordable one-time purchases with lifetime access are planned. Prices, contents and terms for future updates have not been set."
  ],
  [
    "How do I request help or delete my account?",
    "Public messages are closed. For assistance, contact your account administrator directly. Review the permanent deletion instructions in Account Settings before confirming deletion."
  ]
] as const;

export default function FaqPage() {
  return <PublicInformationPage currentPage="/website/faq"
    eyebrow="Frequently asked questions"
    title="Questions about Socrates" introduction={metadata.description!}>
    <section className={styles.section} aria-label="Frequently asked questions">
      <div className={styles.faq}>
        {sections.map(([question, answer]) => <details key={question}>
          <summary>{question}</summary>
          <p>{answer}</p>
        </details>)}
      </div>
    </section>
  </PublicInformationPage>;
}
