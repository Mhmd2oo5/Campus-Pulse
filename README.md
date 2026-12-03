# Campus Pulse — CMPS278

Campus resources, student condition reports and community validation, built with HTML/CSS/vanilla JavaScript, Express and MySQL. The existing homepage design, schematic campus map, account pages, Admin Dashboard, standalone reporting and statistics dashboard are retained.

## Run locally

Use Node.js 20 or newer and the locked dependencies:

```sh
npm ci
npm start
```

Before starting, configure a private `.env` using `.env.example` as a variable-name template. Supply your approved database and SMTP configuration and strong private session/verification secrets. Never commit `.env`. The server defaults to port 3000; open its printed local URL and sign in with an approved account. Do not run database setup/seed scripts on shared data without the owner's approval.

`npm run start:frontend` serves a development-only static preview on port 4173. It has no APIs, so database features show their error state there. The actual Express app serves pages and APIs on the same origin. The homepage now defaults to real resource records; samples are available only through an explicit, labeled preview after a collection error.

**Production is blocked pending security/schema work.** Review [the release audit and exact next steps](docs/FINAL-INTEGRATION.md) before deploying. In particular, the current session-secret fallback, cookie settings/revocation and database TLS verification are not ready for a public deployment merely because `npm start` works.

## Student frontend

- Resource collection/details use read-only `GET /api/resources` and `GET /api/resources/:id`, backed by the existing `resourceService`, with inactive resources excluded and no cached responses. Admin edits appear after **Refresh resources** or page reload.
- Search, category/building filters, saved places, sorting, result counts, loading/empty/error states and retry are retained. Browser-local saved-place ids remain separate for sample and database data; no local identity is used as proof of authentication.
- The existing interactive campus map groups loaded resources by their actual building names. Its layout is still explicitly **sample locations**, not verified geographic coordinates or navigation directions.
- Cards/map badges use the existing `GET /api/status` estimates. Conditions without current valid reports remain Unknown, never favorable. Estimates refresh every minute and after reports/votes; failures do not retain a favorable estimate indefinitely.
- The existing `mountReportsPanel` is embedded in resource details: report-based estimated status, latest valid reports, submission, report history and confirm/dispute voting. Closing/switching the dialog aborts requests and removes panel timers/listeners; Escape/focus restoration remain supported.
- **For you** filters active category/building matches, offers the backend's actual category-specific condition choices, and ranks by 70% selected-condition weight share plus 30% overall favorable score. Results explain scores, report counts, recency and confidence. Unknown has no score and ranks last, after even a known zero. The backend's 120-minute report expiry/estimation rules remain authoritative.
- `report.html`, `dashboard.html`, signup/email verification, login/session/sign-out, password reset and admin interfaces use teammates' existing implementations. They were not rebuilt for this integration.

## API and database notes

The resource read routes return the existing raw snake_case service rows; `resource-adapter.mjs` maps them to the directory's view model. Report/status/admin APIs retain their existing response shapes. The resource schema currently lacks a description field: the UI shows an honest fallback and can display a description if a future compatible row supplies one. Completing the requirement still needs a reviewed additive migration, real description backfill, service/admin field support, and acceptance checks.

The development setup helper contains twelve synthetic resources (three per category), inserted only when the table is empty. This is not evidence of twelve real resources in the shared database. Counts, category coverage and approved seed/backfill data must be verified by the database owner. No shared data, accounts, seeds or migrations were changed in this frontend integration.

See [Member 2's reporting/reset guide](docs/MEMBER2_REPORTING.md) for the existing APIs and model rules, and [the final integration/release review](docs/FINAL-INTEGRATION.md) for current behavior, test limits, missing schema work and production blockers. Earlier frontend integration notes in `frontend/` record previous development stages and are superseded by this release review where backend capabilities have since changed.

## Tests

```sh
npm run test:frontend
node --test backend/tests/statusModel.test.cjs backend/tests/resources.routes.test.cjs
```

These checks do not need MySQL or email. Resource route tests inject an isolated service stub and use an ephemeral loopback server. Frontend tests cover adapters, directory/map/admin/auth/reset behavior, status expiry, Unknown handling, category preferences and recommendation ranking.

The reporting/password-reset integration suites require an explicitly isolated disposable test database. **Do not point them at shared/live data**: they create/drop test databases, and the reporting suite accepts a database-name override. They were intentionally skipped during this review. See `frontend/QA.md` for recorded automated/browser checks and their limits.
