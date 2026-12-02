# Provisional frontend API contract

> **Implemented by `backend/`** (see `backend/README.md`) and smoke-tested with
> this frontend. Remaining team-level decisions are tracked in `PLAN.md` and
> `OPEN_QUESTIONS.md`. Endpoint paths and response-envelope assumptions are
> centralized in `src/services/apiAdapter.ts`.
>
> Backend behaviour worth knowing:
> - Authentication is an HttpOnly cookie (`parkly_session`); login/signup do not return `token`.
> - A zone with no accepted report returns `available: 0` and `observedAt: null` (shown as Unknown). Zones also carry additive `code`, `freshness`, `availabilityStatus`.
> - `POST /operator/reports` returns `201 { report }` for both accepted and rejected reports; the verdict is decided by the database. Operator reports are always stored with source `manual` (the `source` field is ignored).
> - `GET /operator/reports` returns own reports plus reports for assigned zones (admins: all).
> - `GET /zones` requires a logged-in user.

Base URL: `VITE_API_BASE_URL` (example: `http://localhost:8000/api`).
Requests and responses use JSON. The client sends credentialed requests and
prefers an HttpOnly session cookie. If login/signup returns `token`, the client
uses a bearer token in `sessionStorage`.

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
  }
}
```

The role must be either `driver` or `operator` and comes from the API response.
An optional `token` string is accepted for bearer-token deployments.

### `POST /auth/signup`

Request: `{ "email": "...", "password": "...", "name": "...", "licensePlate": "...", "carModel": "..." }`.
The optional vehicle fields may be omitted. The response has the same shape as
login.

### `GET /auth/me`

Returns either the user object directly or `{ "user": <user> }`. A 401 means
there is no valid current session.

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
      "id": "zone-123",
      "name": "Example Parking",
      "capacity": 150,
      "available": 4,
      "observedAt": "2026-11-28T03:00:00.000Z",
      "source": "manual"
    }
  ],
  "now": "2026-11-28T03:02:00.000Z",
  "freshnessThresholdMinutes": 10
}
```

`now` and `freshnessThresholdMinutes` may be `null`; the HTTP `Date` header is
used when `now` is absent, and `VITE_FRESHNESS_THRESHOLD_MIN` is used when the
server omits its threshold. If neither server time source is available, the
client clock is the fallback. `observedAt` may be `null`, which yields
`Unknown`. `source` is displayed as `SIMULATION` only when it is `manual` or
`simulated`.

### `GET /zones/{id}`

Returns `{ "zone": <zone>, "now": "...", "freshnessThresholdMinutes": 10 }`.
The `now` and threshold properties are optional; zone fields match the list
response.

## Operator reports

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

## Not included in the documented API

No spot inventory, reservation, current-session, or payment endpoint is
currently implemented by this frontend contract. The related routes are
disabled by default and can only be enabled in mock mode.
