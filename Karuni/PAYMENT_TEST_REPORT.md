# Payment test report

Date: 2026-12-01 UTC

## Automated results

| Check | Result |
| --- | --- |
| `npm ci` | Passed; 77 packages audited, 0 vulnerabilities. |
| `npm run check` | Passed for all JavaScript and MJS files. |
| `npm test` | Passed: 39/39 tests. |
| `npm run test:postgres` | Passed against an isolated PostgreSQL 18 container initialized from `postgres/init.sql` and the NOWPayments migration. |
| `npm run deploy:check` | Passed; no secret values printed. |
| `docker compose config --quiet` | Passed. |

Payment tests cover exact Rp100,000 → Rp103,093 rounding, fixed decimal conversion, valid/invalid nested IPN signatures, disabled/legal gates, dynamic provider minimums, stale FX data, source deviation, USDT depeg, unsupported/wrong networks, waiting versus finished, partial payment, overpayment, late payment, authoritative conflicts, account-scoped store access, duplicate settlement, wallet credit, and referral credit. The existing QRIS, authentication, API billing, SSE, wallet, and referral regression tests also pass.

Automated payment tests mock the provider. A read-only live account probe additionally confirmed that the current object-shaped currency response exposes `usdtbsc` and `usdttrc20`, and that native-IDR quotes for both networks pass the independent FX checks. No invoice was created and no cryptocurrency was transferred. The PostgreSQL test used an ephemeral container and did not touch the configured application database.

## UI verification

The checkout CSS has explicit breakpoints below 800 px and 480 px, safe address wrapping, 44 px controls, a one-column mobile layout, and two-column history at phone widths. The polling path updates only terminal/history nodes, leaving method, amount, focus, quote, idempotency key, and active invoice state intact.

Automated browser screenshots at 320, 390, 768, and 1440 px were not produced: the available Playwright build does not support the Ubuntu 26.04 x64 execution image and no system browser is installed. This remains a pre-release manual/browser-CI check. CSP compatibility is preserved by serving the QR as a local `data:` image, already allowed by the application policy; all dynamic text is assigned with `textContent`.

## Live enablement checks still required

- Confirm merchant and jurisdiction eligibility.
- Confirm native IDR is enabled for the merchant account; the public provider reference does not guarantee it universally.
- Confirm fixed-rate, customer-paid fee, outcome wallet, minimum amount, expiration, and IPN behavior in sandbox.
- Exercise webhook delivery through the final public HTTPS origin.
