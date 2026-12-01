<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# VolunTrack development guide

VolunTrack is a local administrative workspace for volunteer profiles, multi-day events, daily attendance, monthly contribution reporting, and advisory duty allocation.

## Architecture and entry points

- Next.js 16.4.6 App Router, React 19.3, TypeScript 5, Tailwind CSS 4 with Turbopack, and MongoDB Node driver 7. The app uses Sonner for toasts and SweetAlert2 for confirmations.
- `app/` contains page entry points, the shared layout and loading fallback, global styles, and API Route Handlers. `next.config.ts` enables Cache Components and partial prefetching. Preserve Suspense boundaries around route-dependent UI and keep private management reads uncached.
- `components/management/` contains client screens, directories, profiles, editors, attendance entry and records, dashboard, leaderboard/allocation, and shared controls. `public/` holds static assets.
- `lib/mongodb.ts` provides the server-only, lazy, pooled, hot-reload-safe MongoDB connection with retry after failed initialization. In `lib/management/`, `domain.ts` handles input/calendar rules and local access checks, `types.ts` describes client response shapes, `database.ts` owns validators/indexes and ObjectId parsing, and `http.ts` owns the management HTTP boundary.
- Follow the flow from page to client component to `api()` to `app/api/[...management]/route.ts`. The dispatcher calls `records.ts` for volunteer/event records, `attendance.ts` for attendance mutations, `monthly.ts` for rankings/allocation and candidate metrics, and `reports.ts` for dashboard, attendance lists, and profile/event reports. Tests live in `tests/`.

| Page | Responsibility |
| --- | --- |
| `/` | Dashboard with volunteer/event counts, day/month duty totals, top monthly volunteers, recent submissions, and event/daily summaries. |
| `/volunteers`, `/volunteers/[id]` | Register, search, edit, and deactivate profiles. Directory includes inactive and zero-duty volunteers. Profiles show filtered stats, event breakdown, attendance dates, and month-wise history. |
| `/events`, `/events/[id]` | Create, search, filter, and edit events. Details show unique participants, duty and payment totals, and daily attendance. |
| `/attendance` | Select an ongoing event and active volunteers and submit daily attendance in bulk. Candidate search shows duty context and existing attendance for that date. |
| `/attendance/records`, `/attendance/records/add` | Search/filter, correct, classify, or delete attendance. Add missed attendance for ongoing or completed events. |
| `/leaderboard`, `/allocation` | Monthly contribution ranks and advisory paid-duty priority, respectively. |

## Access and API contract

- `npm run dev` binds to `127.0.0.1`. Root `proxy.ts` guards app requests other than framework static/image paths and favicon. `http.ts` also calls `localAccess()` for management APIs. The guard requires development and a loopback URL, rejects cross-site requests and mismatched Host or forwarded Host, and requires a matching Origin for mutations. Proxy rejections return 404. Keep this app local and do not deploy, tunnel, reverse-proxy, or expose it. Administrator identity, sessions, and role authorization remain unimplemented. Volunteer profiles are managed records.
- Under `/api`, `volunteers` and `events` support collection GET/POST and detail GET/PATCH. Both offer detail `/stats`. Volunteer detail also offers `/months` and `/attendance`; event detail offers `/volunteers`. GET `/api/volunteers?attendanceDate=…` switches to attendance candidates. Manage volunteer/event lifecycle through status changes to preserve attendance references.
- `/api/attendance` supports GET/POST; `/api/attendance/:id` supports PATCH/DELETE; POST `/api/attendance/classification` classifies selected legacy rows. GET `/api/dashboard`, `/api/leaderboard`, and `/api/allocation` serve reports. Organizer and workspace prototype endpoints return 410 for GET/POST. The temporary `/api/dev/mongodb` ping exposes sanitized results only in development.
- Management responses use JSON with `Cache-Control: no-store`. Success is 200, or 201 for POST. Errors use `{ error, details? }`; preserve 409 duplicate/conflict handling and sanitized 503 database errors. Mutations with bodies require JSON and reject text over 500,000 characters. Paginated results use `{ items, total, page, limit }` with optional `units` or `month`; defaults are page 1 and limit 25, with limit capped at 100. Keep filters and stable sorting server-side. Search uses escaped case-insensitive substring matching.

## MongoDB and validation

| Collection | Stored data and constraints |
| --- | --- |
| `volunteers` | Name, MIS ID, contact/bKash strings, optional joining date, inline profile image, unit, and Active/Inactive status. Normalize assigned MIS IDs to uppercase and use null for pending IDs. A partial unique index covers string MIS IDs. The server validates optional PNG/JPEG/WebP images and caps decoded bytes at 300 KiB. |
| `events` | Name, description, location, optional start/end dates, Ongoing/Completed/Inactive status, and current `paymentType`. New and edited events require `paid` or `unpaid`. Legacy missing/null values appear as Unclassified. |
| `attendance` (singular) | One duty per volunteer per day across all events and payment types. `volunteerId` and `eventId` reference parent ObjectIds. Stores `attendanceDate`, payment snapshot, and optional embedded `paymentHistory`. The unique index is `{ volunteerId: 1, attendanceDate: 1 }`. |

- MongoDB stores ObjectIds and BSON creation/update timestamps. JSON exposes them as strings. Calendar fields are date-only strings. Use server validation for trimmed and bounded inputs, enum values, real calendar dates, and 24-hex IDs. Client form checks complement server validation.
- Multi-location events add optional `multipleLocations` and `locations: [{ id, name, retiredOn? }]`. Location IDs are server-generated hex strings. Enabling the mode requires two active locations and unique trimmed names (case-insensitive). Saved locations can be retired and remain in the event when omitted from an edit or when switching back to single-location mode.
- First management access initializes strict validators and indexes idempotently. The DB role needs collection creation, `collMod`, and index privileges. Attendance writes need a transaction-capable deployment. Existing duplicates can block index creation; resolve data deliberately with authorization. Preserve collection names, indexes, joins, and legacy missing/null payment fields. Retired prototype file storage has no automatic migration.
- Keep `MONGODB_URI` and `MONGODB_DB` in the server environment, typically `.env.local`. Avoid printing or committing credentials, raw driver errors, contact/bKash details, photos, and real attendance data. Never expose credentials via `NEXT_PUBLIC_*`. Use synthetic data and disposable databases for development checks. Keep production databases outside agent validation and avoid destructive data operations without explicit authorization.

## Business rules

- Use Asia/Dhaka for the current day and month. Store attendance as `YYYY-MM-DD`, use `YYYY-MM` month filters, and start weeks on Monday. Reject future attendance and enforce optional event bounds. Event edits cannot move bounds past existing attendance.
- Attendance is the source of all duty counts. Submit 1–1,000 unique volunteers per batch in a single transaction. Normal entry requires ongoing events and active volunteers; missed entry also accepts completed events. Corrections may retain an existing inactive volunteer; changing volunteers requires an active replacement. Preserve conflict details and whole-batch rollback. Internal `_attendanceLock` writes coordinate with concurrent status/date edits and stay out of API responses.
- Each new multi-location batch requires one active event location within the event's attendance date bounds. Retired locations reject new assignments, including backdated entry. Corrections may retain the same volunteer's historical assignment through the retirement date. Attendance adds optional `locationId` and `locationName` (the recorded name), while day uniqueness, payment, and calculations continue to use the parent event. GET `/api/events/:id/location-attendance?date=YYYY-MM-DD` returns the daily groups, rosters, and total, including any historical unassigned attendance.
- New attendance snapshots the event payment type in the transaction. The UI sends the expected type so the server can catch stale selections. The missed-entry UI allows a confirmed override. Event type edits leave existing snapshots intact. Date-only corrections preserve the snapshot. An event change requires an explicit classification choice. Confirmed classification changes append old/new type, timestamp, and reason to `paymentHistory`.
- Unclassified attendance counts toward total duty days. To classify legacy rows, filter Attendance Records to Unclassified, select and review records, choose a type, supply a reason, and confirm. The transaction fails as a whole if any selected row is missing or already classified. Never infer historical classifications from current event settings.
- The monthly leaderboard derives eligibility from matching attendance. It excludes zero counts before ranking and pagination. Default order is duty days descending, distinct events ascending, then name and ID ascending. Equal counts on both metrics share a competition rank (1, 2, 2, 4). Unit, payment, and event filters define the cohort; name/MIS search and alternate sorting preserve assigned ranks. Deleting the last matching record removes eligibility.
- Payment/event filters use snapshots and expose an unfiltered `overallMonthlyDutyDays` for comparison. Paid, unpaid, and unclassified days sum to total days. A single event can count in both distinct paid and unpaid event sets when snapshots differ. Live month requests omit a fixed month so the server derives it in Dhaka. History remains queryable with no reset job.
- Allocation includes all active volunteers, including zero-duty profiles. Default advisory order is paid days ascending, unpaid days descending, total days ascending, then name and ID ascending. Preserve the Zero Duty filter and unclassified warnings. Automatic assignment, actual payments, and honorarium calculations are unimplemented. Classification history has no identified actor; a general administrator audit trail is also unimplemented.

## UI and data fetching

- Reuse `Shell`, `Heading`, `Panel`, `Table`, `Pager`, `Field`, `Modal`, `Alert`, loading/empty states, and status/payment badges from `ui.tsx`. Follow the existing responsive layout, global styles, and Geist typography. Use shared volunteer/event pickers, editors, date filters, month controls, and `DateInput`. Preserve inline errors and selection state on failed submissions. Use `notify` and `confirmDestructive` for existing toast and confirmation behavior.
- Use `displayDate` for date-only values (UTC formatting avoids calendar shifts), and Dhaka formatting for timestamp displays where used. Keep date-only values separate from BSON timestamps.
- Screens use local React state and shared `api()`, `useResource()`, and `useDebounce()`. Reads use `no-store`, abort obsolete requests, and debounce searches. Successful mutations invalidate resources through a same-window event, BroadcastChannel, and a storage marker. Local storage holds the change signal only. There is no focus refresh or polling, so an idle screen can show stale data across date rollover until a refresh or invalidation.
- Keep pagination and aggregation in MongoDB, use existing indexes, and reuse candidate/report pipelines. Monthly totals are computed from attendance on demand. Large substring searches and aggregates can become expensive. Avoid unbounded client-side fetching, persistent caches of private records, and stored duty counters.

## Commands and change checklist

| Command | Use |
| --- | --- |
| `npm install`, `npm run dev` | Install declared dependencies when needed and serve on loopback. Use Node 22.18+ for the native TypeScript test loader. |
| `npm test` | Node test runner for unit tests; DB integration cases are opt-in. |
| `npm run test:integration` | MongoDB integration tests. The script uses POSIX environment syntax. On Windows, set `$env:VOLUNTRACK_INTEGRATION = '1'` in PowerShell, run `node --test tests/*.integration.test.mjs`, then clear the variable. The suites use the configured MongoDB URI and create and drop unique `voluntrack_test_*` databases. Verify the URI points to a development/test deployment before running. |
| `npm run lint`, `npx tsc --noEmit` | ESLint and TypeScript checks. |
| `npm run format:check`, `npm run format` | Prettier checks and repo-wide formatting. Prefer targeted formatting for scoped edits. |
| `npm run build`, `npm start` | Build and production-mode start. Google font loading requires network access for the build. The local access guard blocks the management workspace in production mode. |

1. Start with this map and inspect the affected route, shared helpers, and nearest tests. Use targeted searches and avoid repeating whole-repo exploration.
2. Keep changes scoped. Preserve existing behavior, business rules, DB compatibility, API contracts, and UI conventions. Reuse components, utilities, and dependencies. Avoid unrelated refactors, dependency installs, and config changes.
3. Validate affected functionality through its normal entry point. Run relevant lint, type, unit, integration, or build checks as appropriate. For attendance/reporting changes, check conflicts, rollback, legacy classification, history, and date/month boundaries where affected. Report any checks that could not run.
4. Update this guide with significant architecture or business-rule changes. Describe verified behavior and label planned or incomplete capabilities explicitly.
