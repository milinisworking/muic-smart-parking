# Frontend integration assumptions

- No OpenAPI document or backend implementation is present in the repository.
  Until the backend owner confirms it, endpoint names and payload shapes in
  `src/services/apiAdapter.ts` follow the provisional examples in `CONTRACT.md`.
- The API uses an HttpOnly credential cookie when available. If login or signup
  returns a token instead, the client stores it in `sessionStorage` and sends it
  as a bearer token.
- The server-provided role is authoritative. The mock adapter simulates a
  server response and assigns the operator role when the email local-part
  contains `operator`; other mock logins and signups are drivers.
- The API provides zone availability snapshots. Freshness uses the snapshot
  observation timestamp and API server time (or the HTTP `Date` header). The
  environment freshness threshold is only a fallback.
- Reservation, current-session, spot inventory, and payment endpoints are not
  documented, so the associated routes are disabled by default and cannot be
  enabled outside mock mode.
- Mock mode only exists for frontend development. Its browser-local data does
  not represent real users, parking availability, or payments.
