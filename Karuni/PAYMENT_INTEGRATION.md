# Karuni payment integration

Karuni keeps one IDR-denominated wallet. QRIS remains the default provider and retains the existing `POST /api/checkout` contract. NOWPayments is additive and is disabled unless the feature flag, merchant-eligibility gate, API key, IPN secret, supported network, provider availability, and FX validation all pass.

## Customer API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/checkout` | Unified account-scoped order history and legacy QRIS capability. |
| `POST /api/checkout` | Existing QRIS creation `{amount}`; response contract is unchanged. |
| `GET /api/checkout/crypto/capabilities` | Server-derived feature state, networks, limits, buffer, and reference rate. |
| `POST /api/checkout/crypto/quote` | Revalidated quote for `{amount,payCurrency}`. |
| `POST /api/checkout/crypto` | Creates an invoice; requires a 16–96 character `Idempotency-Key`. |
| `GET /api/checkout/crypto/:reference` | Account-scoped authoritative status. |
| `POST /api/payments/nowpayments/webhook` | Public signed IPN receiver. |

The provider request uses `price_currency=idr`, a server-calculated integer `price_amount`, fixed-rate mode, and customer-paid fees when configured. Runtime response validation rejects a provider that does not echo native IDR. There is intentionally no silent USD fallback.

## Database

Migration `postgres/migrations/20261201_nowpayments.sql` adds nullable fields to `payment_orders`, preserving all QRIS rows, and creates `payment_events`. It stores the provider/order IDs, immutable credit and invoice amounts, FX snapshot, expected/actual payment, settlement outcome, expiry, review reason, and credit timestamp. Unique indexes protect provider IDs, customer idempotency keys, deposit references, and ledger entries.

All successful gateways call the existing deposit function. That function credits micro-credits, writes one ledger row, and applies the existing referral rules in the same database transaction.

## Configuration

See `.env.example`. Keep `NOWPAYMENTS_ENABLED=false` and `NOWPAYMENTS_MERCHANT_ELIGIBLE=false` until compliance and provider eligibility are approved. The API key and IPN secret belong only in the untracked `.env` or an approved secret manager.

The published NOWPayments reference does not guarantee IDR for every merchant/API configuration. Enablement therefore requires a sandbox/live capability test with the merchant account. Allowed currency identifiers are also intersected with the provider's current currency response.

## Rollout and rollback

1. Back up PostgreSQL and apply the additive migration.
2. Deploy with crypto disabled; verify QRIS, wallet, referral, API billing, and admin flows.
3. Configure sandbox credentials and eligibility, then validate native IDR, fixed-rate, fee-payer, outcome-wallet, minimum, and IPN behavior.
4. Enable for approved traffic only after legal sign-off.

Rollback starts by setting `NOWPAYMENTS_ENABLED=false` and restarting the app. Keep the API key and IPN secret configured so outstanding invoices continue reconciling. Do not drop the new columns/tables and do not remove Docker volumes. Roll the application image back only after all outstanding invoices are terminal or reviewed.
