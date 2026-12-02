# Promotion engine deployment and rollback

Read [the production deployment contract](../DEPLOYMENT.md). Deploy only after approval for the named environment. Preserve the existing environment, credentials, PostgreSQL instance and Docker volumes. The migration is additive and application startup seeds Inflora in Draft once. Activation is a separate administrator action.

## Backup and deploy

From the intended Karuni deployment directory, choose the Compose files the environment already uses. Before building or applying the migration, take a PostgreSQL custom-format dump and verify that PostgreSQL can read its catalog. Place the dump outside the repository. Restrict access and retain it according to the deployment's backup policy.

```bash
umask 077
backup_dir=/path/to/private/karuni-backups
mkdir -p "$backup_dir"
backup_file="$backup_dir/karuni-pre-inflora-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_file"
test -s "$backup_file"
docker compose exec -T postgres pg_restore -l < "$backup_file" > /dev/null
```

After the backup is verified, record the running application image and commit for rollback. Run the existing preflight with the target's configuration before bringing up the application.

```bash
npm ci
npm run check
npm test
npm run deploy:check
docker compose -f compose.yaml -f compose.prod.yaml config --quiet
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
docker compose -f compose.yaml -f compose.prod.yaml ps
```

The application applies `postgres/migrations/20261202_promotions.sql` on startup under a PostgreSQL advisory lock. Check application and database health, HTTPS, `/v1/models`, the public pricing endpoint, administrator sign-in and the Draft campaign. Confirm the draft is absent from the public promotions response. Verify checkout in an authorized test environment before activating in production. Use the Promotions tab with a password and reason to activate or schedule Inflora.

## Rollback

Pause or archive the campaign first to stop new promotional invoices. Existing in-time reservations still settle under their original terms. Prefer deploying a corrective application build that keeps promotion settlement, lots and refund debt behavior. Keep that build running through outstanding invoice windows and preserve all wallet and promotion rows.

An application image that predates this migration cannot honor promotional invoice reservations or reconcile promotional lots and refund debt. Use a pre-promotion image only before promotional balances have been issued and after confirming no outstanding promotional invoices. Leave additive database objects in place. If a full database restore is expressly authorized, stop writes and follow the production restore procedure. Restoring the backup rewinds writes since the snapshot and requires a customer balance and payment reconciliation plan.
