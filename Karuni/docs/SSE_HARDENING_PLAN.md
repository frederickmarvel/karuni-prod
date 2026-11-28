# SSE hardening plan

Baseline: commit `948b19aecd1371fc150808bc4b366cb25a08e453`, branch `main`, clean worktree.

## Verified weaknesses

- Streaming was simulated after a complete `stream:false` response.
- The upstream helper had a single fixed timeout and no caller cancellation signal.
- Startup `reapPending(0)` could refund a request without knowing whether upstream execution had started.
- There was no bounded SSE parser, downstream backpressure control, heartbeat, global stream limit, or graceful stream shutdown.
- Caddy compression applied to the inference route.

## Phases and invariants

1. Add durable request phases and leases to both stores. Existing reservation, integer charging, pricing snapshots, account locks, request fingerprints, and ledger references remain authoritative.
2. Add bounded incremental parsing and allowlist-based chunk normalization.
3. Stream with cancellation, first-token/idle/duration/backpressure deadlines, heartbeats, and one finalization path.
4. Test transport fragmentation, incremental delivery, billing idempotency, and recovery.
5. Apply the PostgreSQL migration, deploy with a database backup, smoke-test, and monitor review reservations.

Acceptance requires a token to reach the client before mock generation completes, exactly one `[DONE]` after durable settlement, and review—not refund—when a submitted request has unknown usage.

## Migration and rollback

Apply `postgres/migrations/20261128_sse_lifecycle.sql` to existing PostgreSQL databases. It preserves financial history and moves legacy ambiguous pending rows to review. Rollback uses `KARUNI_SSE_MODE=buffered`; lifecycle columns may remain because dropping evidence columns is not a safe financial rollback.
