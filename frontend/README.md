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

Copy `.env.example` to `.env`. By default, mock mode is enabled because this
repository does not include a running backend. To connect a backend, set
`VITE_API_BASE_URL` and `VITE_USE_MOCK=false`. The backend must implement the
provisional contract in [CONTRACT.md](./CONTRACT.md); no API specification or
backend implementation is currently included in this repo.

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

## API docs and backend blockers

The backend directory currently contains no API implementation or OpenAPI
document. Endpoint paths and payloads are therefore provisional and isolated in
`src/services/apiAdapter.ts`. Review [OPEN_QUESTIONS.md](./OPEN_QUESTIONS.md)
and [CONTRACT.md](./CONTRACT.md) with the backend owner before connecting a
staging or production service.
