# VolunTrack

A local-only administrative workspace for volunteer profiles, long-running events, daily attendance, monthly contribution reporting, and advisory duty allocation. Volunteer records are not user accounts. There is no login or self-registration workflow in this phase.

## Run locally

```bash
npm install
npm run dev
```

Open http://127.0.0.1:3000 or http://localhost:3000. `npm run dev` binds to loopback. Restart any older development process to apply that binding. Keep the existing `MONGODB_URI` and `MONGODB_DB=voluntrack` in `.env.local`; never use `NEXT_PUBLIC_` for database credentials.

`proxy.ts` and the shared API boundary restrict access to development and local hosts, reject cross-site writes, and return 404 outside development. These are development restrictions, **not authentication**. Do not deploy, tunnel, reverse-proxy, or share this server until administrator identity and authorization are implemented.

## Management modules

| Route                     | Purpose                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `/`                       | Aggregate dashboard; top eligible volunteers this month; recent attendance                      |
| `/volunteers`             | All registered profiles, including zero-duty and inactive volunteers                            |
| `/volunteers/[id]`        | Profile, current-month summary, permanent month-wise history, event breakdown, attendance dates |
| `/events`                 | Event records, status, explicit Paid/Unpaid classification and filters                          |
| `/events/[id]`            | Event statistics, unique participants, historical payment totals, daily lists                   |
| `/attendance`             | Searchable ongoing-event selection and atomic bulk attendance                                   |
| `/attendance/records`     | Search/filter, corrections, deletion confirmation, explicit historical classification           |
| `/attendance/records/add` | Missed attendance for ongoing or completed events                                               |
| `/leaderboard`            | Eligible monthly rankings; live current month by default                                        |
| `/allocation`             | All active volunteers, including zero duties; paid allocation priority                          |

Register volunteers manually. MIS IDs are normalized to uppercase and unique when assigned; pending IDs are stored as `null`. Contact and bKash numbers remain strings. Photos are optional PNG/JPEG/WebP raster data capped at 300 KB; no third-party image host receives private data. Deactivate profiles or events instead of deleting them. There are no profile/event deletion endpoints.

An event may span any number of dates. Attendance is a separate record for each volunteer and calendar day. Dates use `YYYY-MM-DD` in Asia/Dhaka; weeks start Monday. One volunteer can attend only one event per date, across paid and unpaid events. No future attendance is accepted. Optional event date bounds are enforced; event edits cannot exclude existing attendance.

Normal attendance entry requires ongoing events and active volunteers. Missed attendance can use completed events. Existing records on inactive profiles remain available and can be corrected without adding a new duty count. A correction changing to a different volunteer requires that volunteer to be active.

## Monthly leaderboard and allocation

Only volunteers with at least one matching attendance record in the selected month are eligible. MongoDB excludes zero counts **before ranking and pagination**. Registration and any non-attendance activity do not count as duties. Deleting the last monthly record removes eligibility automatically.

Default display sort:

```js
{ totalDutyDays: -1, totalDistinctEvents: 1, fullName: 1, volunteerId: 1 }
```

Equal duty and distinct-event counts share a competition rank (for example 1, 2, 2, 4). Names and internal IDs make display deterministic. Alternate sorts change display order; the Rank column remains the default contribution rank. Searching a name preserves its rank in the selected cohort.

Payment/event filters count matching attendance snapshots, and show `overallMonthlyDutyDays` separately for all events/payment types. Payment-filtered leaderboards exclude people with no matching records. All paid, unpaid, and unclassified days sum to the total. Distinct paid/unpaid event counts are computed from the applicable attendance snapshots, so an event whose classification changed can appear in both categories across different dates.

Duty Allocation includes every active volunteer. Its default advisory order is:

```js
{ paidDutyDays: 1, unpaidDutyDays: -1, totalDutyDays: 1, fullName: 1, volunteerId: 1 }
```

Zero Duty is a separate filter. Unclassified-record indicators warn that paid/unpaid opportunities may be incomplete. There is no automatic allocation, exclusion, penalty, or payment processing.

The live-current-month option sends no fixed month, so each request derives the month in Asia/Dhaka. At month rollover, zero attendance naturally produces an empty leaderboard. Historical months remain available; no monthly reset or deletion job exists. Successful mutations broadcast invalidation in the same window and through BroadcastChannel/storage events to other tabs. Reads use `no-store`, refresh on focus, and poll every 30 seconds (including across midnight/month changes).

## Payment classification and existing records

New events and event edits require an explicit `paymentType: "paid" | "unpaid"`. Legacy events missing that field remain **Unclassified**; no type is inferred or assigned silently. Classify them through Events → Edit before recording new attendance.

Each new attendance record snapshots the selected event's payment type in the same transaction. Backdated entry permits an explicit confirmed historical override. Changing an event's current type never updates old snapshots.

Existing attendance without a snapshot stays Unclassified and remains included in total duties and permanent history. Safe migration workflow:

1. Open Attendance Records and filter **Unclassified only**.
2. Select specific records and choose **Classify selected historical records**.
3. Review the volunteers, dates, and events; choose Paid or Unpaid and enter the reason/evidence.
4. Confirm. One transaction classifies all selected records or none. If a record was removed or already classified, the operation fails for review instead of overwriting it.

The correction dialog also supports explicitly confirmed snapshot corrections. Changing a record's event requires a deliberate classification choice. Date-only corrections retain the existing snapshot. Classification changes append a `paymentHistory` entry with old/new type, timestamp, and reason. There is no identified actor until authentication is implemented. No actual payments or honorarium amounts are stored or calculated.

## MongoDB architecture

The existing `lib/mongodb.ts` remains server-only, lazily connected, pooled, hot-reload safe, and retryable after failed initial connections. Credentials and raw driver errors are never returned to clients.

The actual existing collections are **`volunteers`, `events`, and `attendance` (singular)**. The implementation deliberately retains that existing attendance collection rather than introducing a separate `attendances` collection or moving records. No existing data is reset, dropped, duplicated, or automatically reclassified. The earlier prototype's `.data` files remain untouched and are no longer used; no automatic migration from that incompatible sample schema is performed.

Collection validators and indexes are initialized idempotently by `lib/management/database.ts`. Payment fields allow missing/null values for legacy compatibility; application validation requires classification for new writes. The database account needs collection/index and validator management privileges. Initialization fails safely if legacy data prevents a required unique index; fix that data deliberately rather than deleting it automatically.

Important indexes:

- Volunteers: unique partial `{ misId: 1 }` for assigned string IDs; name, contact, status/unit filters.
- Events: `{ status: 1, name: 1 }`; `{ paymentType: 1, status: 1, name: 1 }`.
- Attendance: unique `{ volunteerId: 1, attendanceDate: 1 }` (preserved).
- Attendance: event/date/volunteer, calendar, and recent-created indexes.
- Attendance: `{ attendanceDate: 1, paymentType: 1, volunteerId: 1, eventId: 1 }` for monthly payment reports.

Bulk attendance uses a MongoDB transaction (1–1,000 volunteers), with complete server-side validation and explicit conflict details. An internal `_attendanceLock` write token coordinates attendance with concurrent volunteer/event edits; it is not a duty counter and is omitted from responses. Attendance is the sole source of truth. No volunteer duty counters are stored or incremented.

## Code map and APIs

- `lib/management/domain.ts`: calendar rules, input validation, local-request checks.
- `database.ts`: schemas/indexes; `records.ts`: volunteer/event CRUD.
- `attendance.ts`: atomic submission/correction/removal and historical classification.
- `monthly.ts`: monthly aggregates, ranking, allocation, autocomplete context.
- `reports.ts`: profile, event, history, and dashboard aggregates.
- `http.ts`: centralized development guard and sanitized API errors; future administrator authorization belongs here.
- `components/management/`: reusable UI, pickers, editors, directories, profiles, reports.
- `app/api/[...management]/route.ts`: shared REST dispatch within the existing App Router structure.

REST endpoints include the volunteer/event GET, POST, PATCH and detail/statistics endpoints; volunteer `/months` and `/attendance`; event `/volunteers`; `/api/attendance` GET/POST and `/:id` PATCH/DELETE; `/api/attendance/classification` POST; `/api/leaderboard`; `/api/allocation`; `/api/dashboard`. Volunteer searches with `attendanceDate` and optional `eventId` return contextual monthly totals and existing-date conflicts. Paginated endpoints accept `page` and `limit` (1–100). Errors use 400/403/404/409/413/415/503 as applicable.

The temporary `/api/dev/mongodb` route still provides a sanitized ping in development and returns 404 otherwise. Remove `app/api/dev/mongodb/route.ts` after diagnostics if no longer needed.

## Verification

```bash
npm test
npx tsc --noEmit
npm run test:integration
npm run build
```

Unit tests never read Atlas credentials. Integration tests load the existing server environment, create uniquely named disposable `voluntrack_test_*` databases, use only synthetic records, and remove only those databases afterward. They never reset the configured application database. They cover atomic batches, 50-volunteer submissions, concurrency, unique IDs/dates, monthly eligibility, snapshot invariance, explicit classification, ranking ties, allocation, filtering, corrections/deletions, and December/January history.

Node 22.18+ is required for native TypeScript unit tests. The existing Google font build configuration requires network access. Build success does not authorize deployment; production access remains disabled.

## Remaining limits

No authentication, public sharing, volunteer accounts, financial processing, or automatic assignment is implemented. Header checks cannot replace identity or a loopback-only server. Monthly calculations query attendance dynamically; large-scale fuzzy substring search may eventually benefit from Atlas Search. Profile pictures are small inline raster images rather than an object-storage upload service. Historical payment classification requires management review and cannot be inferred reliably from an event's current type. Only classification changes currently have embedded history; a general immutable administrator audit trail belongs to the access-control phase.
