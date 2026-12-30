# S10 website review

The six primary destinations stay in the existing navigation. FAQ and the three policy destinations are footer links. The exact route list in `lib/public-website-routes.ts` supplies both public access and the sitemap. Never add application paths, API prefixes or arbitrary descendants to this list.

## Access and publication

With no configuration, the informational pages require an active Administrator. Local review uses the server setting `SOCRATES_WEBSITE_ACCESS=local`, no Vercel environment and a loopback `NEXT_PUBLIC_SITE_URL`. Keep the server bound to loopback. Preview stays restricted. The local and Preview sitemap has no URLs.

Only after separate approval of content, policy wording and public launch, the production build would require `VERCEL_ENV=production`, `SOCRATES_WEBSITE_ACCESS=public` and `SOCRATES_WEBSITE_POLICIES=approved`. Remove the access setting and rebuild to restore restricted behavior. Verify domain bindings, cache headers, login returns, private routes, canonical URLs and the sitemap in the intended environment before announcing access. No DNS or database change is required by this implementation.

## Owner review

Verify applicable contact details, processors, retention and deletion wording against actual operational practices before approving the Privacy draft. Check Terms against rights to educational and user-provided materials, account access and any future commercial terms. Confirm Cookies against the deployed session and storage inventory. Revisit these pages before adding tracking, public correspondence, registration or purchases.

## Future Contact integration

Keep Contact informational only in S10. Do not grant anonymous callers the authenticated S8 submission function. After S8 delivery verification and separate public-intake approval, connect a validated server endpoint to the existing Inbox thread and entry model. Record the website source separately from authenticated help. Map only accepted categories. Enforce request limits, abuse controls, duplicate protection and generic acknowledgments that do not disclose account existence. Never treat a supplied email as an authenticated account. Confirm address ownership and contact consent before enabling replies. Keep private notes out of external messages and respect withdrawal, deletion and retention rules. Exercise controlled synthetic submissions, Inbox receipt, consent withdrawal, retry and reply handling before opening intake. Keep registration and payment decisions separate under S12.
