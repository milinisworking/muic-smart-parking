# Frontend integration assumptions

- The backend in `../backend` implements `CONTRACT.md` (no OpenAPI document).
  Endpoint names and payload shapes are kept in `src/services/apiAdapter.ts`.
- The API uses an HttpOnly credential cookie when available. If login or signup
  returns a token instead, the client stores it in `sessionStorage` and sends it
  as a bearer token.
- The server-provided role is authoritative. The mock adapter simulates a
  server response and assigns the operator role when the email local-part
  contains `operator`; other mock logins and signups are drivers.
- The API provides zone status decided by the database (`availabilityStatus`); the
  client shows it as-is. The client freshness rule and the environment threshold
  are only fallbacks for mock mode.
- Spot inventory, sessions and the demo payment confirmation are served by the
  backend; the database is the source of truth, nothing is kept in browser storage
  outside mock mode.
- Mock mode only exists for frontend development. Its browser-local data does
  not represent real users, parking availability, or payments.
