# Backend contract questions

The backend in `../backend` now implements the REST contract in `CONTRACT.md`
(answers to questions 1–4, 6, 8, 10 are as implemented there). Questions still
needing a team decision:

- Q5 spot inventory / reservation / session / payment endpoints (still out of scope).
- Q7 `PATCH /auth/me` is implemented for name, licensePlate, carModel; confirm that's the intended permission set.
- Q9 the source dropdown (Manual/Simulated) is ignored by the backend, which always stores operator reports as manual — decide whether to hide the dropdown or support simulated reports.
- Operator history scope: own reports plus assigned zones (admins all) — confirm.

Original question list (kept for reference):

1. What are the canonical API base path, endpoint paths, and HTTP methods for
   login, logout, signup, current user, zone list/detail, operator report
   submission, and report history?
2. Does authentication use an HttpOnly cookie? The client prefers credentials
   cookies and only falls back to a bearer token in `sessionStorage` when the
   login response explicitly returns a token.
3. What are the exact response envelopes and field names for user/role,
   zones, report verdict/reason, pagination, and server time? Current adapter
   guards expect the sample shapes in `CONTRACT.md`.
4. Does the zones endpoint include a source (`manual`, `simulated`, or live),
   a freshness threshold, observation timestamp, and server `now`? The
   configured `VITE_FRESHNESS_THRESHOLD_MIN` is only used when the API omits
   its threshold.
5. Are spot inventory, reservation, current session, and payment endpoints
   planned? These screens/routes are disabled by default because no such
   endpoints are documented. Set `VITE_FEATURE_RESERVATION=true` only after
   implementing and confirming the provisional reservation endpoints.
6. What pagination and filter parameter names and response shape does operator
   report history use?
7. Is `PATCH /auth/me` the supported method and route for saving profile
   changes, and which profile fields may drivers update?
8. Does the API return a server `now` timestamp? If it relies on the HTTP
   `Date` header, will that header be exposed through CORS to browser clients?
9. Which exact source values indicate manual or simulated data, and should
   those snapshots include a server-provided freshness threshold?
10. Which validation-error envelope and field-name convention should the
    frontend map to login, signup, profile, and operator-report inputs?

Until confirmed, endpoint and payload assumptions are isolated in
`src/services/apiAdapter.ts`; update that one adapter when the backend contract
is finalized.
