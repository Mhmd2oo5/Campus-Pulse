# Admin frontend integration

Open `/admin.html` from the homepage's **Admin preview** footer link. The implementation uses HTML, CSS, and vanilla JavaScript, with no added dependencies or backend changes.

## Default preview

All callbacks in `public/js/admin-api-config.mjs` are intentionally `null`. This activates an explicitly labeled in-memory preview with 12 sample resources (11 active, one inactive) and five sample reports. These are independent copies: changes never affect the student directory, its map, local bookmarks, or database records. A page reload resets changes. **Refresh workspace** reloads the current source and retains the current visit's preview changes.

The preview supports resource search/category/status filters, add/edit forms, deactivate/reactivate confirmations, report search/status filters, and report hide/restore review. Buttons and feedback explicitly name the preview. Resource status does not establish availability. Moderating a report does not change a resource's condition, delete the report, or verify its truth.

## Internal adapter contract

The repository now has an Express entry point and registration/verification/login routes, but no resource/report/admin HTTP routes, secure session contract, or admin authorization middleware. The login response alone does not establish administrator access. No admin HTTP URLs are guessed. Browser modules must not import database services or database credentials.

Once real authenticated HTTP contracts exist, implement their adapters in `admin-api-config.mjs`. This table defines the frontend callback boundary; it does **not** claim these HTTP endpoints exist or prescribe their URL/envelope design. Each callback returns a Promise and receives an AbortSignal in its final options argument.

| Callback | Arguments before final `{ signal }` | Required result |
| --- | --- | --- |
| `getSession` | None | Safe authenticated user record containing `is_admin`, or `null` |
| `getAllResources` | `{ includeInactive: true }` | Resource row array including inactive records |
| `getAllReports` | `{ includeModerated: true }` | Report-with-vote-counts row array including moderated records |
| `createResource` | `fields` | Confirmed full resource row |
| `updateResource` | `id`, `fields` | Confirmed full resource row with matching id |
| `setResourceActiveStatus` | `id`, boolean active status | Confirmed full resource row with matching id/status |
| `setReportModerated` | `id`, boolean moderation status | Confirmed full report row with matching id/status |

Use the actual HTTP response envelope in the adapter. If collections are paginated, aggregate all intended pages or extend the interface with explicit pagination and scoped totals before connecting them. `reportService.getAllReports` currently defaults to a maximum of 100 returned reports; a single call must not be presented as the complete database queue if more records exist. Dashboard summaries describe the loaded collection.

Resource reads use the existing SELECT fields: `id`, `name`, `building`, `category`, `tags`, `opening_hour`, `closing_hour`, `max_capacity`, `current_condition`, `latitude`, `longitude`, `is_active`. Form writes use the service's camelCase arguments: `name`, `building`, `category`, `tags`, `openingHour`, `closingHour`, `maxCapacity`, `currentCondition`, `latitude`, `longitude`, `isActive`. The form does not invent description, floor, image, or freshness fields. The server must derive `createdBy` from its authenticated session rather than trust a client-supplied identity.

Categories are exactly `Study area`, `Computer lab`, `Printer`, and `Cafeteria`. Validation follows schema lengths (150/120/255/50), nullable values, unsigned integer capacity (including zero), 24-hour opening/closing times with seconds, and coordinate ranges with up to six decimal places. Optional blank fields become `null`. The backend must independently validate all input.

Report reads use `id`, `resource_id`, `reported_condition`, `comment`, `is_moderated`, `created_at`, `author_first_name`, `author_last_name`, `confirm_count`, and `dispute_count`, matching the existing report service's joined SELECT. Timestamps are displayed as returned, without inventing timezones, recency, or freshness. Unknown referenced resources remain reviewable with their id and an unavailable-resource label.

The existing `setResourceActiveStatus` and `setReportModerated` database functions return booleans, whereas the frontend requires confirmed updated rows. Future HTTP handlers/adapters must retrieve and return the authoritative record after the update; a boolean alone cannot confirm the displayed row. The UI does not optimistically show server changes or silently fall back to sample data. On an unconfirmed mutation, it blocks further writes until a successful **Refresh workspace**; the server might have applied a request whose response was lost. Create endpoints should define idempotency behavior before production integration.

## Authorization and missing backend capabilities

Configuring any callback switches the source to server mode. It must first obtain an authenticated admin session, then successfully load and validate both collections before enabling mutations. Missing write callbacks stay unavailable, with records still viewable. Session/read failures show a dedicated error and retry, with no sample substitution. Requests time out after ten seconds and pass cancellation signals to adapters. Adapters must honor signals and map documented HTTP failures to rejected Promises.

The frontend's session check controls presentation only. Every future backend read/write must enforce administrator authorization. Browser-local demo authentication has been removed; the current login API returns a user record without creating a server session. That record is never used to unlock this dashboard. Do not deploy a server adapter that accepts a role flag or identity supplied by the browser as proof of access. Authenticated HTTP requests must follow the backend's agreed session and CSRF protections.

The remaining backend capabilities are:

- Authenticated session read with safe user fields and server-enforced administrator roles.
- Admin resource collection including inactive records; create/update/status-change APIs with validated payloads and confirmed updated records.
- Admin report collection including moderated reports and vote counts, with explicit pagination/completeness; moderation/restore API with a confirmed updated record.
- Defined JSON envelopes, validation/not-found/unauthorized/conflict responses, mutation retry/idempotency behavior, and session/CSRF rules.

No backend files were changed to implement these capabilities. The default frontend remains a sample preview until they exist.
