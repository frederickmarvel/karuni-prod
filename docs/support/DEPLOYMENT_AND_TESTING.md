# Karuni Classic support deployment and test record

## Scope and architecture

The feature extends `control_tickets` additively. Existing ticket IDs, bodies,
statuses, timestamps, and customer-visible `note` values remain in place.
`control_ticket_messages` contains the normalized public/private conversation;
startup migration copies each legacy body and non-empty customer-visible note
once using unique migration tokens. Ticket events, notification outbox records,
in-app notifications, and AI usage are append-only supporting records.

Customer and administrator routes enforce account ownership or the existing
administrator role. All state-changing browser calls retain strict Origin
validation. Administrator replies, notes, assignment, priority, category, and
status changes require a reason and password reauthentication. Private notes
are excluded from customer queries. Linked payment and API request diagnostics
query by both ticket owner and reference and omit request content, API keys,
payment QR URLs, provider credentials, and other mutable actions.

Notifications are persisted before delivery. In-app notifications work without
external configuration. Email (Resend), Telegram, and AI delivery are optional,
retry with bounded exponential backoff, and fail independently of ticket writes.
AI is disabled by default, receives only the public ticket conversation, has no
tools or financial mutation path, records tokens in `support_ai_usage`, and does
not reserve or deduct customer credit.

## Upgrade procedure

1. Back up PostgreSQL with a tested `pg_dump` command appropriate to the target.
2. Record the current application image/commit and verify free disk space.
3. Configure only desired optional support variables from `.env.example`.
4. Run `npm ci`, `npm run check`, `npm test`, `npm run test:postgres`,
   `npm run deploy:check`, and `docker compose config --quiet` in staging.
5. Start the application against the staged database. `initControl()` performs
   idempotent `ADD COLUMN IF NOT EXISTS` and `CREATE TABLE IF NOT EXISTS` work,
   followed by conflict-safe legacy message migration.
6. Verify legacy tickets, customer ownership, public/private visibility, replies,
   close/reopen behavior, assignments, diagnostics, notification retries, and
   that AI does not create ledger entries.
7. Deploy the application image in place without recreating the PostgreSQL
   volume. Verify `/health`, sign-in, the support workspace, and admin queue.

Do not run `docker compose down -v`. Do not deploy this feature or merge it into
`main` until the test record below is complete and deployment is explicitly
approved.

## Rollback

Roll back the application image/commit first. The old application ignores the
new nullable/defaulted columns and supporting tables and continues using
`control_tickets.note`. Do not drop the new tables during application rollback;
doing so would destroy conversations and notification history. A database
restore is warranted only for verified data corruption and requires explicit
authorization. New public replies are mirrored to the legacy `note` field so a
rolled-back UI retains the latest support response.

## Security findings

- Ticket creation count is serialized by locking the owning user row.
- Customer ticket detail, reply, reopen, linked diagnostics, and notification
  reads are account-scoped.
- Private notes are selected only for administrators.
- Message rendering uses `textContent`; no ticket HTML is interpreted.
- Idempotency tokens prevent duplicate customer messages. Outbox dedupe keys
  prevent duplicate delivery after retries.
- External notification payloads contain ticket metadata, not conversation
  bodies. AI receives public conversation text but no internal notes; obvious
  API-key, password-assignment, and private-key patterns stop AI delivery and
  require human handling.
- Attachments remain intentionally unsupported because private object storage,
  malware scanning, type checks, and authorized retrieval are not available.

## Test record

Executed 2026-12-02 in the isolated feature worktree using Node 22.22.1 and an
ephemeral PostgreSQL 18 container:

- `npm ci`: passed; 50 packages audited, no known vulnerabilities.
- `npm run check`: passed for all JavaScript and MJS files.
- `git diff --check`: passed.
- `npm test`: 25/25 passed. The readiness timeout in two existing child-server
  integration tests was increased from one to three seconds to remove a
  concurrent cold-start race; no production timeout changed.
- `npm run test:postgres`: passed the existing billing/usage/referral/session
  checks and the new support migration, ownership, duplicate-create/reply,
  private-note, routing, outbox, mock-9Router AI isolation, and zero-ledger-charge checks. The test database
  ran in an ephemeral container and was removed afterward.
- `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npm run test:browser`:
  2/2 passed using Chromium 143. Customer support was exercised at 320, 375,
  390, 430, 768, 900, 1024, and 1440 pixels with long content, diagnostics,
  focus/keyboard input, and conversation navigation. The 320-pixel admin queue
  was checked for wrapping, ticket navigation, and reachable private-note
  controls. No horizontal overflow was detected. The host reports Ubuntu 26.04,
  so Playwright's compatible Ubuntu 24.04 browser build was used.
- `npm run deploy:check -- /tmp/karuni-support-preflight.env`: passed with an
  ephemeral non-production validation fixture, which was deleted afterward.
- `docker compose --env-file .env.example -f compose.yaml -f <test override>
  config --quiet`: passed. The override only suppressed the runtime `.env`
  reference for static validation and was deleted afterward.

No production deployment, paid AI request, live email/Telegram delivery, DNS
change, merge, or production database migration was performed. Live delivery
requires real optional credentials and staging verification before approval.
