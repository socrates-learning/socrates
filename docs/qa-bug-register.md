# Socrates QA bug register

Skydive reported these issues during authenticated Production acceptance on C1–C6, build `d2b8882`. Device and browser were unspecified. Both fixes are local and awaiting release approval and independent retesting. Severity is provisional. No Production submission should be modified for retesting.

## SOC-001 — Markdown escapes visible on Community Cards

**P3 · Learner and Administrator · Fixed locally**

In Creator Studio, compare a saved standalone Card beginning with `[Community UAT 2026-12-31 #1]` against the Share preview, My submissions, and the Administrator queue and detail. All should show the same punctuation and formatting. Community showed source escapes before brackets, hyphens and number signs.

The visual editor in `lib/personal-card-authoring.ts` intentionally encodes punctuation for the standalone Card reader. `lib/standalone-custom-cards.ts` trims outer whitespace. Migration 148 reads those fields directly and Migration 150 validates the initial copy against them. An aggregate check confirmed all three initial UAT copies matched their originals. A later revision changed one answer. No source repair is needed.

Community now uses the existing summary and Card reader, including during evaluation. Revisions use the existing visual editor with optional Source. Source contributions, citations and feedback remain literal. Existing restrictions on image sharing still apply. Migration 151 sets the official visual format for future Card integrations. If the official and Card readers would show different text, the Administrator form stops integration and requests a correction. Historical official Questions retain their existing format.

Retest with the three existing submissions and inspect both roles. Use local fixtures for new submissions, edits, official integration, formatting, links, paths, math, code and literal backslashes.

## SOC-002 — Punctuation prevents Administrator search matches

**P2 · Administrator · Fixed locally**

In Creator Studio → Community review, search for `2026`, then `2026-12-31`. Both should match the three UAT submissions. The original search matched the year but missed the date because it searched an escaped, truncated prompt. A read-only count against the current revisions returned zero literal date matches and three matches using the corrected escape handling. All three matched the visible bracketed prefix.

Migration 151 searches full current prompts before paging, retaining literal matches and applying the Card escape alphabet once to Card prompts. The response still limits prompt previews to 180 characters. Authorization, ranking, filters and page size remain unchanged. This is a punctuation fix. The SQL search does not implement a second full Markdown renderer.

Retest the date, `[Community UAT`, `#1]`, Topic and status combinations, page navigation and rapid search changes. Only the latest results should appear. No approval, integration, deletion or resubmission is needed.

## Usability and evidence

- The queue announces updates, hides stale results, and ignores late successes and errors. The previous implementation already cancelled effects. A stale overwrite was not independently confirmed on Production.
- Community-only Study distinguishes no eligible Cards in this selection from a service error.
- The API exposes current revision text, decision history and earlier feedback counts. Earlier text remains stored subject to existing withdrawal and deletion rules. The interface has no prior-text viewer.
- Local evidence includes `tests/community-content.test.mjs` and the rollback-only `tests/community-search.sql` on the isolated synthetic database. The latter uses 32 Cards across two pages, verifies revision isolation and exercises official integration. Existing Community and package recognition checks passed.
- Full suite after correction — 2,005 passed, zero failures, four historical exclusions. TypeScript and focused ESLint passed.
