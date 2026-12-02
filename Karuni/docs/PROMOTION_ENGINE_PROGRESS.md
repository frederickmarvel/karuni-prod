# Promotion engine progress

## 2026-12-02 UTC

- Fetched `origin/feature/inflora-promotion-ui`, reviewed the frontend reference and cherry-picked `6e8bf5d4fd68d6abec65e9ed453c1f0eb7ca0138` onto `feature/inflora-promotion-engine`.
- Adapted its campaign ticket, package and model cards, editor, simulator and deposit summary to the existing public page, admin panel and workspace.
- Added an additive PostgreSQL migration, revision-backed quotes and redemptions, promotional lot attribution, and QRIS/NOWPayments settlement and refund integration.
- Ran verification with a disposable PostgreSQL container, localhost app, synthetic users and no merchant or inference credentials. See [test report](PROMOTION_ENGINE_TESTS.md) and [deployment and rollback instructions](PROMOTION_ENGINE_DEPLOYMENT.md).

## Implementation paths

| Area | Files |
| --- | --- |
| Validation, award arithmetic and simulator | `lib/promotions.mjs` |
| PostgreSQL schema, promotion store, wallet and payment integration | `postgres/migrations/20261202_promotions.sql`, `postgres/promotions.mjs`, `postgres/promotion-wallet.mjs`, `postgres/store.mjs` |
| Routes, public errors and authoritative crypto refund classification | `server.mjs`, `branding.mjs`, `lib/payments/nowpayments.mjs` |
| Landing, pricing and auth return | `public/index.html`, `public/inflora.mjs`, `public/inflora.css`, `public/app.js`, `public/login.html`, `public/register.html`, `public/google-client.js` |
| Admin and workspace | `public/admin.html`, `public/inflora-admin.mjs`, `public/control-ui.js`, `public/workspace.js`, `public/payments.mjs`, `public/topup.css` |

## API

- Public GET `/api/public/promotions` and `/api/public/pricing`.
- Customer GET `/api/promotions/packages` and POST `/api/promotions/quote`. A checkout may pass the server quote ID as `promotionQuoteId`.
- Admin GET and POST `/api/admin/promotions`, PATCH `/api/admin/promotions/:id`, POST `/api/admin/promotions/:id/{schedule,activate,pause,archive,duplicate}`, GET `/api/admin/promotions/:id/{analytics,history}`, POST `/api/admin/promotions/simulate`, and POST `/api/admin/promotions/refund`.
- Analytics accepts Jakarta date filters `from` and exclusive `to`. Use `format=csv` to export redemptions. The private admin script also requires an administrator session. Same-origin checks apply to POST and PATCH. Campaign states, budgets, simulator data, eligibility identity lists and audit history stay out of public responses.

## Operational limits

- SQLite development mode continues to provide legacy billing and checkout. Promotions require PostgreSQL.
- The published catalog currently exposes text token prices. It lacks authoritative cached-input rates, non-text billing units and attributable model procurement costs. Financial analytics therefore presents estimates and wallet usage attributed to the promotional lots.
- QRIS refunds are recorded after an administrator verifies a full provider refund externally. NOWPayments can reverse a full refund from an authoritative status. Partial provider refunds require manual reconciliation.
- Crypto that arrives after expiry or fails gateway verification remains in the existing review flow. Shortfalls after a full refund are collected from future positive wallet entries.
