# Authentication frontend

The existing signup, verification, and login pages use HTML/CSS and vanilla JavaScript modules. They call only the routes already present in `backend/routes/auth.cjs`. Backend/database code and package dependencies are unchanged by this frontend work.

## Run with real APIs

Use the teammate's configured backend environment and run `node backend/server.cjs` from the repository root. Open the server's printed URL (port 3000 by default), then `/signup.html` or `/login.html`. Express serves `public/` and the APIs on the same origin. `npm run start:frontend` is a static preview only; it cannot register or authenticate users. The frontend does not guess another API host or enable cross-origin credential requests.

`auth-api.mjs` uses JSON POSTs, same-origin credentials, no-store requests, rejected redirects, a 15-second timeout covering response reads, and cancellation support. Invalid/non-JSON responses are errors. There are no automatic POST retries: a lost response may already have created an account, sent an email, or consumed a verification attempt.

## Actual HTTP contracts

| Existing route | Request fields | Successful response / frontend result |
| --- | --- | --- |
| `POST /api/auth/register` | `firstName`, `lastName`, `email`, `password` | 201 with `requiresVerification: true`, `email`, and `user`; open verification with pending email and a 120-second resend wait |
| `POST /api/auth/verify-email` | `email`, `code` (six digits as a string) | 200 with `user.is_email_verified`; show success and a link to login, without signing in |
| `POST /api/auth/resend-code` | `email` | 200 with `message` and `cooldownSeconds`; show confirmation and disable resend until the deadline |
| `POST /api/auth/login` | `email`, `password` | 200 with `user`; redirect to the homepage with a static session-limitation notice, leaving the UI signed out |

Signup validates first/last names (required, up to 100 characters), the backend's `@mail.aub.edu` email rule, and its existing six-character minimum password policy. Email is normalized; passwords are never trimmed. Verification preserves leading zeroes and accepts exactly six ASCII digits. These are convenience checks; backend validation remains authoritative.

Login's 403 plus `requiresVerification: true` and matching email opens verification. The route may itself issue a new email when an old code expired, so the frontend conservatively starts the same 120-second wait. This initial redirect does not itself call resend.

HTTP error messages are rendered as text with accessible focused error summaries. Duplicate registration (409), incorrect/expired code (400), expired registration (410), locked attempts (423), login rejection (401), and server errors remain distinct. Verification's 410/423 responses disable further verify/resend attempts for that email on the current page and leave signup/login recovery links available.

## Resend and storage

The backend's resend cooldown is 120 seconds. A 429 response supplies `retryAfterSeconds`; successful resend supplies `cooldownSeconds`. Countdown rendering uses an absolute deadline and elapsed wall-clock time. It survives reloads when session storage is available and resumes after browser history restoration. No code is requested automatically on page load, after countdown expiry, or after a failed request. The current page shares one resend wait across email edits to avoid encouraging repeated requests. Backend enforcement remains authoritative across browsers/tabs and when storage is unavailable.

The only retained auth-related convenience state is `sessionStorage.cp_auth_pending`, containing an allowlist of `{ email, resendAt }`. It is not authentication state. Passwords, codes, user objects, roles, and tokens are never persisted. Submitted secret fields are cleared, as are browser-restored fields on history navigation. Successful verification/login removes pending metadata.

If storage is unavailable during the verification redirect, the page explicitly requests the email again rather than reusing stale pending metadata. Existing email-query verification links remain usable; the query is then removed from the current URL, and auth pages use `no-referrer`. New redirects do not put email, passwords, or codes in URLs. The backend still enforces cooldowns if the browser cannot retain a deadline across reloads.

`auth-state.mjs` removes obsolete `cp_users`, `cp_current_user`, and `cp_pending_email` keys from local/session storage on auth, homepage, and admin entry. This removes old demo passwords/identities while preserving saved campus places and unrelated data. Storage exceptions do not block the forms or browsing. The old `auth.js` demo/state implementation and homepage's local-user greeting/logout flow have been removed.

## Missing secure session requirement

As inspected on November 30, 2026, `backend/server.cjs` mounts JSON/static/auth middleware but does not install session middleware. `POST /api/auth/login` checks the password and verification status, then returns a user record; it never creates/regenerates a session, sets an authentication cookie, or issues a token. Verification also creates no session. Installed session dependencies alone do not establish one.

Consequently, accepting credentials is **not** a persistent login. The frontend discards returned user/role data, retains the **Sign in** navigation, displays the limitation on login and after redirect, and does not enable administrator access. The homepage's `auth=session-required` query only shows static explanatory text; it is not proof that any request succeeded. The Admin Dashboard remains an explicitly labeled sample preview.

Before authenticated user/admin UI can be completed, the backend needs:

- A secure server-side session created/regenerated after successful login and tied to a suitably configured HttpOnly cookie (Secure under HTTPS, appropriate SameSite, expiry, and session invalidation behavior).
- Documented authenticated session-status and logout capabilities. No URL paths for these are invented by this frontend.
- Server-enforced user/admin authorization on protected operations, independent of client data, plus agreed CSRF protections for cookie-authenticated writes.

Once those exist, replace the explicit session-limitation behavior with authoritative session reads and real logout, and connect admin adapters only to authorized APIs. Resource, report, and admin HTTP routes remain separate outstanding integrations.

## Verification scope

Frontend tests cover validators, actual route/payload contracts, response/status handling, cancellation/timeouts, cooldown math, storage failure/isolation, and removal of legacy authentication data. Browser checks use a separate local fixture server outside the repository; no MySQL connection, real account creation, or email delivery is required. End-to-end delivery and a future secure session still require a controlled backend test once those capabilities are ready. See `QA.md` for recorded results.
