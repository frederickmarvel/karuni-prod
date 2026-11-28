# SSE billing and recovery policy

Karuni continues to reserve the conservative maximum charge before inference and uses the stored integer pricing snapshot for settlement.

- Before submission: a definitive local failure rejects the request and releases the hold.
- Definitive upstream 4xx rejection: reject and release. Karuni never retries a paid request automatically.
- Submitted with authoritative usage: settle confirmed prompt and completion tokens once, release the unused hold, then send `[DONE]`.
- Interrupted with authoritative usage: settle only that usage. The downstream connection closes without `[DONE]`.
- Submitted with unknown usage: move the reservation to `review`; neither charge nor refund is guessed.
- Settlement failure: retain evidence and move to review. Never rerun inference to repair billing.
- Recovery: an expired `reserved` lease can be released; an expired `upstream_active` lease moves to review. Operations are state-guarded and idempotent.

Administrators should identify review rows with:

```sql
SELECT uid,id,model,held,phase,termination_reason,usage_source,usage_metadata,upstream_started_at
FROM requests WHERE state='review' ORDER BY at;
```

After reconciliation, an authenticated administrator can call `POST /api/admin/review-resolve` with password reauthentication, an audit reason, `uid`, request `id`, and either `action: "release"` or `action: "settle"` plus authoritative `input` and `output` counts. The operation is state-guarded and idempotent. Do not edit balances or ledger rows independently.
