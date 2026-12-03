# Parkly · MAHIDOL PARKING frontend

```bash
cd frontend
npm install
npm run type-check
npm run lint
npm test
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app is designed as a
390px-wide phone screen, centered on a gray background on desktop.

## API configuration

Copy `.env.example` to `.env`. It uses the backend in `../backend` by default
(`VITE_USE_MOCK=false`, `VITE_API_BASE_URL=http://localhost:8000/api`; see the
backend README to run it). Set `VITE_USE_MOCK=true` for the browser-only mock. The backend implements the
contract in [CONTRACT.md](./CONTRACT.md).

```bash
cp .env.example .env
```

The environment variables are:

| Variable | Purpose | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Backend API base URL | `http://localhost:8000/api` |
| `VITE_USE_MOCK` | Use browser-only development fixtures | `false` |
| `VITE_FRESHNESS_THRESHOLD_MIN` | Fallback freshness threshold when the API omits one | `10` |

For staging, set `VITE_API_BASE_URL` to the staging API root and keep
`VITE_USE_MOCK=false`. The API must allow credentialed requests from this
frontend origin when using HttpOnly cookies.

## Mock mode

Set `VITE_USE_MOCK=true` in `.env` to run without a backend. Mock users, zones,
and operator reports are local browser fixtures; they are not real accounts or
parking data. In mock mode, other valid email addresses use the driver role.
Mock signup creates a local simulated driver account. The dedicated demo
operator login is `operator1@gmail.com` with password `123456789`; only that
exact email/password pair receives the operator role. These demo credentials
are checked only by frontend mock code and are not secure authentication.
No real authentication, reservation, or payment is performed.

Mock mode imitates the spot, session and payment endpoints in browser storage so the
screens can be tried without a backend. In mock mode, spots nobody has reported follow
a simulated always-current baseline. Like the real backend with `npm run seed:spots:watch`
running, a simulated sensor keeps every spot's latest state current, so mock data never goes
stale (demonstrate Stale with the real API). Zone totals are derived from the spots exactly as
the database does; with the real API every spot comes from database spot reports. Screens
refresh every 10 s, immediately when the window regains focus, and (mock mode) immediately
when another tab changes the demo data.
The payment screen uses a fixed image at `public/payment-qr.png`. Payment confirmation
is a manual demo declaration and never verifies a bank transfer or an amount.

The demo spot map follows the database spot codes: Adithayathon levels `L1-L3`
have 50 spaces each (`L1-001` through `L3-050`), while Physics rows `A-C` have
30 spaces each (`A-01` through `C-30`). Each map page shows 10 mock spaces,
five on either side of the lane. Pillar numbers advance by pair with each group
(1/2, 3/4, and so on), padded to match the spot-code width. The operator can
report a building, floor or row, spot number, and whether that spot is
available. With the real API these reports are stored in PostgreSQL
(`POST /operator/spot-reports`); drivers see them on the spot map, which polls
every 10 seconds while visible. An Available report for a spot in use closes that
driver's session (the operator confirms the car has left).

## API docs and backend

The backend lives in `../backend` (no OpenAPI document yet; endpoints are
listed in its README). Endpoint paths and payloads are isolated in
`src/services/apiAdapter.ts`. Remaining questions are in
[OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md). In real mode the mock demo operator
login does not exist; use `npm run seed:demo` in the backend and a seeded
account such as `somchai.boo@muic-parking.mock` / `demo-pass-123`, or sign up.

See [WORKFLOW.md](./WORKFLOW.md) for the screen-by-screen driver and operator
flows, navigation, and backend behavior.
