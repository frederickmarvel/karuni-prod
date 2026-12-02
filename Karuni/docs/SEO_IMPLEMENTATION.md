# Technical SEO and Google Ads Tracking

## Initial audit findings

Audit date: 2026-12-02. The implementation branch was created from production release commit `9ce886b` before application files were changed.

### Architecture and rendering

- Karuni uses a custom Node.js HTTP server (`server.mjs`) and framework-free HTML, CSS, and JavaScript. There is no React/Vue/Next-style head manager.
- `/`, `/models`, and `/docs` return the same `public/index.html`; client JavaScript scrolls to the requested section. Important landing-page copy is present in the initial HTML, but every route initially receives the same title and description.
- `/arcade`, `/login`, `/register`, `/admin`, and `/admin/login` use dedicated HTML documents. `/dashboard` uses `index.html` after authentication.
- Static assets are loaded into an in-memory map at server startup. HTML is server-selected, so route-specific metadata can be rendered into the initial response without introducing a UI framework or a separate rendering service.

### Existing metadata and index controls

- `index.html` initially contains a title, description, viewport, and theme color only. It has no canonical URL, Open Graph tags, Twitter Card tags, or structured data.
- The arcade page has a title and description but no canonical or social metadata.
- Authentication, workspace, billing, API key, and administration screens have no `noindex` metadata or `X-Robots-Tag` response header.
- No `robots.txt` or `sitemap.xml` exists. The live production endpoints returned HTTP 404 during the audit.
- Unknown routes correctly return HTTP 404. The live audit confirmed `/seo-audit-missing-route` returned 404 rather than the application shell.
- Known public and authentication routes are redirected to the configured canonical host when the request host differs.

### Routes found

Public HTML routes: `/`, `/models`, `/docs`, and `/arcade`.

Private or non-search HTML routes: `/login`, `/register`, `/google-login` (redirect), `/dashboard`, `/admin`, and `/admin/login`. Billing, wallet, API key, usage, support, and administration functions are contained within `/dashboard` or `/admin` and their authenticated `/api/*` endpoints.

Public machine/API routes include `/health`, `/api/catalog`, `/v1/models`, and `/v1/chat/completions`. Authenticated APIs include account, usage, keys, checkout, referral, support, payment, and administration endpoints.

### Headers and status behavior

- The server already emits `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, CSP, and HSTS on the configured HTTPS origin.
- The default `Cache-Control: no-store` applies to HTML and static assets. This is safe but prevents effective browser caching and increases repeat-load cost; caching changes must remain conservative because assets and HTML currently share one response path.
- CSP currently permits only same-origin scripts and images (plus the QR provider image host). Google Identity receives a separate route-specific CSP. Any Google tag integration therefore requires narrowly scoped, configuration-dependent CSP sources.

### Existing analytics and attribution

- No Google tag, Google Analytics, Google Ads conversion code, consent implementation, click-ID capture, or other analytics integration was found.
- Registration and checkout do not currently persist `gclid`, `gbraid`, or `wbraid` values.
- Backend payment settlement is idempotent at the deposit/order level, but there is no marketing conversion outbox or delivery acknowledgement. Client-only payment tracking would therefore be vulnerable to reload and retry duplication.

### Payment and conversion boundaries

- QRIS and cryptocurrency top-ups are credited only after backend/provider confirmation. `payment_orders.amount_idr` is the customer top-up value; cryptocurrency `invoice_amount_idr` can include an exchange-rate buffer and must not be used as the Ads conversion value.
- Payment references and provider transaction IDs are already unique and suitable as conversion transaction IDs.
- Registration, API key creation, successful API settlement, checkout creation, and confirmed payment settlement have distinct server-side boundaries that can enqueue durable, account-scoped conversion events.

### Performance and responsive baseline

- Landing content is available without waiting for JavaScript.
- The landing shell loads the small canvas-based `retro3d.mjs` module. A large local Three.js bundle remains in the repository but is not imported by the landing route. The arcade module is isolated to `/arcade`.
- Existing pages use responsive CSS and viewport metadata. Browser regression tests are required at desktop and mobile widths after metadata, consent UI, and tracking hooks are added.

### Security and privacy baseline

- Session cookies are HTTP-only, `SameSite=Strict`, and `Secure` on HTTPS.
- Request origin checks protect browser POST endpoints. Payment callbacks validate provider signatures.
- Tracking must never serialize passwords, API keys, chat/request bodies, support content, payment credentials, email addresses, or customer account state. Only allowlisted event names, pseudonymous event IDs, click IDs (with consent), currency, and confirmed IDR values may cross the analytics boundary.

## Files modified

- `seo.mjs`: route metadata, canonical URLs, structured data, index policy helpers, robots, and sitemap generation.
- `server.mjs`: server-rendered route variants, SEO endpoints, security headers, tracking configuration, attribution endpoints, and conversion delivery endpoints.
- `store.mjs` and `postgres/store.mjs`: additive attribution and conversion-outbox tables plus transactional milestone hooks.
- `public/tracking.js` and `public/tracking.css`: basic Consent Mode v2, privacy controls, click-ID handling, Google tag loading, and outbox delivery.
- `public/google-client.js`: consented attribution is included in registration requests only.
- `public/karuni-social-preview.png`: generated retro-brutalist social preview asset (1731×909 PNG).
- `.env.example` and `scripts/deploy-preflight.mjs`: documented and validated configuration.
- `test/auth-routes.test.mjs`, `test/sqlite.test.mjs`, `postgres/test.mjs`, and `test/browser-support.mjs`: metadata, index policy, outbox, deduplication, and responsive regressions.

No pricing, balance conversion, provider reconciliation, authentication decision, API request payload, or support-ticket behavior was changed.

## SEO architecture

`server.mjs` reads the existing HTML files and creates route-specific responses with `seo.mjs`. This retains the Classic frontend while ensuring titles, descriptions, canonicals, social tags, and home-page JSON-LD are present in the initial HTML response.

Public canonical routes are:

| Route | Search intent |
| --- | --- |
| `/` | Product and unified API gateway overview |
| `/models` | Available models and pricing |
| `/docs` | API quick start and documentation |
| `/arcade` | Public Karuni arcade page |

Each has a self-referencing `https://karuni.app` canonical, Open Graph metadata, a large Twitter card, and the shared preview image. The home page includes conservative `Organization` and `WebSite` JSON-LD containing only the verified name, production URL, language, and image. No address, telephone, legal identifier, or social account was invented. Google recommends placing Organization data on the home page and adding only applicable properties: <https://developers.google.com/search/docs/appearance/structured-data/organization>.

`/robots.txt` advertises `/sitemap.xml` and discourages crawling of private/application routes. This is backed by `noindex,nofollow,noarchive` HTML metadata and `X-Robots-Tag` headers for authentication, dashboard, administration, API, and OpenAI-compatible endpoints. Robots exclusions alone are not relied on for removal because Google documents that `noindex` or access control is the correct indexing control: <https://developers.google.com/search/docs/crawling-indexing/robots/intro>.

The sitemap contains only the four canonical public pages. Canonical elements and sitemap URLs agree, following Google’s canonical guidance: <https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls>.

Unknown routes continue to return HTTP 404 JSON responses and do not fall back to a 200 application shell.

## Environment configuration

The custom Node server reads the requested variables directly; no public build-time prefix is needed. These values are public measurement identifiers, not secrets, but they still belong in the uncommitted deployment `.env`:

```dotenv
GOOGLE_ADS_ID=AW-123456789
GOOGLE_ADS_TOPUP_LABEL=replace_with_repeat_topup_label
GOOGLE_ADS_FIRST_TOPUP_LABEL=replace_with_first_topup_label
GOOGLE_ADS_SIGNUP_LABEL=replace_with_signup_label
GOOGLE_ANALYTICS_ID=G-ABCDEF1234
KARUNI_SEO_LASTMOD=2026-12-02
```

Leave all Google measurement values blank to disable the tag and consent interface. `GOOGLE_ANALYTICS_ID` is required to report `first_api_key`, `first_api_call`, and `checkout` because no Ads labels were specified for those events. Ads-only configuration reports the three labelled Ads conversions.

Startup fails closed for malformed IDs by treating them as disabled. Deployment preflight also rejects malformed IDs/labels and labels configured without `GOOGLE_ADS_ID`.

## Consent, attribution, and privacy

The browser establishes Consent Mode v2 defaults for `ad_storage`, `analytics_storage`, `ad_user_data`, and `ad_personalization` before any tag configuration. The Google tag is not downloaded until the visitor grants consent (basic consent mode). The visitor can decline without affecting essential account, API, or payment functions and can reopen the choice using **Privacy choices**.

Google’s current consent setup and validation references are:

- <https://developers.google.com/tag-platform/security/guides/consent>
- <https://developers.google.com/tag-platform/security/guides/consent-debugging>

`gclid`, `gbraid`, and `wbraid` values are allowlisted by name and character set. They remain in memory on the landing page until consent is granted, then persist in first-party storage and are submitted to the authenticated server. No click ID is persisted before consent. Attribution survives same-origin registration/navigation and is stored once per account with additive updates.

The analytics boundary never includes email, password, API keys, prompts, model responses, support content, payment credentials, provider payloads, account balances, or raw request diagnostics.

## Conversion event definitions

| Event | Authoritative boundary | Destination | Value / transaction ID |
| --- | --- | --- | --- |
| `signup` | Customer row committed by email or Google registration | GA4 and Ads signup label | No monetary value; `signup:<uid>` |
| `first_api_key` | First post-deployment key milestone inserted in the key transaction | GA4 | No value; `key:<uid>` |
| `first_api_call` | First successfully settled API request | GA4 | No value; `api:<uid>` |
| `checkout` | Provider checkout successfully activated | GA4 | Requested top-up IDR; `checkout:<reference>` |
| `first_topup` | First deposit for the account committed after provider-confirmed settlement | GA4 and first-top-up Ads label | `payment_orders.amount_idr`; `topup:<reference>` |
| `repeat_topup` | Later provider-confirmed deposit committed | GA4 and repeat-top-up Ads label | `payment_orders.amount_idr`; `topup:<reference>` |

The IDR value excludes promotional/referral credit and, for cryptocurrency, excludes `invoice_amount_idr` exchange-rate buffer charges. The first top-up is sent only to the first-top-up Ads action; it is not also sent to the repeat-top-up action.

`marketing_events.transaction_id` is unique and each milestone uses an idempotent event key. Events are account-scoped, retained until the browser receives Google’s event callback, and only then acknowledged; a timeout leaves the event pending. A reload can retry the same transaction ID, allowing Google Ads to deduplicate it in addition to database deduplication. Google recommends transaction IDs for purchase deduplication: <https://support.google.com/google-ads/answer/6386790>.

## Database migration

Startup applies additive `CREATE TABLE IF NOT EXISTS` statements for:

- `marketing_attribution`: one consented click-ID record per user.
- `marketing_events`: durable event kind, unique transaction ID, optional confirmed IDR value, creation time, and acknowledgement time.

Existing user, request, key, ledger, deposit, payment, support, and audit rows are not rewritten or deleted. Payment event insertion occurs inside the existing settlement transaction, after deposit creation and before commit. Historical payments remain unchanged; their next payment is correctly classified using the existing `deposits` count.

Before production rollout, take the normal PostgreSQL backup. The migration is forward-compatible and does not require rerunning `postgres/init.sql`.

## Google Search Console configuration

1. Add and verify the `karuni.app` Domain property (preferred) using a DNS TXT record, or use the exact `https://karuni.app/` URL-prefix property.
2. Inspect `/`, `/models`, `/docs`, and `/arcade`; confirm the declared canonical equals the selected canonical after crawling.
3. Submit `https://karuni.app/sitemap.xml` under **Sitemaps**. Google documents sitemap submission here: <https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap>.
4. Use URL Inspection on `/login`, `/register`, and a signed-out `/dashboard`; verify they are excluded by `noindex` or authentication.
5. Run the home page through Rich Results Test / Schema Markup Validator and confirm the Organization/WebSite objects parse without invented fields.
6. Monitor Page indexing, Core Web Vitals, and HTTPS reports after release. A sitemap aids discovery but does not guarantee indexing.

## Google Ads and Analytics configuration

1. Create a GA4 web data stream for `https://karuni.app` and place its `G-...` measurement ID in `GOOGLE_ANALYTICS_ID`.
2. In Google Ads, create separate website conversion actions for registration, first top-up, and repeat top-up. Copy the common `AW-...` ID and each event label into the matching variables.
3. Configure **signup** and **first top-up** as primary actions appropriate for bidding. Keep repeat top-up primary/secondary according to campaign strategy. Do not configure a second generic top-up action to fire for first top-ups.
4. For top-up conversions, use **Every** counting; transaction IDs protect retries. For signup, use **One** counting if one registration per ad interaction is desired.
5. Link Google Ads and GA4 if GA audiences or GA events will be used in Ads. Do not import the labelled Ads events again from GA4 as additional primary actions.
6. Deploy first to staging with real test measurement IDs. In Tag Assistant, verify denied defaults, consent updates, one tag instance, no CSP errors, event names, IDR currency/value, and stable transaction IDs. Google’s CSP source requirements and Tag Assistant troubleshooting are documented at <https://developers.google.com/tag-platform/security/guides/csp>.
7. Use Ads conversion diagnostics and GA4 DebugView/realtime reports before enabling bidding optimization.

## Performance and responsive review

- Important landing content remains in initial HTML and does not depend on tag or API loading.
- The Google tag is absent when unconfigured and deferred until consent when configured.
- Static CSS, JavaScript, fonts, brand assets, and the social image now use a conservative one-hour cache plus stale-while-revalidate; HTML and authenticated APIs remain `no-store`.
- The social preview image is referenced as metadata and is not downloaded as a visible landing-page asset during normal rendering.
- The landing animation already respects `prefers-reduced-motion`, document visibility, and intersection visibility. The large local Three.js file is not loaded by the main page.
- The consent panel uses existing navy/cream/black Classic colors, hard borders, and offset shadows. It introduces no UI framework.
- Playwright checks cover 320, 375, 390, 430, 768, 900, 1024, and 1440 px across landing, support, and admin surfaces with no horizontal overflow.

## Security findings

- Tracking configuration is strictly allowlisted and contains no private credential.
- Attribution accepts only three known keys with bounded values; unexpected fields are discarded.
- Marketing fetch/ack/update endpoints require an authenticated session, same-origin POST checks, and account-scoped SQL predicates.
- Event acknowledgement IDs are limited to 50 lowercase 32-character hex values per request.
- CSP additions are enabled only when a valid measurement ID exists and are limited to Google’s documented Analytics/Ads origins. No `unsafe-eval` was added.
- Consent cookies contain only `granted` or `denied`; authentication cookies remain HTTP-only and untouched.
- No customer identifiers are sent as analytics event parameters.

## Test results

Validated on 2026-12-02:

- `npm ci`: passed; 79 packages audited, zero reported vulnerabilities.
- `npm run check`: passed for all JavaScript and ES modules.
- `npm test`: 40/40 tests passed, including live route metadata/index controls and SQLite marketing deduplication.
- `npm run test:browser`: 4/4 Playwright tests passed across mobile and desktop widths, including consent-gated tag loading and revisable privacy choices.
- `npm run test:postgres`: passed against an isolated PostgreSQL 18 container, including billing/usage isolation, additive support migration, and marketing outbox coverage.
- `node scripts/deploy-preflight.mjs` and `docker compose config --quiet`: passed with an isolated non-production validation environment.
- Production Docker image build: passed; the temporary local validation image was removed afterward.
- Live pre-change audit: production returned 200 for four public routes, redirects for private dashboard/admin routes, 404 for unknown routes, and 404 for the then-missing robots/sitemap endpoints.

Google Tag Assistant cannot be meaningfully completed before real measurement IDs are configured on a staging or production-like HTTPS origin. This is a required manual deployment gate, not an automated-test substitute.

## Known limitations

- `/models` and `/docs` still share the landing document and use client-side scrolling. Their initial metadata is route-specific, but most visible HTML overlaps by design.
- The sitemap `lastmod` is deployment-configured rather than derived from Git history.
- Outbox events remain pending when no compatible destination is configured. This preserves later delivery but requires monitoring if measurement stays disabled for a long period.
- Google processing, attribution, and bidding behavior cannot be fully validated with placeholder IDs or without an actual ad click.
- Legal consent language and regional requirements require owner/counsel review; the implementation deliberately defaults to no measurement.

## Deployment procedure

Do not deploy until the feature branch is reviewed and Tag Assistant staging validation is complete.

1. Back up PostgreSQL and record the current application image/commit. Do not recreate or remove the database volume.
2. Add the validated Google IDs/labels and `KARUNI_SEO_LASTMOD` to the target’s existing `.env`. Never replace the entire file or print its contents.
3. Run:

   ```bash
   npm ci
   npm run check
   npm test
   npm run test:browser
   npm run deploy:check
   docker compose config --quiet
   ```

4. Build and validate on staging first. For the authorized production host, use the repository’s existing in-place command:

   ```bash
   docker compose -f compose.yaml -f compose.prod.yaml up -d --build
   ```

5. Wait for PostgreSQL, app, and Caddy health. Verify HTTPS `/health`, `/`, `/models`, `/docs`, `/arcade`, `/robots.txt`, `/sitemap.xml`, signed-out redirects, admin sign-in, and existing payment/API behavior without making a paid request unless separately authorized.
6. Complete Tag Assistant consent/CSP/event validation and Search Console URL inspection.
7. Monitor application errors, CSP console reports, pending marketing-event growth, conversion diagnostics, payment reconciliation, and balances.

No production deployment was performed as part of this implementation.

## Rollback procedure

1. Rebuild/restart the previously recorded application commit or image using the same `.env` and PostgreSQL volume.
2. If measurement alone is at fault, blank the five Google measurement variables and rebuild; tracking and its UI will disable without affecting core functions.
3. Do not drop `marketing_attribution` or `marketing_events`. Older application code ignores these additive tables, preserving evidence and avoiding a destructive rollback.
4. Reverify health, login, API catalog, support, checkout status, and PostgreSQL persistence. Preserve logs and database backup until the incident is closed.
