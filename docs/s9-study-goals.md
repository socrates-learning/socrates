# S9 local review

The base is released S6 at `061798ff54b8cfd40b2bdc5735e0b317b2b679d7`. Numbers 146 and 147 are provisional. Check installed migration history before either release. Keep 144 and 145 available to S8. No S8 object is required by S9.

## D06 · Temporary Study

Stats → Progress → Study this goal previews the intersection of saved goal locations and eligible active Deck material. Recent lapses, unseen items for coverage and below-threshold Concepts for mastery guide the initial checkboxes. If none need attention, available Topics are offered for review. Completed and overdue goals remain usable. An empty selection cannot start a session. Cram must be off to start a goal session.

The snapshot records version, locations, graph, original scope and retry identity. Resume or end an existing goal explicitly. A changed goal, changed graph or changed scope requires a new review. Algorithm 6 continues to select Questions, schedule reviews and score responses. No Deck preference is rewritten.

## D07–08 · Comparable history

Only prospective, accepted official responses on selected material are evidence of selection. Study and Cram qualify. Compare direct canonical Topic content in one Library with the same ordered Concept and Question version inventory. Incomplete histories, resets and changed inventories cannot be reconstructed from current settings. Never import an inferred count.

Each learner has one exposure row per Library and Topic and at most one observation per milestone. Configure response counts in peer_stats.milestones. Coverage uses distinct Questions. Mastery uses Concepts above 75%. Attempts use the learner's median for first mastery achieved at that point. The peer statistic is the median across eligible learners, rounded to five percentage points or whole attempts. Exclude the viewer. Both selectors and contributors to each measure must separately exceed 100. Responses expose no identifiers or cohort sizes. Only completed UTC weeks contribute peers. Deletion suspends affected results until the next week.

Use reserved test domains or trusted synthetic account metadata for fixtures. Controlled SQL tests emulate eligibility only within rollback. The authenticated synthetic browser intentionally receives the insufficient-history message.

## Verification and integration

* Check 140–143 on the isolated S6 fixture before installation. After 146 use verify_146_goal_sessions.sql in place of the old 141 selector pin. It checks the evidence function and reverses only the eligibility predicates before comparing the five released bodies. Retain 140, 142 and 143 checks. Run verify_147_topic_comparisons.sql after installation.
* On the disposable solar-system fixture, begin a transaction with socrates.synthetic set locally to s6. Load tests/fixtures/s6-learners.sql with fresh identifier prefixes if previous tombstones exist, then tests/s9-study.sql in the same connection with ON_ERROR_STOP and assertions enabled. The test rolls back. Never use hosted data.
* Run npm test, TypeScript, ESLint and the isolated optimized build. Check simultaneous starts with identical and different request IDs, browser reload, explicit exit, active session protection and all four themes.
* For the S8 integration copy, resolve Git history at repository root. In the S8 projection test apply beforeS9 to the source before testing beforeS8, including its unrelated-change rejection. Production code needs no S8 adapter. The local S8 mail trial is outside the migration sequence.
* Include peer_stats and goal_study in future protected captures. Keep restored traffic disabled until the independent deletion ledger is reconciled. Auth deletion cascades through exposures and observations. The reconciliation helper verifies absence for ledger targets and fingerprints other learners and milestone configuration. Run verify_147_topic_comparisons.sql before reopening. Never rebuild missing observations from legacy answers or remove a deletion hold to force results.
