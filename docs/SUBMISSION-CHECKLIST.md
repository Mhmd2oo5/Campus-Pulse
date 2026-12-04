# CMPS278 final submission checklist — 4 December 2026

This is a submission preparation checklist, not deployment approval. Do not deploy yet. The frontend integration is complete. The outstanding schema, data, security and integration requirements below still need owner action.

## Submission package

- [ ] Team reviews the clean source ZIP and its SHA-256/file manifest. The ZIP must contain source, lockfile, README, schema and existing seed helpers, but no node_modules, private .env files, real credentials, logs, temporary files, database dumps or Git internals.
- [ ] Team completes the three-member Excel contribution template. Confirm full names, student IDs, Git aliases, individual contributions, any pair/off-Git work, hours and percentages if required. Git authorship and commit counts are evidence, not an effort allocation. Do not infer unreported figures.
- [ ] Supply the GitHub repository link and the final reviewed source revision. Keep generated ZIP/XLSX files outside the application repository.
- [ ] Provide the required 15–20-minute recording with all three members, or its accessible link. Demonstrate real-data reads, role enforcement, reports/votes, expiry/Unknown, recommendations, admin moderation and the map. Clearly identify any isolated fixtures.
- [ ] Confirm with the instructor how to submit the required online URL while deployment is intentionally deferred. No public hosting has been prepared or approved by this checklist.
- [ ] Confirm submission-specific requirements and any additional instructor instructions against CMPS278_Project.pdf. Source, SQL/seed, README, contribution Excel, recording and online URL are separate deliverables.

## Resource descriptions — open

- [ ] Database owner reviews an additive resources.description migration. Do not enforce a required value before a real-description backfill is complete.
- [ ] Add reviewed descriptions to existing resources without deleting or replacing records.
- [ ] Extend existing resource read/create/update contracts and the admin form to preserve descriptions. Verify directory/details rendering and validation with the agreed field contract.
- [ ] Test migration/backfill on an isolated database first, with a backup and rollback plan before any approved shared-data migration.

Evidence: schema.sql/resource service/admin fields currently omit description. The preceding 4 December QA SELECT audit found no description column in the connected database. Submission preparation does not rerun a migration or alter shared data.

## At least 12 seeded resources across four categories — open

- [ ] Owner verifies at least 12 appropriate resources and all four exact categories: Study area, Computer lab, Printer, Cafeteria.
- [ ] Approve the two or more additional real resources needed if the preceding count remains unchanged. Include descriptions and other required fields.
- [ ] Supply a reviewed reproducible seed/backfill deliverable with safe target-database instructions. Check it in a disposable database before any shared-data use.
- [ ] Preserve existing resource IDs, accounts, reports and votes. Do not run destructive/demo SQL to satisfy counts.

Last real read-only audit on 4 December: 10 total/10 active — Study area 3, Computer lab 2, Printer 2, Cafeteria 3. This is prior QA evidence, not a new database query during packaging. The existing setup-db.cjs --seed helper creates 12 synthetic resources only if the table is empty; it does not top up existing data or provide descriptions. demo_reports.sql includes a DELETE and must not be run on shared data without approval.

## Production security — all remain deployment blockers

- [ ] **Server-side sessions and revocation:** implement reviewed revocable server-side sessions as required by the project. Logout and password reset must invalidate the appropriate server sessions. Retest copied-cookie replay, expiry, changed roles, removed/unverified accounts and session persistence.
- [ ] **Secrets:** require strong private production secrets at startup and fail closed when missing. Remove reliance on public development fallback values for a public release. Never put private DB/SMTP/session values, passwords or reset codes in Git, ZIPs, screenshots or logs.
- [ ] **CSRF:** add reviewed CSRF-token and/or suitable Origin validation for authenticated mutations. Verify rejection of forged cross-origin requests alongside valid same-origin writes. SameSite alone is not the complete acceptance check.
- [ ] **HTTPS cookies:** deploy only behind correctly configured HTTPS and trusted proxy settings. Confirm Secure, HttpOnly and intended SameSite attributes in actual responses. Test login/logout/reset over HTTPS, not just localhost HTTP.
- [ ] **MySQL TLS:** enable certificate and hostname verification with the provider's trusted CA. The current rejectUnauthorized:false configuration is a blocker. Use a least-privilege application account and separate controlled migration access.
- [ ] **Abuse/error handling:** review general login/signup/write rate limits, request-size limits, safe logs, malformed-cookie handling, backups and monitoring. Reporting duplicate windows and reset resend cooldowns do not cover all abuse scenarios.
- [ ] **Stale statistics:** explicitly test dashboard refresh failure past report expiry. The dashboard can retain its last response on an error; verify stale values are identified/aged appropriately before release.

Observed current behavior: the app signs a seven-day uid/expiry cookie and clears the browser cookie on logout, with no revocable server-side session store. Prior isolated actual-source testing reproduced a copied cookie remaining valid after logout. Cookies currently omit Secure, explicit CSRF/Origin guards were not found, and database TLS certificate verification is disabled. These issues are reported here; this task does not modify backend authentication/security.

## Safe automated checks and integration acceptance

- [x] `npm run test:frontend` — 71 passed, 0 failed, 0 skipped during submission preparation.
- [x] `node --test backend/tests/statusModel.test.cjs backend/tests/resources.routes.test.cjs` — 15 passed, 0 failed, 0 skipped during submission preparation.
- [ ] Syntax, package manifest and final archive checks — consult the generated SUBMISSION-README.md/manifest for the completed packaging results.
- [ ] Run both MySQL integration suites ONLY after independently verifying a disposable database host/name and dedicated account. Never use the shared database. The reporting suite accepts TEST_DB_NAME and drops the named database; inspect this before execution.
- [ ] In that isolated environment, verify real SQL report validation/10-minute duplicate locking, one vote per user/report, self-vote rejection, vote changes, moderated-report exclusion and the 120-minute boundary.
- [ ] Verify real student/admin login/session/authorization, admin CRUD/moderation followed by directory refresh, live chart changes after reports, descriptions and minimum-resource coverage.
- [ ] Test password-reset persistence/code expiry/reuse/attempt limits with a mail sink. Send no real emails until a separate controlled delivery test is approved.
- [ ] Finish broader keyboard/screen-reader/contrast and cross-browser/device checks. Prior Chromium desktop/mobile checks are scoped evidence, not a complete accessibility certification.

Frontend tests use synthetic data/mocked network calls; resource-route tests inject a service stub, and status-model tests are pure calculations. Their success does not prove real MySQL persistence, SMTP delivery or production security. MySQL suites were not run during submission preparation because no verified disposable database was supplied. No shared database writes or real emails are part of this task.

## Review and handoff

- [ ] Review the documentation-only local commit and generated deliverables. Backend/runtime files must remain unchanged by submission preparation.
- [ ] Confirm any later changes to main are included by regenerating the ZIP, workbook evidence where relevant, manifest and checksums after the appropriate checks. Do not force-push.
- [ ] Team decides when to push the reviewed documentation commit. This task does not push automatically.
- [ ] Keep deployment blocked until security, schema/data and isolated integration acceptance items above pass.

Related project evidence: [README](../README.md), [integration/release review](FINAL-INTEGRATION.md), [reporting/reset API guide](MEMBER2_REPORTING.md). The generated submission packet records its source revision and preparation checks separately from the preceding final QA audit.
