# Member 2: reports, voting, freshness, dashboard and password reset

## 1. Hooking it into the real app

`backend/server.cjs` needs these lines after `app.use(adminRoutes);` (already added in this version):

```js
app.use("/api", require("./routes/reporting.cjs"));   // reports, votes, status, dashboard
app.use(require("./routes/passwordReset.cjs"));       // forgot / reset password
```

My routes identify the user with `req.currentUser` (set by `authMiddleware.cjs` for verified users). If it is `null` the request counts as signed out. Only `backend/middleware/sessionUser.cjs` knows about this, so a change to the login code only needs a change there.

Run the real app: `node backend/server.cjs` then open `/dashboard.html`, `/report.html?resource=1`, `/forgot-password.html`.

**Member 3**
- Resource details: `import { mountReportsPanel } from "./reports.mjs"; mountReportsPanel(container, resourceId);` (status + report form + history + voting). `report.html?resource=ID` is the same panel as a page.
- Directory badges / map / recommendations: `GET /api/status` gives the estimated status of every active resource. For ranking use `require("./backend/services/statusModel.cjs").computeStatus(category, reports)`. `status === "Unknown"` has `score: null` and must never count as favorable.
- Add `report.html` and `dashboard.html` to the navigation of `index.html`.

## 2. Reports API

All JSON. Errors are `{ "error": "message", "code": "..." }`.

| Method + path | Auth | Result |
| --- | --- | --- |
| `GET /api/resources/:id/reports` | public | `{ resource, status, options, optionBuckets, viewer, reports[] }` (history incl. expired) |
| `POST /api/resources/:id/reports` `{condition, comment?}` | login | `201 { report, status }` · `401` · `400 INVALID_CONDITION / INVALID_COMMENT` · `404` · `409 RESOURCE_INACTIVE` · `429 DUPLICATE_REPORT` |
| `PUT /api/reports/:id/vote` `{vote:"confirm"\|"dispute"}` | login | `{ confirmCount, disputeCount, myVote, resourceStatus }` · `403 SELF_VOTE_NOT_ALLOWED` · `404` · `400` |
| `DELETE /api/reports/:id/vote` | login | removes your vote |
| `GET /api/resources/:id/status` · `GET /api/status` | public | estimated status of one / all active resources |
| `GET /api/dashboard` | public | counts, `conditionBreakdown`, `byCategory`, favorable/unfavorable lists, `latestReports` |

Conditions: Study area = Quiet / Moderate / Crowded · Computer lab = Many computers free / Some computers free / Full · Printer = Working / Low paper or toner / Out of order · Cafeteria = Short wait / Moderate wait / Long wait.

### How the estimate works
1. Reports older than **120 min** (or moderated) are ignored; they stay in history.
2. **Recency weight** = 0.5^(age / 30 min): 1.0 now, 0.5 at 30 min, about 0.16 at 80 min.
3. **Vote weight** = 0.5 + (confirms + 1) / (confirms + disputes + 2): 1.0 with no votes, up to 1.5 when confirmed, down to 0.5 when disputed (never zero).
4. The weighted average of the condition scores (1 / 0.5 / 0) is snapped to the nearest condition, which gives the label and Favorable / Moderate / Unfavorable. Ties go to the more cautious one.
5. No active report: **Unknown** (score `null`).

Example: 5 min "Quiet" (weight 0.89) vs 80 min "Crowded" (0.16) gives 85, Favorable, Quiet.

## 3. Forgot password

Same idea as the email verification already in `auth.cjs`: a 6-digit code is emailed, then used with a new password.

| Method + path | Body | Result |
| --- | --- | --- |
| `POST /api/auth/forgot-password` | `{ email }` | `200` with the same message whether or not the account exists (no email is sent for unknown or unverified accounts) · `400` bad email · `500` email could not be sent |
| `POST /api/auth/reset-password` | `{ email, code, newPassword }` | `200` password changed · `400` bad input or wrong/expired code · `423` too many wrong attempts |

Rules: code valid **10 minutes** · a new code at most every **120 seconds** · **5 wrong guesses** per code, then locked until a new code is sent · a code works **once** · password 6 to 72 characters (bcrypt ignores more) · only a keyed hash of the code is stored (a signup verification code cannot be reused here) · the user is not logged in automatically.

Storage: table `password_resets` (`backend/sql/password_reset.sql`). The server creates it by itself on first use; for the final schema deliverable, add that file's `CREATE TABLE` to `schema.sql`.

Sending email uses the same `SMTP_*` and `MAIL_FROM` variables in `.env` as signup. **To test without email**, add `RESET_CODE_TO_CONSOLE=true` to `.env`: the code is printed in the server window (ignored when `NODE_ENV=production`).

Known limit: sessions are signed cookies that last 7 days, so resetting a password does not log out a browser that is already signed in.

## 4. Tests

```sh
node --test frontend/tests/*.test.cjs            # team's tests + reset validation (no database)
node --test backend/tests/statusModel.test.cjs   # estimate rules (no database)

# need a throw-away MySQL user that can create databases; they never touch your real database
TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD=... node --test backend/tests/*.integration.test.cjs
```

Optional `package.json` scripts: `"test:backend": "node --test backend/tests/*.test.cjs"`.

## 5. Developer helpers (never needed in production)

- `node backend/dev/setup-db.cjs [--seed] [--demo]` creates missing tables in the database named in `.env`; `--seed` adds fake users/resources only if those tables are empty; `--demo` adds sample reports. It never deletes real data.
- `backend/sql/demo_reports.sql` is the same demo data as plain SQL (includes the spec's 5 / 80 / 121 minute example). Run it right before recording so the ages are fresh.
- `node backend/dev/member2-dev-server.cjs` runs only my part with a fake login (`/api/dev/login/2`) when the real login cannot be used (for example no SMTP).

## 6. Acceptance demo (spec section 14)

| Case | How to show it |
| --- | --- |
| Unauthorized posting | Signed out, submit/vote: redirected to sign in; `POST` returns 401 |
| Invalid condition | `fetch` a printer option to a cafeteria: 400 |
| Duplicate report | Submit twice within 10 min: 429 message |
| Self-voting | Vote buttons disabled on your own report; API returns 403 |
| Vote change | Confirm, then Dispute: totals change immediately |
| Expiry and Unknown | `UPDATE reports SET created_at = CURRENT_TIMESTAMP - INTERVAL 121 MINUTE WHERE id = ?;` reload: Expired in history, status Unknown |
| Dashboard updates | Keep `dashboard.html` open, submit a report elsewhere: numbers change without reload |
