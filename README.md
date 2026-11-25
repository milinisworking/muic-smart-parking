# MUIC Smart Parking Locator — simulation prototype (Team T04)

A **clearly labelled parking-availability simulation** for two MUIC parking zones
(Aditayathorn Building car park and the Physics open lot). It has an operator
update screen and a driver-facing comparison showing availability, observation time and freshness.

> ⚠️ All data is **simulated**. The prototype does not measure real parking
> availability and makes no claim to reduce congestion.

## Team

| Member | Part |
|---|---|
| Milin Amornruttanadecha | Database (schema, data rules, mock data, DB tests) |
| Aleksei Petukhov | _to fill in_ |
| Pinyada Suthisopha-aphorn | _to fill in_ |

## Repository layout

```
muic-smart-parking/
├── database/          PostgreSQL schema, rules, mock seed data, tests  ← see database/README.md
├── backend/           API (to be added by the backend owner)
├── frontend/          Operator screen + driver view (to be added)
├── docs/              Reports, diagrams, user-feedback notes
├── docker-compose.yml Local PostgreSQL with the mock data pre-loaded
└── .env.example       Copy to .env for local settings (never commit .env)
```

## Getting started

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
