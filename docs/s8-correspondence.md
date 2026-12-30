# S8 correspondence · local simulation

The signed-in Account Settings page opens Help & Feedback. All six categories use a signed-in database RPC independent of the active Library. Contact permission defaults off. A verified address is resolved inside the database, bound to the request by an address digest and rechecked at dispatch. Account Settings also lists outstanding permissions for withdrawal. An address change never redirects an earlier conversation to a new address.

Administration → Inbox or /admin/inbox uses the existing Administration workspace. Only active Administrators can read or reply. Selecting an unread record acknowledges just its observed generation for the current Administrator. Alerts default off, contain a generic notice only and are simulated. Inbox data refreshes on focus and once a minute while visible. The existing list still reads successive 200-row pages before client-side filtering. Monitor volume before opening public intake.

## Storage and deletion

Migration 144 builds a private correspondence schema after 143. It references original Inbox messages and official feedback without copying the initial submission, assigning retroactive consent or creating historical alerts. Existing Study Mode submissions and general help continue to use the original Inbox storage. New submissions share the sender lock and the five per ten minutes / twenty per day limits. General and official request receipts preserve retry identity, time, original ID and a fingerprint, without retaining message content. Older five-argument clients cannot provide a retry identity. Upgrade clients before relying on request-level deduplication.

Question reports retain the original Question, Concept, optional session and feedback relationships. Review updates the original open/resolved/dismissed status and the private review metadata in one transaction. Dismissal is available under Resolved. Reports cannot be permanently deleted through the Inbox. Learning responses, mastery and Creator flags are untouched.

* Confirmed revision-checked deletion of an ordinary message removes its thread, notes, consent binding, entries, unread markers and queued alerts. Technical receipts still prevent resurrection. Unmatched, repeated and delayed replies cannot create a new thread.
* Withdrawing permission removes the address digest and reply reference and suppresses outstanding deliveries. Previous correspondence remains under the existing manual Inbox policy. A deleted account loses its contact binding and dependent conversation entries, permissions, receipts, individual read states and associated official reports. Existing general Inbox submissions lose the account association and keep their original text and private notes under the existing policy. Admin authorship on retained replies becomes null on deletion of that Administrator. Usage totals contain only day and volume.
* Existing account-deletion fences protect submission, review, dispatch and receipt. Existing independently confirmed deletion reconciliation ends with the same Auth deletion and foreign-key cascades. No extra ledger, provider replay or change to the signed intent procedure. Never start dispatch against a restored database until deletion reconciliation, post-checkpoint consent withdrawals and message deletions have been accounted for. Manual message deletion and consent withdrawal are not account deletion ledger events. They need separate reconciliation before any future live sending. Retained encrypted backups and any email already delivered are outside active Inbox deletion.
* An outgoing entry is the durable job. A unique submission ID and revision protect retries. The private envelope projects only the outbound text, verified destination and routing fields. No note, original message, sender history, tracking, attachment or rendered HTML is included. Provider outcomes are simulated locally. A known failure can be retried, a terminal delivery cannot regress, and quota exhaustion leaves queued mail pending. The synthetic receiver uses an opaque reference, verified participant and parent delivery ID plus a unique event ID. No recipient lookup or email retrieval is exposed to the browser.

## Local checks

Use the preserved synthetic S6 launcher with its private Docker socket. On an already upgraded stack never reinstall 144. After checking authority, start the isolated profile, run its verify script and run the following in a subshell at the checkout root. Only the disposable synthetic stack is eligible.

```zsh
(
  source .git/info/s6/env
  test "$(docker exec s5db psql -U postgres -XqAt -c "select bool_and(email like '%@example.invalid') from auth.users")" = t || exit 1
  { echo 'begin; set local plpgsql.check_asserts=on;'; cat supabase/verify_144_correspondence.sql tests/s8-correspondence.sql; echo 'rollback;'; } |
    docker exec -i s5db psql -U postgres -XqAt -v ON_ERROR_STOP=1
)
```

The transactional test needs two synthetic Administrators and a fresh synthetic Learner enrolled in a Library with published Questions. Run npm test, TypeScript, ESLint and the preserved optimized local build separately. Serve on loopback and in a separate subshell run `(source .git/info/s6/env; node scripts/s8-simulator.mjs --watch)`. Stop the worker before stopping the temporary testing profile. The worker uses the synthetic SQL adapter and never sends network email.

## Future Resend boundary · off

Use a new Socrates-only account, subject to free-tier eligibility and provider terms. Never fall back to a shared account, existing portfolio environment variable, credential or endpoint. The proposed domain mail.socratesreviews.com is an inert label. No DNS, provider resources or public Contact intake are enabled.

Only after separate approval, verify eligibility, domain control, provider limits, recipient permissions and retention. Provision independent server-only outbound, inbound and webhook secrets for Socrates, each with the minimum supported access. Keep them out of client bundles and local simulation. Verify sending DNS and dedicated receiving MX without replacing root mail routing. Use one signed endpoint for incoming and delivery events. Validate raw payload signatures, freshness, recipient, sender authentication and auto-response restrictions before retrieving plain text. Map provider IDs and RFC message IDs to opaque internal references. Reconcile uncertain sends and delayed events before retrying. Never grant account changes on email identity alone. Keep overages disabled. Verify both directions with approved recipients before activating real delivery. Do not forward any synthetic backlog. The website Contact page remains closed pending separate authorization.
