# SSE test report

Date: 2026-11-28 UTC

| Check | Result |
| --- | --- |
| Baseline syntax | Passed |
| Baseline SQLite tests | 9/9 passed |
| Hardened SQLite, endpoint, and SSE tests | 16/16 passed |
| Split UTF-8/JSON, multiline, CRLF, comments, multiple events | Passed |
| Missing/duplicate terminal data, oversized events, invalid UTF-8, premature EOF | Passed |
| First token received before mock upstream completion | Passed |
| Full `/v1/chat/completions` mock-upstream integration | Passed; upstream received the exact source ID, `stream:true`, and `include_usage:true` |
| Exactly one successful `[DONE]` and one settlement | Passed |
| PostgreSQL 18 financial suite | Passed in a disposable isolated container |
| Migration from pre-change schema | Passed in a disposable isolated database; all nine lifecycle columns verified |
| OpenAI Node SDK streaming smoke test | Passed; incremental text and final usage parsed correctly |
| Cancellation transport-reset regression | Passed; cleanup is bounded even when upstream `cancel()` never settles |
| Forced-process recovery | Passed; expired upstream-active request moved to review with its hold preserved |
| 10/25/50-client baseline load | Passed 10/10, 25/25, and 50/50; p95 completion below 375 ms against the local mock |
| 50-client fault injection | Passed; 29 settled, 21 reviewed, and zero requests remained pending |
| Production deployment | Deployed to `karuni.app`; app/PostgreSQL healthy, HTTPS and model catalog verified |
| Paid upstream / production | Not run by design |

Production release gates passed without issuing a paid upstream request. The pre-release database dump and stable application image are retained under `/root/karuni-backups/20261128T134858Z-before-sse`.
