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

## API docs and backend

The backend lives in `../backend` (no OpenAPI document yet; endpoints are
listed in its README). Endpoint paths and payloads are isolated in
`src/services/apiAdapter.ts`. Remaining questions are in
[OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md). In real mode the mock demo operator
login does not exist; use `npm run seed:demo` in the backend and a seeded
account such as `somchai.boo@muic-parking.mock` / `demo-pass-123`, or sign up.
