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

Copy `.env.example` to `.env`. Mock mode is enabled by default. To use the
backend in `../backend` (see its README), set `VITE_USE_MOCK=false` and
`VITE_API_BASE_URL=http://localhost:8000/api`. The backend implements the
contract in [CONTRACT.md](./CONTRACT.md).

```bash
cp .env.example .env
```

The environment variables are:

| Variable | Purpose | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Backend API base URL | `http://localhost:8000/api` |
| `VITE_USE_MOCK` | Use browser-only development fixtures | `true` |
| `VITE_FRESHNESS_THRESHOLD_MIN` | Fallback freshness threshold when the API omits one | `10` |
| `VITE_FEATURE_RESERVATION` | Reservation/session/payment feature switch | `false` |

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

Reservation/session/payment routes remain unavailable unless explicitly
enabled in mock mode; they are not part of the confirmed backend API contract.
Do not enable the feature for a real deployment until backend endpoints exist.
The payment screen uses a fixed image at `public/payment-qr.png`. Place the
approved QR image at that path; until then the page shows an image placeholder.
Payment confirmation is manual for the demo and does not verify a bank transfer.

The demo spot map follows the database spot codes: Adithayathon levels `L1-L3`
have 50 spaces each (`L1-001` through `L3-050`), while Physics rows `A-C` have
30 spaces each (`A-01` through `C-30`). Each map page shows 10 mock spaces,
five on either side of the lane. Pillar numbers advance by pair with each group
(1/2, 3/4, and so on), padded to match the spot-code width. The operator can
report a building, floor or row, spot number, and whether that spot is
available. These per-spot reports are saved in browser storage in mock mode
and affect the mock spot map. The current backend API only accepts zone-wide
availability counts, so it does not support per-spot reports yet. Without mock
mode, the form explains this and does not send an individual spot report to
the zone-total endpoint.

## API docs and backend

The backend lives in `../backend` (no OpenAPI document yet; endpoints are
listed in its README). Endpoint paths and payloads are isolated in
`src/services/apiAdapter.ts`. Remaining questions are in
[OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md). In real mode the mock demo operator
login does not exist; use `npm run seed:demo` in the backend and a seeded
account such as `somchai.boo@muic-parking.mock` / `demo-pass-123`, or sign up.

See [WORKFLOW.md](./WORKFLOW.md) for the screen-by-screen driver and operator
flows, navigation, and backend behavior needed before enabling mock-only
spot/session features with a real API.
