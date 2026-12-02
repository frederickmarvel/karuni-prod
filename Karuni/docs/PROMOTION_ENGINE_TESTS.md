# Promotion engine tests

## Commands

Run from `Karuni`. Point the PostgreSQL checks at a disposable database initialized from `postgres/init.sql`. The promotion integration test expects a freshly seeded Draft campaign. The browser test expects a separate fresh disposable database and an isolated local server configured with an administrator fixture, open registration and `KARUNI_IDR_PER_CREDIT=2.5`. Keep merchant and inference credentials out of the test environment.

```bash
npm ci
npm run check
npm test
npm run test:postgres
node postgres/promotion-test.mjs
node --test test/promotion-qris-http.mjs
npm run test:browser
node --test test/browser-promotions.mjs
```

Use a fresh disposable database for the signed QRIS HTTP test as well. The browser test reads `KARUNI_POSTGRES_URL`, `KARUNI_PROMOTION_TEST_ORIGIN`, `KARUNI_PROMOTION_TEST_ADMIN` and `KARUNI_PROMOTION_TEST_PASSWORD`. PostgreSQL store tests read `KARUNI_POSTGRES_URL`.

## 2026-12-02 UTC

`npm ci` and `npm run check` passed. `npm test` passed 43 tests. The existing Chromium suite passed four tests. Both existing PostgreSQL suites, the promotion PostgreSQL suite, the signed QRIS HTTP test, and the promotion Chromium test passed.

- The signed QRIS HTTP test uses a local provider fixture. It verifies that checkout charges Rp250,000, a forged bonus amount has no effect, invalid signatures and mismatched payment amounts or currencies fail, and two concurrent verified callbacks after a pause credit Rp280,000 in wallet value exactly once.

- Unit coverage checks the seven Inflora awards and simulator examples, exact and threshold matching, fixed awards, caps, conversion and rounding, invalid and duplicate tiers, time transitions and public field allowlisting.
- Isolated PostgreSQL coverage checks migration startup, draft visibility, tampered and cross-account quote rejection, concurrent budget reservations, concurrent idempotent QRIS settlement, edit and pause after reservation, first-deposit eligibility, cancellation and late settlement, referral interactions, partial crypto payments, crypto identity binding and duplicate invoice requests, verified refund debt, lot expiry, and usage holds and attribution.
- Chromium coverage exercises the admin editor and simulator, customer and anonymous access boundaries, public pricing and effective cost, navigation through registration, and deposit quotes. Landing, admin and top-up are checked for horizontal overflow at 320, 375, 390, 768, 1024 and 1440 pixels.
- Provider classification and signatures use existing automated fixtures. Test runs do not reach live merchant or paid inference services.
