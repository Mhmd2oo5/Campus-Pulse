# Campus Pulse

A campus resource platform built with HTML, CSS, and vanilla JavaScript, with MySQL-backed server services. The homepage and resource directory support sample preview and are prepared for the resource services' read-side fields.

## Preview the frontend

Use Node.js 20 or newer. The preview and frontend tests use Node's built-in modules, so they do not require `npm install` or a running database.

```sh
npm run start:frontend
```

Open <http://127.0.0.1:4173>. Set `PORT` to use another local port. Serve `public/` over HTTP rather than opening HTML directly, because the directory uses JavaScript modules. `frontend/serve.cjs` is a development-only static server; it does not provide application APIs.

## What is included

- Responsive homepage, desktop navigation, and collapsible mobile navigation.
- Twelve clearly labeled sample resources: three each for study areas, computer labs, printers, and cafeterias. Preview remains the default until real HTTP resource routes are provided.
- Search by name, building, description, and features; category/building filtering; sorting; result counts and empty states.
- Search, category, building, sort, and saved-view filters preserved in the URL.
- Interactive sample campus map with building selection, active listing counts, a building resource spotlight, and links to resource details and matching directory results.
- Resource details in a keyboard-accessible native dialog, with Escape dismissal and focus restoration.
- Browser-local saved places that survive reloads. Browsing still works if storage is unavailable.
- Recommendation controls for category, building, and category-specific preference. The preview shows up to two compatible examples and explains its limits.
- Signup, six-digit email verification/resend, and login forms connected to the existing authentication APIs. Browser-local demo authentication has been removed. The current backend checks credentials but does not establish a session; the frontend reports that limitation and stays signed out.
- Local SVG illustrations with no third-party image, font, or framework dependencies.
- Resource record adapter, loading/empty/error states with retry and explicit sample fallback, and details prepared for recorded conditions, tags, capacity, hours, coordinates, and active status.
- Admin dashboard preview with resource view/add/edit/deactivate/reactivate, report moderation/restore, validation, and responsive navigation. Open **Admin preview** in the homepage footer or `/admin.html`.

## Admin dashboard

The admin workspace defaults to clearly labeled sample data. Its changes stay in memory for the current visit and reset on page reload; they do not affect the database or student directory. Resource forms use the existing schema fields and exact category enum names. Report moderation sets a preview moderation flag without deleting reports or changing recorded resource conditions.

`public/js/admin-api-config.mjs` leaves all API callbacks unset. Future authenticated adapters can enable real reads and individual writes after a server session confirms admin access. Missing actions remain unavailable, failed writes are never presented as successful, and browser storage cannot grant admin access. No admin HTTP routes are invented. See [the admin integration contract](frontend/ADMIN-INTEGRATION.md) for the callback boundary, field mappings, authorization requirements, pagination limits, and missing backend capabilities.

## Signup, verification, and login

Run the configured backend with `node backend/server.cjs` and open its printed URL (port 3000 by default) to use the real same-origin APIs. The separate frontend preview server is static only. Forms POST to the existing `/api/auth/register`, `/api/auth/verify-email`, `/api/auth/resend-code`, and `/api/auth/login` routes. Signup uses first name, last name, university email, and password. Verification/resend respect the backend's 120-second cooldown and response-provided wait times. Loading states, focused validation errors, response errors, and explicit success feedback are included.

Passwords and verification codes are never saved in browser storage. Only pending email/cooldown metadata may be retained; obsolete demo credentials and local user identities are removed without touching saved campus places. Verification does not sign a user in. Successful login responses redirect to the homepage, where a notice explains that persistent sign-in is unavailable: the current backend returns a user record but creates no secure session. The UI does not fabricate a user identity or administrator role. Session creation, session-status/logout APIs, and server authorization remain backend dependencies. See [the authentication integration notes](frontend/AUTH-INTEGRATION.md) for contracts and safe test details.

## Campus map

Open **Campus map** in the navigation or **Choose on map** beside the directory's building filter. Select a building to filter the existing directory and see its resources in the spotlight. Native buttons support Tab plus Enter/Space, expose selected state, and retain focus after updates. Opening a spotlight resource uses the existing details dialog; closing it returns focus to that resource.

Map selection and the Building dropdown stay synchronized through the `building` URL parameter. Building selection combines with search, category, saved-place and sort filters. Map building counts show all active listings for that building; the spotlight explains how many match the current filters. **Clear other filters** keeps the building, **Show all buildings** clears only the building, and the directory's **Clear filters** resets the full filter set.

The map always labels its positions as **sample locations**. It is an illustrative layout, not a geographic or navigational map. Building names and resources come from the currently loaded directory, including future database-backed records; no additional sample buildings are inserted. Active listings do not establish current availability. `campus-map-model.mjs` groups/filter records and `campus-map.mjs` renders the controls. The layout has no external map library, tile requests, geolocation permission, invented coordinates, distances, or backend routes. Verified campus building geometry/locations are still needed before replacing the sample layout with real geography.

## Backend integration status

As of November 30, 2026, `backend/sql/schema.sql` defines users, resources, reports, and votes. `backend/services/` contains their database services, and `backend/server.cjs` serves the frontend plus the four authentication POST routes. Resource, report, and admin HTTP endpoints are still absent. Browser code cannot call CommonJS database services directly. No resource URLs are guessed or requested by default. Backend files, dependencies, and the lockfile are unchanged by this frontend integration.

`public/js/directory-model.mjs` owns explicit preview fixtures and pure directory helpers. These fixtures are not database seeds or verified campus data. Sample conditions are `Unknown`; capacity and opening hours remain unprovided. Recommendations match category/building only, without preference scores, even when a resource has a recorded condition.

`public/js/resource-adapter.mjs` maps the existing service SELECT fields into the UI. Numeric ids become stable string ids; exact enum values (`Study area`, `Computer lab`, `Printer`, `Cafeteria`) map to the existing UI filter ids. MySQL boolean values control active-resource visibility. Nullable values stay unprovided rather than becoming fabricated defaults. `tags` is displayed as trimmed comma-separated text labels. `opening_hour`/`closing_hour` use 24-hour wall-clock labels, including partial/overnight hours; the UI does not infer whether a resource is open now. `max_capacity` preserves zero. Coordinates are optional. The schema has no description, floor, or image fields, so real records use an honest description fallback, building only, and local category illustrations.

`current_condition` is shown as a **recorded condition**, not a verified live estimate. Neither `updated_at` nor a successful request proves observation freshness. A missing/blank condition stays `Unknown`. No client-side favorable score is assigned. Reports and freshness aggregation remain unconnected.

`public/js/resource-source.mjs` provides the async data boundary. `public/js/resource-api-config.mjs` intentionally leaves `listUrl` and `detailUrl` unset. Once actual routes and response envelopes are agreed, configure the real same-origin collection URL and, optionally, a function returning the real detail URL for a database id. The current frontend adapter accepts a raw row array for a collection and a single row for details, matching the service return values; this is an internal adapter boundary, **not an assertion that an HTTP API already has that contract**. If the future HTTP API wraps its payload, adapt the source reader to its documented envelope.

Configured requests use Fetch, same-origin credentials, a timeout, and cancellation. Loading, actual empty collections, request/validation errors, retry, and explicit sample fallback have separate UI states. Failed requests never silently become preview or empty results. With no detail URL, details use the already-loaded collection record without making up a route. With a configured detail URL, they handle loading, retry, missing/inactive records, changed conditions, and stale/closed requests. Sample bookmarks retain their existing storage key; database bookmarks use a separate key so numeric ids cannot collide with sample favorites.

### Missing backend HTTP capabilities

No URL paths are proposed here. To complete the integration, the backend needs:

- A read-only collection endpoint wrapping `getAllResources`, with active-resource filtering, confirmed JSON envelope/pagination behavior, and documented search/category/building parameters. Category values must use the exact database enum strings.
- A read-only resource detail endpoint wrapping `getResourceById(id, { includeInactive: false })`, with a defined not-found/inactive response and the same read-side field names.
- Recent unmoderated reports and authoritative estimated conditions/freshness for details, based on the existing report services. The current resource record has no last-valid-report timestamp or estimation explanation.
- Secure session establishment plus session-status/logout and authorization capabilities before showing persistent signed-in state; recommendation endpoints/contracts before adding scored preference matches. These are follow-up capabilities, not routes this frontend invents.

The account forms now use the existing authentication HTTP routes. Browser-local demo credentials and user state have been removed; a login JSON response alone is not treated as a session.

## Frontend checks

```sh
npm run test:frontend
node --check public/js/directory.mjs
node --check public/js/directory-model.mjs
node --check public/js/auth.mjs
node --check public/js/auth-api.mjs
```

The automated suite covers directory/map/admin features, resource/schema compatibility, and authentication routes/payloads, validation, cooldowns, storage safety, response failures, timeouts, and cancellation.

Browser review covers phone/tablet/desktop layouts, navigation, directory/map/saved places/details/recommendations/admin regressions, and signup/verification/resend/login against isolated fixtures without real accounts or emails. See `frontend/QA.md` for the recorded review and remaining integration limits.
