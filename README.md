# MUIC Smart Parking Locator (Team T04)

The repository includes a Vue frontend for driver-facing parking availability
and operator reports, plus a PostgreSQL schema and data rules. The frontend is
configured for a backend API, but the backend implementation and API
specification are not yet present in this repository.

> In development, `VITE_USE_MOCK=true` uses browser fixtures. Mock data is not
> live parking information; the UI labels manual or simulated API snapshots.

## Team

| Member | Part |
|---|---|
| Milin Amornruttanadecha | Database (schema, data rules, mock data, DB tests) |
| Aleksei Petukhov | _to fill in_ |
| Pinyada Suthisopha-aphorn | figma design, front-end |

## Repository layout

```
muic-smart-parking/
├── database/          PostgreSQL schema, rules, mock seed data, tests  ← see database/README.md
├── backend/           API (to be added by the backend owner)
├── frontend/          Parkly Vue frontend (driver + operator workflows)
├── docs/              Reports, diagrams, user-feedback notes
├── docker-compose.yml Local PostgreSQL with the mock data pre-loaded
└── .env.example       Copy to .env for local settings (never commit .env)
```

## Getting started

### Run the frontend

```bash
cd frontend
npm install
npm run type-check
npm run lint
npm test
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Configure `frontend/.env`
from [frontend/.env.example](frontend/.env.example) to point to a backend API.
Mock mode is available for frontend development with `VITE_USE_MOCK=true`.
The backend API contract is not yet available; see
[frontend/README.md](frontend/README.md) and
[frontend/OPEN_QUESTIONS.md](frontend/OPEN_QUESTIONS.md).

### Database setup (optional)

```bash
git clone https://github.com/<owner>/muic-smart-parking.git
cd muic-smart-parking
cp .env.example .env
docker compose up -d        # database ready on localhost:5432
```

No Docker? See `database/README.md`, option B.

## How we work with Git

* `main` always works. Nobody pushes directly to it.
* Make a branch per task: `db/...`, `backend/...`, `frontend/...`
* Open a Pull Request and ask one teammate to review it before merging.
* Commit messages say what changed, e.g. `db: reject out-of-order reports`.

```bash
git checkout main && git pull
git checkout -b backend/operator-update-endpoint
# ...work...
git add . && git commit -m "backend: add operator update endpoint"
git push -u origin backend/operator-update-endpoint   # then open a PR on GitHub
```
