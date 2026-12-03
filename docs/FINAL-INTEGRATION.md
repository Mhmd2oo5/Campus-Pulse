# Student integration and release review — December 4, 2026

## Completed integration

The homepage defaults to `GET /api/resources`, with details from `GET /api/resources/:id`. The new read-only router uses the existing `resourceService` and always passes `includeInactive: false`; inactive/missing details return 404, invalid ids return 400, and responses are not cached. Errors never turn into fabricated resources. The existing explicit sample preview is still labeled and separate from database mode. Admin changes are visible after **Refresh resources** or a page reload.

Cards and the campus map use the existing `/api/status` estimates rather than `resources.current_condition`. The For you section filters active resources by category and preferred building, then uses actual backend category conditions as preferences. Its displayed match score is **70% selected-condition report-weight share + 30% overall favorable score**. This formula is frontend ranking, not a new backend estimator. Known zero scores remain distinct from Unknown; unknown entries have no match score and are placed last. Each result explains its inputs, report count, confidence and latest report age.

Status snapshots refresh every minute, after report/vote data-change events, and when returning to the page. Failure clears estimates to Unknown. Snapshots expire after one minute at most. Since `/api/status` rounds the youngest report's age down to whole minutes, the frontend conservatively stops using estimates in their final minute before 120 minutes; it does not extend an estimate beyond the reporting window. Exact report ages and vote/recency weighting remain controlled by the existing backend status model. Unknown is never styled or ranked as favorable.

The details dialog mounts the existing `mountReportsPanel`, including its estimated status, recent valid reports, submission and confirm/dispute controls. Closing/retrying/switching a resource destroys the panel, aborts its requests, and stops listeners/timers. Late responses cannot repopulate a closed/replaced panel. The standalone `report.html` still uses the same component. A failed report refresh shows an error instead of retaining a stale favorable status. Login/session, admin authorization and write routes, dashboards, votes, and reset logic were preserved.

## Description and seed requirements still need owner action

- `backend/sql/schema.sql` has **no resources.description column**. `resourceService` and the admin write fields also omit it. The frontend now displays a description if supplied by a future compatible row; today it explicitly shows an unprovided-description fallback. Completing the required field needs a reviewed additive migration, backfilled real descriptions, service SELECT/create/update support, and an admin form/API contract. Do not make existing rows invalid by adding NOT NULL before backfilling. No migration or live data change was performed here.
- A 12-resource development seed **exists** in `backend/dev/setup-db.cjs --seed`: three resources per category, only when the table is empty. It uses synthetic Campus locations and fake users; it does not top up a partially populated table and does not supply descriptions. It is not proof that the shared database contains the required 12 real resources. The database owner must verify counts and category coverage read-only, then approve reviewed real seed/backfill data as needed.
- Do **not** run the setup/demo scripts on shared data to finish the demo automatically. `backend/sql/demo_reports.sql` explicitly deletes earlier reports whose comments contain `[demo]`. No setup, seed, delete, migration or database connection was run during this integration.

The database owner can verify coverage without changing records:

```sql
SELECT COUNT(*) AS resource_count FROM resources;
SELECT category, COUNT(*) AS total, SUM(is_active = TRUE) AS active
FROM resources GROUP BY category;
```

## Production deployment blockers — do not treat this build as production-ready

1. **Session secret/cookie:** `backend/server.cjs` still falls back to the public `dev-session-secret` and sets an HttpOnly/SameSite=Lax cookie without `secure: true`. Require strong private secrets at production startup, fail closed on missing secrets, serve HTTPS, configure the trusted reverse proxy correctly, and enable Secure cookies in production. Do not ship template values. No .env contents were read or exposed during review.
2. **Revocation and CSRF:** sessions are seven-day signed uid/expiry cookies, not revocable server-side sessions. Logout clears the browser cookie, but copied cookies remain valid; password reset does not invalidate existing sessions. Agree and implement revocation/session-version handling plus CSRF/origin protection on authenticated writes before public deployment. These existing backend behaviors were reported, not silently changed.
3. **Database TLS:** `backend/config/db.cjs` uses `ssl.rejectUnauthorized: false`. Configure and verify the database provider's CA/certificate rather than deploying with verification disabled. Use a least-privilege production database account; schema setup should be a separate controlled operation.
4. **Secrets/email configuration:** use private production environment variables for DB/SMTP/SESSION_SECRET/VERIFICATION_SECRET. `.env.example` contains placeholders only. Set `NODE_ENV=production` and `RESET_CODE_TO_CONSOLE=false`; verify the sender and delivery in a controlled test. Keep secrets out of Git, logs, screenshots and deploy artifacts.
5. **Rate limits and operations:** verify login/signup and write rate limiting, request-size limits, monitoring, backups and error handling for the actual hosting environment. The reporting duplicate window and reset cooldown do not substitute for general abuse controls. The malformed-cookie parser and deployment error responses also need review under hostile input.
6. **Schema/data acceptance:** complete the description migration/backfill and confirm the required resource/category counts. Confirm `password_reset.sql` is included in the deployed schema/migration plan. Preserve existing accounts and records.

`npm start` now launches the existing `backend/server.cjs`. Use Node 20+ and `npm ci` with the lockfile; supply private environment values, then run the server on the configured port behind HTTPS. `npm run start:frontend` is a static preview only and cannot provide the database APIs. Both server and frontend must use the same origin; no extra API host is guessed.

## Verification and exact release sequence

1. Run `npm run test:frontend` and `node --test backend/tests/statusModel.test.cjs backend/tests/resources.routes.test.cjs`. The new route tests inject a service stub and use an ephemeral loopback server; they never import the real database configuration.
2. Obtain a disposable **isolated test database** and account. Run the reporting/reset integration suites only after checking their database names and credentials. The reporting suite accepts `TEST_DB_NAME` and drops that named database, so never point it at shared/live data. This review intentionally skipped both MySQL suites with `TEST_DB_HOST` unset.
3. In that isolated environment, test real collection/detail records, active filtering, reports/votes/120-minute expiry, admin edits followed by directory refresh, sessions/roles, reset delivery and description backfill. Browser fixture tests validate UI contracts; they do not prove real SQL/email delivery.
4. Have owners resolve the production blockers above and approve any data migration/seed. Confirm backups, HTTPS/cookie attributes, private secrets and verified DB TLS, then deploy `npm start` and smoke-test with approved accounts. Do not announce production readiness until these checks pass.
