# Karuni Classic authentication integration log

## 2026-12-01T03:56:00Z — Repository review

- Ran `git status` before `git fetch origin` as requested.
- Read `AGENTS.md` and `DEPLOYMENT.md` completely.
- Created `integration/karuni-classic-auth` from the current `feature/classic-major-ui` checkout.
- Compared the current checkout with `origin/feature/karuni-classic-auth` at reference commit `6b83a438c7221145e981b0eb6e7dcb0230bf5a7a`.
- Preserved the in-progress Classic homepage, workspace, admin, SSE, billing, QRIS, and backend changes already present in the checkout.

## 2026-12-01T04:00:00Z — Implementation

- Added dedicated Classic `/login` and `/register` pages, shared responsive auth styling, password visibility/confirmation behavior, referral query population, and optional Google Identity Services rendering.
- Added authenticated/unauthenticated redirects, backward-compatible `/google-login` redirects, customer sign-out routing, homepage CTA updates, and `/register` referral-link generation.
- Kept the existing administrator password, passkey, and GOTP/TOTP flow on `/admin/login`.
- Resolved a pre-existing policy inconsistency: Google may now create a customer only from registration intent while email registration is open and the runtime registration switch is enabled. Existing Google-linked customers can still sign in while registration is closed.
- Updated Classic loading-screen cache versions and added the same loader to the customer arcade page.

## 2026-12-01T04:06:52Z — Verification

- `npm ci`: passed; 48 packages audited, 0 vulnerabilities.
- `npm run check`: passed.
- `npm test`: passed; 27 tests, including new auth-route and Google registration-policy coverage.
- `npm run test:postgres`: passed against a disposable PostgreSQL 18 container with an isolated database; the container was removed after the run.
- Browser emulation: passed at 320, 375, 390, 430, 768, 1024, and 1440 CSS pixels for both pages. No horizontal overflow, clipped Google control, sub-44px link/button target, or sub-16px mobile input text was detected.
- Captured and visually reviewed desktop (1440px) and mobile (390px) screenshots for login and registration under `artifacts/auth/`.
- `npm run deploy:check`: passed for the configured `https://karuni.app` target without printing secrets.
- `docker compose config --quiet`: passed.
- `docker compose -f compose.yaml -f compose.prod.yaml config --quiet`: passed.
- Production was not rebuilt, restarted, or deployed.

## Outstanding verification

- A real Google credential exchange was not performed because it requires an authorized Google test account and configured production client ID. The existing nonce, issuer, audience, signature, verified-email, origin, and account-method checks remain in place; the Google control was rendered during browser testing.
- Live administrator MFA was not exercised with production administrator credentials. Automated TOTP and existing server test suites passed, and the admin route implementation was preserved.
- No paid inference request or live QRIS transaction was made. Existing billing, referral, streaming, tool-call, and QRIS idempotency tests passed.
