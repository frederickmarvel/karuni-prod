# Payment implementation progress

- Inspected QRIS, wallet micro-credit accounting, referrals, authentication, PostgreSQL, Docker, workspace polling, admin, API billing, and 9Router paths.
- Ported the Karuni Classic checkout design without demo fixtures or simulated states.
- Added NOWPayments adapter, feature/legal gates, network allowlist, minimum/estimate/create/status calls, IPN verification, idempotent creation, and reconciliation.
- Added exact FX buffer arithmetic, independent reference cache, stale/deviation/depeg checks, and immutable snapshots.
- Added backward-compatible SQLite/PostgreSQL schema support and a standalone migration.
- Unified customer history and added admin payment health, volumes, pending/exception counts, FX charges, reference rate, and recent orders.
- Added security/accounting/provider tests and documentation.
- Production deployment and live/sandbox provider transactions were not performed.
