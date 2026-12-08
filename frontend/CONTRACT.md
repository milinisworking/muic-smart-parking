# Frontend API contract

> **Implemented by `backend/`** (see `backend/README.md`) and smoke-tested with
> this frontend. Remaining team-level decisions are tracked in `PLAN.md` and
> `OPEN_QUESTIONS.md`. Endpoint paths and response-envelope assumptions are
> centralized in `src/services/apiAdapter.ts`.
>
> Backend behaviour worth knowing:
> - Login/signup set an HttpOnly cookie (`parkly_session`) **and** return the same JWT as `token`.
>   The client keeps `token` per browser tab and sends it as `Authorization: Bearer`, which the API
>   prefers over the cookie, so several accounts can be logged in at once in different tabs.
> - Zone totals are **derived from per-spot reports** (`zone_spot_availability()` in
>   `database/04_spots_sessions.sql`). `available` counts only fresh AVAILABLE spots that no
>   session holds. `availabilityStatus` (AVAILABLE, LIMITED, FULL, STALE, UNKNOWN) is decided by
>   the database and the frontend displays it as-is; STALE/UNKNOWN are never shown as Full.
> - Operator spot reports and the zone-count reports both return `201 { report }` for accepted
>   **and** rejected reports; the verdict is decided by the database.
> - Report history returns own reports plus reports for assigned zones (admins: all).
> - Session endpoints act only on the logged-in driver's own session.
> - Every endpoint except login/signup/logout/health requires a logged-in user.

Base URL: `VITE_API_BASE_URL` (example: `http://localhost:8000/api`).
Requests and responses use JSON. The client sends credentialed requests. When
login/signup returns `token`, the client stores it in `sessionStorage` (one per
tab) and sends it as a bearer token; the API uses the bearer token before the
shared cookie. Without a bearer token (a fresh tab) the cookie is used.

## Authentication

### `POST /auth/login`

Request:

```json
{ "email": "driver@example.test", "password": "<user-entered-password>" }
```

Response:

```json
{
  "user": {
    "id": "user-123",
    "email": "driver@example.test",
    "name": "Example Driver",
    "role": "driver",
    "licensePlate": "ABC 123",
    "carModel": "Example vehicle"
  },
  "token": "<jwt>"
}
```

The role must be either `driver` or `operator` and comes from the API response.
`token` is the same JWT as the cookie; the client keeps it per tab (see above).

### `POST /auth/signup`

Request: `{ "email": "...", "password": "...", "name": "...", "licensePlate": "...", "carModel": "..." }`.
The optional vehicle fields may be omitted. The response has the same shape as
login.

### `GET /auth/me`

Returns either the user object directly or `{ "user": <user> }`; the API returns
`{ "user": <user>, "token": "<jwt>" }`. The client keeps `token` for the tab, so a tab opened
after login (identified by the shared cookie at first) stays that user even if another tab
later logs in as someone else. A 401 means there is no valid current session.

### `PATCH /auth/me`

Request: `{ "name": "...", "licensePlate": "...", "carModel": "..." }`.
Returns either the updated user directly or `{ "user": <user> }`. This method,
route, and field permissions are assumptions that require backend confirmation.

### `POST /auth/logout`

Invalidates the current cookie/token session. The response body is ignored.

## Zone availability

### `GET /zones`

Response:

```json
{
  "zones": [
    {
      "id": "1",
      "name": "Aditayathorn Building Car Park",
      "capacity": 150,
      "available": 4,
      "parked": 122,
      "observedAt": "2026-11-28T03:00:00.000Z",
      "source": "simulated",
      "code": "ADT",
      "availabilityStatus": "LIMITED",
      "freshness": "FRESH",
      "occupied": 120,
      "inSession": 2,
      "stale": 0,
      "unknown": 24
    }
  ],
  "now": "2026-11-28T03:02:00.000Z",
  "freshnessThresholdMinutes": 10
}
```

`now` and `freshnessThresholdMinutes` may be `null`; the HTTP `Date` header is
used when `now` is absent, and `VITE_FRESHNESS_THRESHOLD_MIN` is used when the
server omits its threshold. If neither server time source is available, the
client clock is the fallback. `observedAt` is the newest spot observation in the zone and may be `null`
(no spot report yet). When `availabilityStatus` is present the client uses it and
does not recompute freshness; the client rule is only a mock-mode fallback. `source` is displayed as `SIMULATION` only when it is `manual` or
`simulated`.
`parked` is the count of spots whose latest known report is Occupied, plus spots
currently held by an active session. It includes stale reports as a last-known
count and does not count spots with no report; the UI presents it in muted gray
when the zone status is Stale or Unknown.

### `GET /zones/{id}`

Returns `{ "zone": <zone>, "now": "...", "freshnessThresholdMinutes": 10 }`.
The `now` and threshold properties are optional; zone fields match the list
response.

## Zone-count operator reports (older rules; not used by the current UI)

### `POST /operator/reports`

Request:

```json
{
  "zoneId": "zone-123",
  "available": 4,
  "observedAt": "2026-11-28T03:00:00.000Z",
  "source": "manual"
}
```

Response is either the report directly or `{ "report": <report> }`:

```json
{
  "id": "report-123",
  "zoneId": "zone-123",
  "value": 4,
  "observedAt": "2026-11-28T03:00:00.000Z",
  "source": "manual",
  "verdict": "Accepted",
  "reasonCode": "ACCEPTED",
  "reason": "Availability report accepted",
  "createdAt": "2026-11-28T03:01:00.000Z"
}
```

`verdict` must be exactly `Accepted` or `Rejected`; the frontend displays the
server verdict, reason code, and reason. Client-side range checks are hints
only; the server decides acceptance.

### `GET /operator/reports`

Query parameters: `page`, `pageSize`, optional `zoneId`, and optional `status`
(`accepted` or `rejected`).

Response:

```json
{
  "reports": [],
  "page": 1,
  "pageSize": 10,
  "total": 0
}
```

The frontend uses these fields for pagination and filter state.

## Spot inventory (driver map)

### `GET /zones/{id}/spots`

Any logged-in user. Polled every 10 s while the spot map is visible.

```json
{
  "zoneId": "2",
  "spots": [
    { "id": "A-07", "section": "A", "number": 7, "status": "available",
      "observedAt": "2026-11-28T03:00:00.000Z", "heldByYou": false }
  ],
  "now": "2026-11-28T03:02:00.000Z",
  "freshnessThresholdMinutes": 10
}
```

`status` is one of `available`, `occupied`, `in_session` (a driver's session holds it,
wins over any report), `stale` (latest information older than 10 min) or `unknown` (no
information). A spot whose session just finished (driver paid, or operator released it) is
`available` immediately. Only `available` can be chosen. `heldByYou` is true only for the caller's own
session; other drivers are never identified. 404 for an unknown zone. The map shows an
`in_session` spot as "Reserved" when `heldByYou` is true and as "Occupied" otherwise.

## Operator spot reports

### `GET /operator/spot-reports/permissions`

Operator/admin only. Returns the active zone IDs the authenticated operator may report for:
`{ "zoneIds": ["1"] }`. Admins receive all active zone IDs. The UI uses this list to give
immediate feedback when an operator selects a building outside their assignment; the database
remains authoritative when a report is submitted.

### `POST /operator/spot-reports`

Operator/admin only (drivers 403, before anything is stored).

```json
{ "zoneId": "1", "sectionId": "L2", "spotNumber": 14, "available": true,
  "observedAt": "2026-11-28T03:00:00.000Z" }
```

`observedAt` is optional; when omitted the server uses the moment it receives the report
(the UI omits it unless the operator types an earlier time). The spot must belong to the
zone and section, otherwise 422 with `fields.spotNumber`; unknown zone 404.

Response `201 { "report": … }`:

```json
{
  "id": "31", "zoneId": "1", "sectionId": "L2", "spotNumber": 14, "spotId": "L2-014",
  "available": true, "observedAt": "2026-11-28T03:00:00.000Z", "source": "manual",
  "verdict": "Accepted", "reasonCode": "ACCEPTED", "reason": "Spot report accepted",
  "createdAt": "2026-11-28T03:00:20.000Z", "releasedSessionId": null
}
```

Rejected reasons (still stored for audit): `REJECTED_UNAUTHORISED` (operator not assigned to
the zone, inactive), `REJECTED_FUTURE_TIMESTAMP` (more than 2 min ahead),
`REJECTED_OUT_OF_ORDER` (not newer than the latest accepted report for that spot).
An accepted **Available** report observed after a session started closes that session as
operator-released; `releasedSessionId` is then set.

### `GET /operator/spot-reports`

Query: `page`, `pageSize` (≤ 100), optional `zoneId`, optional `status`
(`accepted`/`rejected`). Response `{ "reports": [], "page": 1, "pageSize": 10, "total": 0 }`.
Lists only reports typed in by operators; simulated sensor reports (`npm run seed:spots`,
`seed:spots:watch`) count for availability but are not part of the log.

## Parking sessions (driver only; operators get 403)

Session object:

```json
{
  "id": "5", "zoneId": "2", "zoneName": "Faculty of Science (Physics) Open Lot",
  "spotId": "A-07", "section": "A", "status": "active",
  "startedAt": "2026-11-28T03:00:00.000Z", "stoppedAt": null, "feeBaht": null,
  "completedAt": null, "completion": null, "paymentDeclaredAt": null
}
```

`status`: `active` → `payment_pending` (after Stop; `feeBaht` fixed: ฿0 for the first 5 minutes,
then ฿20 per started hour from the start, so 5:01 → ฿20 and 1:00:01 → ฿40; a ฿0 session is still
stopped and confirmed the same way) → `completed`. `completion`: `driver_self_confirmed` or `operator_released`.
`paymentDeclaredAt` records a manual demo declaration only — never a verified payment.

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/sessions/current` | 200 `{ "session": <session> | null }` | – |
| POST | `/sessions` body `{ "zoneId": "2", "spotId": "A-07" }` | 201 `{ "session" }` | 409 `SPOT_UNAVAILABLE` (not a fresh available spot), 409 `SPOT_TAKEN` (another session holds it), 409 `SESSION_EXISTS` (caller already has an unfinished session), 404 `SPOT_NOT_FOUND`, 422 |
| POST | `/sessions/current/stop` | 200 `{ "session" }` (`payment_pending`; repeating it is harmless) | 404 `NO_ACTIVE_SESSION` |
| POST | `/sessions/current/confirm-payment` | 200 `{ "session" }` (`completed`, used for the receipt) | 409 `SESSION_NOT_STOPPED`, 404 `NO_ACTIVE_SESSION` |

Concurrency: both "one unfinished session per driver" and "one per spot" are enforced by
the database (row lock + partial unique indexes), so two simultaneous requests for the same
spot produce exactly one 201 and one 409. A session never ends because a browser closes or
time passes; only driver confirmation or an operator Available report ends it.

## Error response

The client normalizes a response with this shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The submitted report is invalid",
    "fields": { "available": "Must not exceed capacity" }
  }
}
```

Top-level `code`, `message`, and `fields` are also accepted. Field values must
be strings. The API should return 401 for unauthenticated requests, 403 for
forbidden actions, 409 for conflicts, 422 for validation errors, and 5xx for
server failures. These status-code conventions are provisional.

## Not included

No real payment provider, bank-transfer verification, QR generation with an amount, or
sensor feed. `POST/GET /operator/reports` (zone-wide counts) still exist for the older
zone-count rules, but the current UI does not use them and they do not affect the zone
totals shown to drivers.
