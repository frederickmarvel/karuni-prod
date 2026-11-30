# Karuni Classic V3 — UI reference kit

Four page responsive design, original SVG assets, reusable CSS and JavaScript components, read-only live endpoint adapter. Not a deployed application. Start `python3 -m http.server 8765 --bind 127.0.0.1` in this directory and visit http://127.0.0.1:8765/ (HTTP required for JS modules). Use header navigation to preview home, dashboard, admin and arcade. Every demo figure and model price is illustrative. No inference, payment or admin mutation is performed.

## Live mode
Serve on Karuni's same origin with explicit static asset allowlist. Open `/classic-preview?mode=live#home` (or `#dashboard`, `#admin`). This is a read-only reference adapter: GET only, same-origin cookies, 30s refresh while visible, no demo fallback on errors. Existing session authentication required for customer/admin. In production integrate into existing separately protected routes and remove demo navigation/fixtures. Do not weaken CSP. See handoff below.

## Source inspection
Public raw GitHub files inspected 2026-11-30: `Karuni/server.mjs`, `public/index.html`, `public/workspace.js`, `public/admin.html`, `public/admin-ui.js`, `postgres/store.mjs`, `admin.mjs`, `branding.mjs`, `package.json`, `README.md`, `AGENTS.md`, `DEPLOYMENT.md`. Clone and directory listing unavailable; no pinned commit or full-repo test. Cached revisions may differ: verify actual checkout before merging.

| Component | GET endpoint | Fields |
|---|---|---|
| Public model directory | /api/catalog | id, name, family, input, output, maxIn, maxOut |
| Gateway liveness | /health | ok, not uptime or inference health |
| Customer account | /api/account | email, own keys |
| Summary and chart | /api/usage | summary, days, transactions, idrPerCredit |
| Balance | /api/usage/balance | effective, held (pending only), pending |
| Model consumption | /api/usage/tokens | byModel input/output |
| API key consumption | /api/usage/by-key | name, requests, input/output, charge, active |
| Recent requests | /api/usage/requests?page=1 | data, page, has_more |
| Admin overview | /api/admin/overview | summary, users, models, usage (latest 100), audit, currentRole |
| Public aggregate (proposed) | /api/public/stats | requests24h, tokens24h, asOf |

Money stored in millionths of credit: credits=raw/1e6. IDR=raw/1e6 × server idrPerCredit if positive. No UI-side billing. Admin charged means gross settled charge, not profit. Daily requests include all states. Lifetime totals not equivalent to recent samples. Pending holds exclude review holds; expose these separately if available. Success = settled/(settled+rejected). Public aggregate endpoint not currently verified; absent shows unavailable.

## V3 animation and arcade
- `retro3d.mjs`: Canvas 2D renderer using 3D coordinates, perspective projection, depth-sorted cube faces and moving packet indicators. No WebGL or third-party assets. Pauses offscreen, in hidden tabs and by user preference. Illustrative topology, not live telemetry.
- `arcade.mjs`: Token Runner, optional free-play page `#arcade`. Keyboard arrows/A/D, touch hold buttons, 3 lives, +10 points per token, rising difficulty, pause/restart, local browser best score only. No network requests or real credits.
- In production, use the public homepage and arcade components independently from the separately protected customer/admin routes. Add the two module files to the existing static asset allowlist; preserve CSP and authorization. Do not ship demo data as production.
- `python test-preview.py` runs Chromium smoke tests using inline source, a mocked localStorage and mocked live fetch. Real deployment and browser storage across sessions are not verified.

## V4 — Model resource intelligence

Customer Overview and Statistics now show a colour-coded donut, ranked model bars, distinct solid input and striped output tokens, metric selector (total/input/output tokens, requests, settled spend), an exact-count ledger and expandable averages/success counts. Model colours are deterministic by public model ID (similar colours may occur in very large inventories); text labels remain visible. Admin customer inspection uses the same component with the explicitly labelled recent request sample. API-key attribution now separates input and output tokens. The previous 3D animation (without the stationary K) and arcade are unchanged.

Live mode uses `GET /api/usage/tokens` → `byModel`. Existing `model`, `input`, `output` fields remain the baseline. Optional `requests`, `charge`, `finished`, `successes` fields must come from a server-side lifetime aggregation scoped to the authenticated user; missing fields are displayed as em dashes, never estimated or filled from demo data. `charge` must use the existing integer micro-credit accounting convention and represent settled usage charges only. Ratios use the returned model population; partial metrics are labelled known-only. Admin sample statistics are not lifetime totals. The demo rows reconcile with the displayed lifetime totals.
