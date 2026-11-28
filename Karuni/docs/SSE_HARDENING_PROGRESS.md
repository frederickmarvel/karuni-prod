# SSE hardening progress

## 2026-11-28 UTC — audit and implementation

- Baseline: `948b19aecd1371fc150808bc4b366cb25a08e453`, clean worktree.
- Baseline checks: `npm run check` passed; `npm test` passed 9/9; `npm run test:postgres` could not connect to localhost PostgreSQL (`ECONNREFUSED`).
- Added bounded SSE parsing, strict response normalization, genuine upstream streaming, usage-gated completion, cancellation, heartbeat, backpressure, timeout categories, a process-global stream limit, and graceful shutdown.
- Added durable `reserved`, `upstream_active`, `completed`, and `review` lifecycle metadata and lease-aware recovery in SQLite and PostgreSQL.
- Added a repeatable PostgreSQL migration and fresh-schema changes.
- Updated Caddy to flush the chat-completions route without compression and added a 45-second Compose stop grace period.
- Added parser, lifecycle, cancellation, and full endpoint incremental-delivery tests. The final local suite passed 16/16.
- Passed OpenAI Node SDK compatibility, forced-process recovery, deterministic 10/25/50-client load, 50-client fault injection, PostgreSQL 18, and repeatable migration checks.
- Deployed to `karuni.app` after exporting the previous stable image and a validated PostgreSQL backup. No paid upstream request was made.

## Remaining limitations

- Node's built-in `fetch` does not expose an independently verifiable TCP-connect timer; `KARUNI_SSE_HEADERS_TIMEOUT_MS` bounds the full wait for response headers. No variable is presented as a TCP-only timeout.
- Streaming is enabled by explicit request and assumes the selected upstream model supports OpenAI-compatible SSE with usage. Unsupported/malformed streams are not retried and enter review after submission.
- Cross-event exact-secret detection is conservative but immediate delivery inherently limits detection of arbitrary provider-like prose split across events. Upstream metadata is never forwarded; configured secrets are not logged.
- The PostgreSQL financial suite passed against a disposable PostgreSQL 18 container, and the versioned migration applied successfully to a database initialized from the pre-change schema.
- Public HTTPS health, model catalog, authentication error envelope, master-password/TOTP handoff, deployed source checksum, and database lifecycle columns were verified after deployment.

## 2026-11-28 UTC — Cline tool-call compatibility candidate

- Added declared-tool-aware streamed name reconstruction keyed by choice and tool index, stable call-ID validation, parallel-call isolation, bounded arguments, and fail-closed protocol errors.
- Preserved tool definitions, tool choice, parallel-tool settings, prior assistant calls, and tool-result IDs for streaming and non-streaming requests.
- Expanded normalization and secret-guard state to isolate multiple choices.
- Passed the full 25-test local suite and 25 simultaneous integration streams through Cline's current `ai@7.0.136` plus `@ai-sdk/openai-compatible@3.0.67` transport.
- No paid upstream call was made, and this candidate was not deployed. See [`KARUNI-BUG-001-CLINE-TOOL-CALLING.md`](./bugfixes/KARUNI-BUG-001-CLINE-TOOL-CALLING.md).
