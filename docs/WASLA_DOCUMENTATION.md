# WASLA (وصلة) — Technical, Deployment & Operations Documentation

## 1. Architecture Overview
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (Arabic RTL default & English LTR parity, Light/Dark mode).
- **Backend**: Node.js + Express (`server.ts`) hosting versioned REST endpoints (`/api/v1/*`), the high-speed redirect engine (`/r/:code`), and Vite dev/prod static serving.
- **Database**: PostgreSQL (Cloud SQL) via Drizzle ORM (`src/db/schema.ts`), normalized across 30 relational tables.
- **Authentication**: Firebase Authentication (`firebase-admin` token verification) + `scrypt`-hashed email/password credentials + memory-held HMAC session tokens tracked in `sessions`.

## 2. Installation & Local Development
1. Install dependencies: `npm install`
2. Configure environment variables based on `.env.example`.
3. Push schema to PostgreSQL: `npx drizzle-kit push --config=src/db/drizzle.config.ts --force`
4. Run automated tests: `npm test`
5. Run typecheck: `npm run lint`
6. Start server: `npm run dev` (serves on port `3000`).

## 3. Payment Provider Integration (Sudan & Regional)
- `ManualBankTransferAdapter` is active for Bankak / Fawry reference verification via the Super Admin console (`/admin` → Manual Payments).
- `SudanGatewayAdapterPending` implements `PaymentGatewayAdapter` (`src/server/helpers.ts`) and remains disabled until `SUDAN_EPAY_MERCHANT_ID` and `SUDAN_EPAY_API_SECRET` are configured from an approved merchant gateway.

## 4. Backup & Disaster Recovery
- Schedule daily automated `pg_dump` backups encrypted at rest in object storage:
  ```bash
  pg_dump -h "$SQL_HOST" -U "$SQL_ADMIN_USER" -d "$SQL_DB_NAME" -F c -f "wasla_backup_$(date +%F).dump"
  ```
- Restore procedure:
  ```bash
  pg_restore -h "$SQL_HOST" -U "$SQL_ADMIN_USER" -d "$SQL_DB_NAME" --clean --if-exists wasla_backup_YYYY-MM-DD.dump
  ```

## 5. Security Controls Summary
- Destination URLs validated against SSRF (blocks localhost, `127.0.0.1`, RFC1918 private IPs, cloud metadata IPs, `javascript:`, `data:`).
- Blocked domains and abuse reports enforced at link creation and redirect time.
- Workspace-level RBAC (`owner`, `admin`, `editor`, `analyst`, `viewer`) enforced on all backend routes.
- API keys hashed with SHA-256 at rest and shown strictly once upon creation.
- Tamper-evident `audit_logs` record administrative actions and billing approvals.
