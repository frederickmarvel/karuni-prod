# Karuni Classic Support — implementation handoff
Base: 6f4a45d8c4e2084e4c5c8c1464f700a4856bcb59. Feature branch only; no production deployment.

## Implemented in this design branch
- Existing /dashboard#support now mounts one native workspace module; removed automatic append behavior.
- Customer list, status filter, creation form, ticket details, existing customer-visible note, announcements, navigation to request logs/transactions/docs.
- Existing control_tickets and /api/business/public, /api/business/ticket are retained; account-scoped public response adds original body.
- Existing Business center Support tickets section receives Classic scoped queue, search, filter, original request and note editor; existing password/reason confirmation and ticket-update API remain.
- No new framework, database, or financial mutation.
- CSS scoped to support, desktop and mobile layout rules.

## Not yet implemented
Current backend has one note per ticket, statuses open/investigating/resolved/closed, at most 100 returned tickets, maximum 10 non-closed tickets per user. No threaded replies, categories, priority, assignees, unread counts, attachments, AI, or notifications. UI deliberately does not simulate them. Existing creation count check is not atomic; address in next phase.

## Codex execution
1. Inspect active checkout, server asset registration, control.mjs schema initialization and admin security. Confirm production deployment uses these files.
2. Extend control_tickets with additive migrations for category, priority, assignee, related transaction/request IDs, first human response, resolved/closed times, SLA and unread tracking. Preserve legacy IDs/status/note semantics. Add normalized messages with public/private visibility and audit events. Migrate existing notes only according to verified visibility; preserve historical content.
3. Implement authenticated account-scoped list/detail/reply/reopen endpoints and authorized admin assignment/reply/internal note/status endpoints. Keep legacy API backward compatible. Transactionally enforce state changes, limits and idempotency; validate CSRF/origin, resource ownership and rate limits. Never expose internal notes.
4. Extend the existing Classic support component and admin panel to display real conversations, categories, priority, assignment and pagination. Add accessible attachment UI only after private storage, type/size checks and authorized retrieval are implemented.
5. Read-only payment/usage diagnostics; reuse ledger and request records, verify ownership, redact secrets. Financial changes only through existing authorized idempotent reconciliation.
6. Add durable notification outbox with retries/deduplication, in-app/email and optional minimal Telegram notifications. Persist ticket before delivery.
7. Optional AI support using existing gateway/9Router with separate operational cost tracking, zero customer deductions, bounded tools, budgets and human escalation. Never grant unrestricted data or financial access. Keep ticketing available without AI.
8. Optional FAQ and real health status; no fictional uptime.
9. Run npm run check, npm test, npm run test:postgres (isolated test DB), npm run deploy:check as appropriate. Add ownership, XSS, duplicate, lifecycle, admin authorization, private notes, notification and billing regression tests. Browser-test 320/375/390/430/768/900/1024/1440px, iOS keyboard, focus, long text, navigation and legacy admin dark/light behavior.
10. Document test outcomes, backup/migration/rollback and known blockers. Do not deploy or merge without approval.

## Visual requirements
Reuse workspace.css tokens: desk #b6b5cd, surface #e5e4df, paper #f6f5ef, ink #171b29, blue #17366f, deep #101f42, line #858697, muted #555d70, green #d8e6a8. Georgia headings, Arial body, monospace metadata, beveled borders and small hard shadows. Keep existing workspace shell and admin authorization. Do not restyle unrelated admin sections. No mock operational data.

## Validation status
Implementation completed on the feature branch on 2026-12-02. The legacy schema
is preserved and migrated additively; threaded customer/admin replies, private
notes, priority/category/assignment, diagnostics, durable notifications, and
optional zero-customer-charge AI support are implemented. Core, isolated
PostgreSQL, deployment-preflight, Compose-config, and Chromium responsive tests
pass. See `DEPLOYMENT_AND_TESTING.md` for exact results, security findings,
migration/rollback procedure, and optional integration configuration. No
production changes are authorized or performed.
