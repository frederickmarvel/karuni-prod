# SSE deployment guide

## Backup and migrate

```bash
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > karuni-before-sse-$(date +%F).dump
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < postgres/migrations/20261128_sse_lifecycle.sql
```

Set the SSE variables from `.env.example`, then validate and deploy:

```bash
npm ci
npm run check
npm test
npm run deploy:check
docker compose -f compose.yaml -f compose.prod.yaml config --quiet
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
docker compose ps
curl -fsS https://YOUR_HOST/health
```

The PostgreSQL 18 parent volume remains `/var/lib/postgresql`. Do not remount or recreate an existing volume.

## Streaming smoke tests

```bash
curl -N https://YOUR_HOST/v1/chat/completions \
  -H "Authorization: Bearer $KARUNI_CUSTOMER_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"kg/YOUR_MODEL","messages":[{"role":"user","content":"Say hello"}],"stream":true,"stream_options":{"include_usage":true}}'
```

```python
from openai import OpenAI
client = OpenAI(base_url="https://YOUR_HOST/v1", api_key="kr_live_...")
for event in client.chat.completions.create(
    model="kg/YOUR_MODEL",
    messages=[{"role": "user", "content": "Say hello"}],
    stream=True,
    stream_options={"include_usage": True},
):
    print(event.choices[0].delta.content if event.choices else "", end="", flush=True)
```

Verify that content arrives incrementally, the final event includes usage when requested, `[DONE]` occurs once, the request is settled once, and no `pending` row remains.

## Rollback

Set `KARUNI_SSE_MODE=buffered` and rebuild only the app. This returns streaming callers to the legacy buffered SSE-compatible path without changing billing or deleting lifecycle evidence:

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d --build app
```

Keep the added columns and migration. If an application-image rollback is necessary, restore the prior image while retaining the database backup and review rows. Never use `docker compose down -v`.
