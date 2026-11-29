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
- Original signup/login validation and demo account flow. Login moved from `index.html` to `login.html`; `index.html` is now the homepage and `main.html` remains a compatibility redirect. The home screen shows only the username, and new demo sessions no longer store the password.
- Local SVG illustrations with no third-party image, font, or framework dependencies.
- Resource record adapter, loading/empty/error states with retry and explicit sample fallback, and details prepared for recorded conditions, tags, capacity, hours, coordinates, and active status.
- Admin dashboard preview with resource view/add/edit/deactivate/reactivate, report moderation/restore, validation, and responsive navigation. Open **Admin preview** in the homepage footer or `/admin.html`.

## Admin dashboard

The admin workspace defaults to clearly labeled sample data. Its changes stay in memory for the current visit and reset on page reload; they do not affect the database or student directory. Resource forms use the existing schema fields and exact category enum names. Report moderation sets a preview moderation flag without deleting reports or changing recorded resource conditions.

`public/js/admin-api-config.mjs` leaves all API callbacks unset. Future authenticated adapters can enable real reads and individual writes after a server session confirms admin access. Missing actions remain unavailable, failed writes are never presented as successful, and demo sign-in does not grant admin access. No admin HTTP routes are invented. See [the admin integration contract](frontend/ADMIN-INTEGRATION.md) for the callback boundary, field mappings, authorization requirements, pagination limits, and missing backend capabilities.

## Campus map

Open **Campus map** in the navigation or **Choose on map** beside the directory's building filter. Select a building to filter the existing directory and see its resources in the spotlight. Native buttons support Tab plus Enter/Space, expose selected state, and retain focus after updates. Opening a spotlight resource uses the existing details dialog; closing it returns focus to that resource.

Map selection and the Building dropdown stay synchronized through the `building` URL parameter. Building selection combines with search, category, saved-place and sort filters. Map building counts show all active listings for that building; the spotlight explains how many match the current filters. **Clear other filters** keeps the building, **Show all buildings** clears only the building, and the directory's **Clear filters** resets the full filter set.

The map always labels its positions as **sample locations**. It is an illustrative layout, not a geographic or navigational map. Building names and resources come from the currently loaded directory, including future database-backed records; no additional sample buildings are inserted. Active listings do not establish current availability. `campus-map-model.mjs` groups/filter records and `campus-map.mjs` renders the controls. The layout has no external map library, tile requests, geolocation permission, invented coordinates, distances, or backend routes. Verified campus building geometry/locations are still needed before replacing the sample layout with real geography.

## Backend integration status

As of November 28, 2026, `backend/sql/schema.sql` defines users, resources, reports, and votes. `backend/services/` contains the corresponding database services. There is still no Express entry point, router/controller layer, or HTTP endpoint/response contract in the repository. Browser code cannot call CommonJS database services directly. No resource URLs are guessed or requested by default. Backend files, dependencies, and the lockfile are unchanged by the frontend preparation.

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
- HTTP session/authentication endpoints before replacing the demo account flow; recommendation endpoints/contracts before adding scored preference matches. These are follow-up capabilities, not routes this frontend invents.

The retained account interface still uses browser-local demo credentials. Database user services now exist, but no HTTP authentication/session routes connect them to these forms. Production authentication, verification, and role enforcement require that backend layer. This frontend preparation preserves the existing account flow.

## Frontend checks

```sh
npm run test:frontend
node --check public/js/directory.mjs
node --check public/js/directory-model.mjs
node --check public/js/auth.js
```

The automated suite covers the existing directory features plus actual schema enum compatibility, service row normalization, nullable/zero fields, MySQL booleans, hours, request errors/timeouts/cancellation, missing/mismatched details, default no-network sample mode, same-origin URL configuration, and map building grouping/filter composition.

Browser review covers phone/tablet/desktop layouts, mobile menu, search/category composition, empty/reset states, sorting, URL/reload persistence, bookmarking, details/Escape/focus restoration, recommendation controls, and the existing signup/login/logout flow. See `frontend/QA.md` for the recorded review and remaining integration limits.
