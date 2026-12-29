# S11 · Local Community pilot

The pilot has two gates. The client requires the explicit synthetic flag and exact loopback site and gateway addresses. Migration 148 creates an empty, private enrollment table. An authenticated account needs a fixture enrollment, an example.invalid email, an active account, a permitted role and Library access. No browser grants enrollment. Do not enroll real accounts or enable real distribution.

## Review path

1. Learner → Creator Studio → Community → Share. Choose one saved Card, one Topic with optional descendants, or all eligible Cards grouped by Library. Check the preview and confirm. Search, narrow or deselect to keep each batch at 100 items or fewer. Only saved standalone Card text is eligible. References are opt-in. Cards with media are excluded. No private file copies are made.
2. Use My submissions for decisions and withdrawal. Corrections after a request change the submitted copy only. A revised copy returns to vetting. Withdrawing removes the review text and ratings. A withdrawn Card is not available for repeat credit. Source deletion removes non-integrated copies. No legal rights are implied by synthetic confirmation.
3. Administrator → Creator Studio → Community review. Search, filter, open and request changes, reject or approve for Trial. Contributor-facing comments are deliberate decisions. Unmoderated evaluator comments are visible to reviewers only. Refresh by reopening the dialog.
4. A different enrolled learner can open Community / Trial Content on Home, reveal an answer and rate or skip it. This viewer does not start a Study session. One response per reviewer per revision. The original contributor cannot rate that copy. Skip removes the revision from that reviewer's queue.
5. An Administrator may suspend a Trial or accept it for integration. Integration requires a separate confirmed decision. A Card becomes a versioned short-answer Question in the selected published Concept through the existing save function. Trial responses never become learning evidence. There is no automatic promotion.
6. Sourceror submissions identify a target Concept, claim and citation. Approved additions and corrections are appended as attributed source notes, using an existing reviewer-owned source or a new source. Original citations remain intact. The original target revision must still match. No privileged Sourceror role exists.
7. A stable item and revision-specific events preserve decisions, corrections, suspensions and reversals. The current outcome view returns one row per contribution. No reward is calculated. Pending account deletion removes pilot enrollment, authored submissions, reviews by the departing user and linked identity. The independent reconciliation script checks residual rows and retains unrelated records in the preservation fingerprint.

## Verification and boundaries

The Studio uses the isolated S9 synthetic database in the dedicated 2 CPU, 4 GiB development profile. The synthetic launcher and one-time review helper stay outside tracked code. Never use a hosted connection or run the fixture against operational data. Migration 144 is not required. Test both orders on S9 with S8 isolated. Run tests/community-pilot.sql inside an explicit transaction with assertions enabled, then roll it back. The fixture needs a synthetic S5 Demonstration Library, Solar system Topic, published Concepts, one unenrolled Administrator and two unenrolled Learners. It checks actual Question version and source creation, deletion fencing and learning-state digests. Regular tests use npm test. The historical projection removes only the precise reviewed additions at the three S9 integration points.

The pilot deliberately uses synthetic content. Accepted official fixtures use normal historical safeguards. Withdrawal after integration, attribution continuity, removal of incorporated text and retention after account deletion require approved rights rules before any real use. A source reference is not proof of rights. Do not use synthetic consent as a licence. No public sharing, mail, payment, award or real release is authorized.

## S11.1–S11.5 technical acceptance

After the final Trial appearance correction, the S9 plus S11 suite passed 1,960 tests. The combined suite with S8 (2622368) and S10 (1e7b00f) passed 1,986. Both had zero failures and the same four opt-in Migration 108 HTTP exclusions. TypeScript passed. ESLint reported three unused-variable warnings and no errors.

Migration 148 SHA-256 is `c348daaf8ae7e521c09ab1547af737455beb42dccc1b1f8ceb09dbd228fcff37`. The rollback-only synthetic SQL checks passed on S9 alone and with Migration 144 installed both before and after 148. This verifies local compatibility only. Hosted previews must keep the pilot off.

Before real submissions or distribution, Adam must approve consent, licensing, attribution, withdrawal and official incorporation terms with legal assistance as appropriate. Define handling of integrated contributions after deletion or takedown. Separately authorize and verify real enrollment, rights enforcement, moderation, deletion reconciliation and deployment before opening access.
