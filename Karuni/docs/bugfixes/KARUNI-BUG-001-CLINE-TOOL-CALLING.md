# KARUNI-BUG-001: Cline tool-calling compatibility

Date: 2026-11-28 UTC  
Status: implemented and locally verified; not deployed

## Incident

Cline could receive `Invalid request` or fail to recognize a model tool call when a streamed function name arrived in fragments. The reported example was `run_command` followed by `s`, which must represent one declared `run_commands` call when both fragments belong to the same choice and tool-call index.

The separate Cline `reasoning_effort` request-validation defect was fixed earlier in commit `572503e`. This document covers streamed tool calls.

## Confirmed cause and evidence

Karuni previously normalized each SSE event independently. It forwarded tool-call name fragments without retaining declared-tool state and rejected all choices except index 0. Its secret guard also keyed tool fields only by tool index, allowing state from different choices to collide.

The deployed 9Router 0.5.123 source tracks Responses API calls by `item_id` and assigns a tool index before emitting OpenAI-compatible chunks. No raw event capture exists for the original incident, so it is not possible to prove whether the real fragments used one index or multiple indexes. The repair therefore follows the protocol rather than assuming an upstream alias:

- same choice and tool index: fragments may be accumulated;
- different choices or tool indexes: fragments are never concatenated;
- the accumulated name must exactly equal a tool declared by the client;
- an unrelated or incomplete name fails closed as `tool_call_protocol_error`;
- tool names are never renamed or guessed.

## Before and after

Before, these two upstream deltas were forwarded independently and could be rejected by Cline:

```json
{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"run_command","arguments":"{\"command\":\""}}]}}
{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"s","arguments":"pwd\"}"}}]}}
```

After, Karuni buffers the undeclared prefix and emits one declared call with the original stable ID and complete argument stream:

```json
{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"run_commands","arguments":"{\"command\":\"pwd\"}"}}]}}
```

If `run_command` and `s` arrive on different indexes, the stream is rejected; they are not joined.

## Implementation

- `lib/sse/tool-calls.mjs`: declared-tool validation and per-request state keyed by choice plus tool index; stable IDs; bounded arguments; finish validation.
- `lib/sse/normalize.mjs`: preserves up to four distinct choice indexes and validates tool fragments.
- `lib/sse/session.mjs`: applies tool-call reconstruction before downstream redaction and records only non-sensitive tool counts, finish reasons, and timing.
- `lib/sse/redact.mjs`: isolates held secret-detection state by choice and tool index.
- `server.mjs`: validates tool definitions, tool choice, parallel-tool flag, prior assistant calls, tool results, and non-streaming returned calls while preserving OpenAI-compatible fields.
- `test/tool-calls.test.mjs` and `test/server-sse.test.mjs`: regression and endpoint coverage.

Each request owns its own reconstruction state. No mutable tool-call state is shared between requests.

## Verification

The following passed locally:

- JavaScript syntax checks and the full Node test suite: 25/25.
- Exact same-index `run_command` + `s` reconstruction.
- Different-index rejection, parallel calls, interleaved text, fragmented JSON arguments, multiple choices, CRLF, arbitrary transport chunking, UTF-8, usage, exactly one `[DONE]`, and one billing settlement.
- Stable ID and duplicate-ID checks, malformed/truncated streams, disconnect/cancellation, and multi-turn tool results.
- Tool names arriving before their stable ID/type metadata.
- Non-streaming tool-call preservation and billing.
- Cline's current transport dependencies, `ai@7.0.136` and `@ai-sdk/openai-compatible@3.0.67`: one parsed `run_commands` call with ID `call_cline_sdk` and input `{"command":"pwd"}`.
- Twenty-five simultaneous Cline-parser tool streams using separate disposable accounts; all 25 produced the same isolated, valid call.

The Cline transport check used a local mock upstream and disposable SQLite database. It did not spend model credits.

## Limitations

- The original failing raw SSE events were not retained, so the exact upstream fragmentation pattern remains unproven.
- No live Cline extension session or paid `gpt-6.2-sol` call was made. A controlled post-deploy smoke test is still required.
- Ambiguous protocols cannot safely combine fragments across indexes. Such a stream is deliberately rejected.
- This fix does not change the upstream 9Router container.

## Production deployment procedure

Run from the production repository only after reviewing the candidate. These commands preserve the currently running application image and database before rebuilding:

```bash
set -euo pipefail
release_stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup_dir="/root/karuni-backups/${release_stamp}-before-cline-tool-fix"
mkdir -p "$backup_dir"
live_image=$(docker inspect karuni-app-1 --format '{{.Image}}')
docker image tag "$live_image" "karuni-app:pre-cline-tool-fix-${release_stamp}"
docker image save "karuni-app:pre-cline-tool-fix-${release_stamp}" | gzip -1 > "$backup_dir/stable-image.tar.gz"
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$backup_dir/database.dump"
sha256sum "$backup_dir/stable-image.tar.gz" "$backup_dir/database.dump" > "$backup_dir/SHA256SUMS"
sha256sum -c "$backup_dir/SHA256SUMS"

npm ci
npm run check
npm test
npm run deploy:check
docker compose -f compose.yaml -f compose.prod.yaml config --quiet
docker compose -f compose.yaml -f compose.prod.yaml up -d --build app
docker compose -f compose.yaml -f compose.prod.yaml ps
curl -fsS https://karuni.app/health
```

This bug fix has no database migration.

## Post-deploy checks

Use a low-cost enabled model and a disposable customer idempotency key. Confirm that the stream contains exactly one `run_commands` call, retains one stable call ID, ends once, and settles one billing row:

```bash
curl -N https://karuni.app/v1/chat/completions \
  -H "Authorization: Bearer $KARUNI_CUSTOMER_KEY" \
  -H 'Content-Type: application/json' \
  -H "Idempotency-Key: cline-tool-smoke-$(date -u +%s)" \
  -d '{
    "model":"kg/YOUR_TOOL_CAPABLE_MODEL",
    "messages":[{"role":"user","content":"Use run_commands to execute pwd."}],
    "tools":[{"type":"function","function":{"name":"run_commands","description":"Run a command","parameters":{"type":"object","properties":{"command":{"type":"string"}},"required":["command"]}}}],
    "tool_choice":{"type":"function","function":{"name":"run_commands"}},
    "stream":true,
    "stream_options":{"include_usage":true},
    "max_tokens":64
  }'

docker compose logs --since=10m app | grep -E 'stream_(complete|terminated)|tool_call_protocol_error'
```

Then run one Cline task through the Karuni endpoint and confirm Cline displays and executes the single requested tool call. Do not log API keys, prompts, or tool arguments.

## Rollback

The preferred rollback is the image captured immediately before deployment. It does not restore the database because this release has no schema change:

```bash
docker image load < /root/karuni-backups/RELEASE-before-cline-tool-fix/stable-image.tar.gz
docker image tag karuni-app:pre-cline-tool-fix-RELEASE karuni-app:latest
docker compose -f compose.yaml -f compose.prod.yaml up -d --no-build --force-recreate app
docker compose -f compose.yaml -f compose.prod.yaml ps
curl -fsS https://karuni.app/health
```

If only upstream streaming must be disabled temporarily, set `KARUNI_SSE_MODE=buffered` in the protected `.env` and recreate only `app`. Do not use `docker compose down -v`. Restore the database dump only for independently confirmed database corruption, not for this application rollback.
