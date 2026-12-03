# Frontend review

Reviewed locally on November 22, 2026 using the in-app Chromium browser and Node.js 24. No backend services were present in the repository.

## Automated checks

`npm run test:frontend`: 10 tests passed. JavaScript syntax checks and `git diff --check` passed.

HTTP smoke checks passed for all 16 pages/assets, JavaScript module content types, and the missing-file 404 response.

## Browser checks

| Scenario | Result |
| --- | --- |
| Initial directory | 12 sample resources, three in each category |
| Search `LIBRARY` plus Study areas | Two matching resources; filters retained after reload |
| Search with no matches | Clear empty state; reset restores all 12 resources |
| Name sort | Collaboration Corner appears first |
| Resource details | Correct description, features, unknown condition, unprovided capacity/hours |
| Keyboard dismissal | Escape closes details and restores the opener's focus |
| Save and reload | Bookmark retained and saved view shows the resource |
| Remove final saved resource | Helpful empty saved state appears |
| Printer + Design Building | No compatible samples; clear empty state |
| Printer + Engineering Building | Engineering Print Point shown; printer-specific preferences |
| Mobile menu | Opens, closes after navigation; exposes expanded state |
| Responsive breakpoints | Single column at 320/390px; two columns at 640/768px; three columns at 1024/1440px; no horizontal overflow |
| Recommendation details | Saving and closing restores focus within recommendation results |
| Images and console | No broken images or browser console errors observed |
| Invalid login | Missing-field and incorrect-credential messages retained |
| Signup validation | Short username and short password rejected |
| Account round trip | Signup, greeting, logout, valid login, and logout work with local demo data |

## Limits

- Sample locations and features need replacement with verified campus records.
- No live API, database, secure authentication, report submission, votes, freshness calculations, or ranked recommendations were available to test.
- Recommendation preference controls are an interface preview. Unknown conditions do not receive a favorable score.
- The retained account prototype stores demo credentials locally; server authentication is a separate backend requirement.
- Browser tests used Chromium; Safari and Firefox have not been checked.

## Resource integration preparation — November 29, 2026

Verified against the schema and database services on `main`. No HTTP resource routes exist yet, so the real MySQL database was not contacted. The checked-in resource URL configuration remains unset and the normal page still shows the 12 sample resources.

Automated checks: all 24 tests in `npm run test:frontend` passed. This includes database enum compatibility, row mapping, MySQL booleans, null/zero values, partial and overnight hours, malformed/duplicate records, Fetch errors and invalid JSON, timeout/cancellation, missing/mismatched details, and the no-network default preview. JavaScript syntax and diff checks passed. HTTP smoke checks passed for all 19 pages/assets, module content types, and a missing-file 404.

Browser checks used the normal static frontend preview plus a separate local fixture server outside the repository. The fixture server substituted only frontend URL configuration and service-shaped JSON responses; it is not a backend implementation and is not included in the commit.

| Scenario | Result |
| --- | --- |
| Sample regressions | 12 samples, combined search/category filtering, URL/reload persistence, name sorting, saved/reload/remove, empty/reset states passed |
| Dialog focus | Fixed exact opener restoration after a render; both directory and recommendation “View details” controls regain focus after Escape |
| Database-shaped rows | Four active fixtures shown; inactive fixture excluded; exact database categories mapped to existing filters |
| Field display | Building, tags, capacity, 24-hour opening hours, coordinates and recorded condition displayed correctly; zero retained and null fields left unprovided |
| Safe text rendering | HTML-like names/tags stayed text; no injected image element was created |
| Updated details | A changed condition from the detail fixture replaced the collection value; freshness remained explicitly unavailable |
| Loading | Busy/loading state shown while the collection or details were pending; no false empty message |
| Collection failure and retry | Error stayed distinct from empty/sample mode; retry loaded the records |
| Empty collection | Dedicated no-active-resources state, without an ineffective filter-reset action |
| Sample fallback | Only the explicit preview button switched to 12 labeled samples; database/sample bookmarks stayed separate |
| Detail failure | Error/retry worked; missing or deactivated resources were removed from visible results |
| Canceled details | Closing a delayed detail and opening another resource kept the second resource's result |
| No detail route configured | Details reused the collection record without guessing another URL |
| Recommendations | Category/building matched; preference remained unverified with no fabricated live score |
| Storage unavailable/full | Browsing and in-memory saving worked; saved changes survived a resource refresh during the visit |
| Responsive text | At 390px, long schema-sized names/buildings/tags wrapped without clipped fields or horizontal overflow; 768px retained two columns |
| Final normal preview | 12 labeled samples restored; no console errors observed |

The account forms and backend files were not modified in this preparation. Live reports, authoritative freshness/estimation, secure HTTP sessions and scored recommendations still need backend endpoint contracts. Safari and Firefox remain untested.

## Interactive campus map — November 29, 2026

All 32 frontend tests passed, including eight new map/building tests. Syntax and whitespace checks passed. No backend files or runtime dependencies were changed. The map uses the current directory data, and its layout remains explicitly labeled as sample locations.

Chromium browser checks passed on the static preview and isolated service-shaped fixtures:

- Six sample buildings and all 12 active sample resources grouped correctly. Dynamic database-shaped building names replaced the sample building list, and inactive records stayed excluded.
- Enter/Space selected buildings, updated the directory and Building dropdown, and retained focus on the selected map button.
- Search, category, saved-place, and sort filters combined with building selection. Building totals stayed distinct from filtered match counts.
- Building/search URL state survived reloads. Unknown building links showed honest empty results and could be cleared.
- Spotlight resource details opened correctly. Escape restored the exact map resource control; a missing resource updated counts and restored focus to the spotlight heading.
- Clear-other-filters retained the building. Show-all-buildings cleared only the building. Full reset restored all resources. Map/directory links and mobile navigation worked.
- Map loading, empty, unavailable, and explicit sample fallback states matched the directory's data state.
- Phone widths 320/390px used two map columns, 768px used three with the spotlight below, and 1280px used a side-by-side spotlight. No horizontal overflow or clipped map labels was observed, including schema-sized long building names.
- Existing search/category, saved-place, and recommendation flows passed regression checks. The final normal preview had no console errors.

The separate fixture server remains outside the repository. No live MySQL records or actual geographic campus data were accessed. Safari and Firefox remain untested.

## Admin dashboard — November 29, 2026

All 46 frontend tests passed, including 14 new admin model/source tests. Syntax checks passed for every JavaScript module, and `git diff --check` passed. HTTP, module MIME, nonempty-file, duplicate HTML id, and local-link/fragment smoke checks passed for all 27 public files. No runtime dependencies, backend files, or demo account code changed.

Chromium browser checks passed on the default preview and isolated callback fixtures served outside the repository:

| Check | Observed result |
| --- | --- |
| Overview/navigation | Counts reflected 12 sample resources (11 active/one inactive) and five sample reports (three to review/two moderated). Section links, hash/reload state, quick actions, campus links, and skip navigation worked. |
| Resource creation/editing | Add/edit updated only the admin preview. Required-field summaries focused correctly; individual fields exposed validation errors. Capacity zero, nullable values, seconds in opening times, and overnight hours survived editing. |
| Numeric validation | Negative capacity, out-of-range latitude, and coordinates exceeding six decimal places were rejected. Form validation also handles native bad-input/step errors. |
| Resource status | Deactivate/reactivate confirmations could be canceled without changes. Confirmed preview changes updated status and counts; focus returned to the replacement row action. |
| Filtering | Search, exact database categories, and active/inactive status composed correctly. Empty results were explicit. The browser review found and fixed reset timing; both filter forms now reset fields and results together. |
| Report moderation | Review, hide, restore, and status/search filters worked. Reports were retained; resource conditions stayed unchanged. When a report left the filtered view, focus returned to the page heading. |
| Preview isolation | Feedback named the preview and denied database/student-directory changes. Reload restored samples. The normal source made no API requests in unit tests. |
| Server loading and access | A delayed session showed loading rather than an empty state. Non-admin sessions were denied. Read failures/malformed rows showed error/retry without sample substitution; retry loaded valid rows. Truly empty resources/reports had separate states. |
| Missing server actions | Read-only fixtures disabled add/status operations, provided a read-only resource dialog, and allowed report review while hiding unavailable moderation confirmation. |
| Pending writes | Slow fixture writes showed busy labels, disabled repeat submission/cancel, and blocked Escape until completion. Confirmed full records updated the interface. |
| Unconfirmed writes | Lost-response fixtures showed an error without success or optimistic changes. Further writes stayed disabled until refresh, which loaded the authoritative fixture state. The same behavior passed for resource edits and report moderation. |
| Safe text/fallbacks | HTML-like names/tags/comments rendered as text, with no injected images/scripts. Missing resource references, authors, comments, and timestamps had honest fallbacks. |
| Responsive layout | 320/390px phone, 768px tablet, and 1280px desktop passed. Resource rows became cards on phones; forms used one column. Schema-sized names/buildings/tags and long report comments did not cause horizontal overflow. Dialog content remained scrollable. |
| Keyboard/accessibility | Escape dismissed idle dialogs and restored focus; validation summaries and error links focused the right controls. Skip navigation retained the selected section. Focus/disabled/backdrop CSS rules were checked after stylesheet formatting. |
| Student-site regression | Map building selection plus search, resource details/Escape, saved/unsaved places, recommendations, and the new homepage admin link worked. No console errors were observed in the final normal preview. |

The fixture callbacks simulate future API success/failure only; they are not application endpoints and are not committed. No production admin authentication, live database reads/writes, or backend moderation rules were exercised. See `frontend/ADMIN-INTEGRATION.md` for missing backend capabilities. Safari and Firefox remain untested.

## Authentication integration — November 30, 2026

### Frontend tests

All 62 frontend tests passed, including 16 new authentication tests. JavaScript syntax checks and `git diff --check` passed. HTTP/nonempty-file/module-MIME, duplicate HTML id, and local-link/fragment checks passed for all 32 public files. Backend/database code, package dependencies, and the lockfile were unchanged by this frontend work.

The auth tests cover university email/name/password/code validation, leading-zero codes, exact existing route and payload contracts, no calls for invalid input, response validation, actionable error statuses, cooldown arithmetic, 429/success wait values, network failure, timeout (including stalled JSON reads), cancellation, storage failures, metadata allowlisting, and removal of obsolete demo data while preserving saved places. Successful login responses discard user/role fields instead of creating client-side login state.

### Browser checks

Chromium checks used a separate local fixture server outside the repository. It does not connect to MySQL or a mail service; the recorded fixture summary confirmed **zero real accounts created and zero real emails sent**. No real backend POSTs were made during QA.

| Check | Observed result |
| --- | --- |
| Signup | Four required fields, university email and password validation, focused summaries/error links, busy/disabled submission, secret-field clearing, duplicate-account error, and successful verification redirect passed. |
| Verification | Missing-code validation, incorrect-code attempts feedback, expired-code feedback, registration expiry, locked attempts, leading-zero code submission, success feedback/focus, and login link passed. Verification did not sign in or unlock admin actions. |
| Resend | No automatic request on page load or countdown expiry. Fixture 429 wait and successful 120-second cooldown disabled resend, survived reload, and resumed after back/forward navigation. An uncertain offline request prompted inbox checking and a conservative wait. |
| Login | Invalid credentials showed an error and re-enabled submission. The 403 verification-required response opened verification without making a frontend resend request. Accepted credentials redirected to the homepage's explicit session-limitation notice, with Sign in retained and no greeting or fake logout. |
| Storage recovery | Blocked-storage login still reached campus browsing. A blocked signup storage write initially exposed stale pending-email reuse; it was fixed by explicitly requesting the email again while retaining the initial wait. Entered pending email/cooldown could then survive reload when storage was available. |
| History/secrets | Submitted password/code fields were cleared. Cooldown rendering restarted on history restoration. Unit tests verified that stored convenience state contains only email/deadline, never passwords, codes, user objects, or roles. |
| Error safety | Malformed HTML responses remained errors; HTML-like backend messages rendered as text with no injected images. No unhandled console errors were observed on the final normal static preview. |
| Responsive layout | Authentication layouts were reviewed at 320/390px phone, 768px tablet, and 1280px desktop sizes. Cards/forms/error text stayed within the viewport; tall cards remained scrollable. Numeric input mode was present for the six-digit code. |
| Existing frontend | Map building plus search composition, 12-resource directory/reset, detail dialog/Escape, save/unsave, recommendations, mobile menu/Sign in, and homepage admin link passed. Admin resource creation and report hide/reset still worked in their labeled preview. Legacy user fixtures never produced a signed-in greeting or real admin access. |

`backend/server.cjs` and `backend/routes/auth.cjs` were inspected: login currently verifies credentials but creates no server-side session, cookie, or token. Therefore persistent login, authenticated session recovery/logout, and real administrator access remain unimplemented backend dependencies, described in `AUTH-INTEGRATION.md`. Real email delivery and production session behavior were intentionally not exercised. Safari and Firefox remain untested.

## Forgot Password UI — December 1, 2026

All 62 frontend tests, the new module's syntax check, and whitespace checks passed. HTTP/MIME, duplicate-id, and local-link checks passed for all 34 public files. Existing authentication modules, shared styles, backend/database files, and dependencies were unchanged.

Chromium checks passed for the login's **Forgot password?** link, matching desktop/320px phone layout without horizontal overflow, empty/non-university email errors, clearing errors for a valid university email, Enter-key handling, **Back to Login**, and existing login validation. Reset stayed disabled for every email. The page has no form action, API calls, or storage operations; it never claims an email was sent. No console errors were observed. Safari and Firefox remain untested.

Activation requires Mohamad to provide a documented password-reset request and completion contract: reset email delivery, expiring single-use link/code validation, safe password updates, and rate-limit/error behavior. The frontend button must remain disabled until that backend flow and its UI integration are implemented. No endpoint paths are proposed or called by this UI.

## Final student integration — December 4, 2026

The merged reporting/voting/status/dashboard/reset/admin work was preserved. Current resource reads use the added active-only service-backed routes; no shared MySQL connection, seed, migration, real account creation or email send was used in this review.

Automated checks: 71 frontend tests passed, including five new status/recommendation tests; 13 existing status-model tests and two new isolated resource-route tests passed. The auth test's old credentials expectation was updated to the current teammate session contract. The two real-MySQL integration suites were explicitly skipped with `TEST_DB_HOST` unset. Syntax/whitespace and HTTP/local asset checks passed for the changed frontend.

Chromium browser checks against an isolated in-memory fixture server passed for:

- Real-row-shaped collection/details, Unknown/known-zero/favorable estimates, active category/building filters, map selection, preference-dependent recommendation order, match explanations and Unknown last.
- Inline report validation/submission, confirm/dispute switching, own-report voting disabled, expired reports hidden by default and visible as history only, and escaped HTML-like comments/tags.
- Dialog cleanup after Escape, focus restoration, and closing a delayed panel before opening another resource; stale responses did not replace the new resource panel.
- Admin edit followed by return/refresh showing the new resource name in the student directory. Fixture writes were memory-only and were not live SQL/admin mutations.
- Collection loading/empty/error states and explicit sample fallback; status errors displayed neutral Unknown estimates and retry rather than stale favorable values.
- Existing standalone report page, statistics dashboard, Report/Dashboard/Admin navigation, back navigation, 320/390px phone dialogs and mobile navigation, 768px tablet two-column layout, and 1280px desktop navigation/recommendations. No horizontal overflow or console errors were observed in the normal fixture review.

Browser fixtures and screenshots are outside the repository. They validate UI contracts, not real MySQL SQL/email delivery or production cookie settings. Safari/Firefox and live database acceptance were not tested. See `docs/FINAL-INTEGRATION.md` for exact deployment blockers and owner actions, including description migration/backfill, verification of the 12-resource requirement, secrets/cookies/session revocation and verified database TLS.
