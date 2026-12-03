# Backend Guide Scope

## Goal

Connect the parking workflow to PostgreSQL and the frontend. Operators manually
report individual spot status; drivers see the latest status and can reserve an
available spot. This is a demo: **do not build sensor integration or real payment
verification.**

## Scope alignment (done 2026-12-03)

The team chose this expanded scope on 2026-12-03. It is implemented in
`database/04_spots_sessions.sql`, the backend spot-report and session endpoints, and the
frontend screens; `README.md`, `AGENTS.md`, `PLAN.md`, `EVIDENCE.md` and
`frontend/CONTRACT.md` were updated to match. Decisions taken while implementing it:

- Reserving and starting are one step: confirming a spot creates an ACTIVE session.
- An operator Available report closes a session only if it was observed after the
  session started.
- Zone totals come from spot reports (`zone_spot_availability`); zone-wide count reports
  remain in the database but are no longer used by the UI.

## Parking layout

| Building | Section | Spot codes | Capacity |
|---|---|---|---:|
| Adithayathon | L1 | L1-001 to L1-050 | 50 |
| Adithayathon | L2 | L2-001 to L2-050 | 50 |
| Adithayathon | L3 | L3-001 to L3-050 | 50 |
| Physics | A | A-01 to A-30 | 30 |
| Physics | B | B-01 to B-30 | 30 |
| Physics | C | C-01 to C-30 | 30 |

Use these existing database codes consistently in the API and frontend. Each
map group contains 10 spots: its left side is one pillar and its right side is
the next. Group 1 uses Pillars 1 and 2, Group 2 uses 3 and 4, and so on. Pad
pillar numbers to match the spot code width (for example, `Pillar 001` for L
levels and `Pillar 01` for Physics rows).

## Confirmed data rule

A spot report expires when it is more than 10 minutes old. Apply this to the
latest report for each spot; older reports must not replace a newer accepted
report.

## Confirmed reservation rule

Each account may have at most one unfinished reservation/parking session at a
time. A reservation becomes an active session when the driver confirms the
spot. A different account must not reserve a spot that is already reserved or
in an active session. Enforce both limits in the backend/database, including
when requests arrive concurrently; frontend checks are only for user
experience.

## Driver update behavior

An accepted operator report must be saved to the shared database as the
current latest status for that spot, while retaining report history. Driver
clients read spot status from the backend, not from operator-local browser
storage. The simplest initial update mechanism is polling: while the driver is
viewing the spot map, refresh the spot inventory/latest status about every 10
seconds, refresh immediately when the page becomes visible or is reopened, and
stop polling when it is not needed. Return the latest report timestamp,
freshness/status, and reservation/session occupancy together so the UI does
not briefly show an occupied or reserved spot as available.

This provides an update within the polling interval, not instant push. WebSocket
or server-sent events are optional future improvements, not a requirement for
the first backend implementation. The driver's active-session view must also
refresh the current session so that an operator-completed session is noticed
and the driver returns to the default home state.

## Required workflow

1. Operator selects a building, section, spot number, and `Available` or
   `Occupied`, then submits a manual report.
2. Backend validates the operator's access and that the selected spot belongs
   to the selected building/section. Save the report with its author and
   observation time; keep report history rather than overwriting it.
3. Driver loads the spot map and sees each spot's latest reported status.
4. Driver can reserve only a spot that is available and not already reserved
   or in an active parking session. The backend must prevent duplicate
   reservations, including concurrent requests.
5. Keep the reservation/session active until either the driver completes it
   manually or an operator confirms that the car has left the spot.
6. Driver completion: the driver stops the session, sees the demo fee and a
   static payment QR, enters the amount manually in their banking app, and
   returns to Parkly to manually confirm they completed the transfer. The app
   does not verify that a transfer happened or that the amount is correct.
   Record only a user-declared demo confirmation, then return to the default
   home state with no active reservation.
7. Operator completion: when the operator marks the occupied spot as
   `Available` after removing the car, close that spot's active session as
   operator-completed, treat demo payment as manually confirmed, release the
   spot, and make the driver's next app state the default home state. This is
   an administrative/demo completion only, not proof that money was received.

Operator-reported status must not make a reserved or actively used spot appear
available. The operator's explicit `Available` report for an occupied spot is
the action that ends its active session; record who performed this action and
when. Do not expire or release sessions automatically when a browser closes or
after a timeout.

## Backend work

- Align `parking_slot` data and seed with the layout above. Add an append-only
  per-spot status report table; keep `availability_report` for zone-wide counts.
- Add operator APIs to submit and view per-spot reports.
- Add driver APIs to read spot inventory/latest status and manage reservation
  and parking-session lifecycle (reserve, start, stop, and record the driver's
  manual demo-payment confirmation). Do not integrate a payment provider or
  validate bank transfers or payment amounts.
- Enforce at most one unfinished reservation/session per driver account and
  at most one active reservation/session per spot.
- Add an operator action to mark a spot available and close any active session
  on it, recording operator completion and demo payment confirmation.
- Enforce role/zone permissions, spot/section membership, valid spot numbers,
  active-session ownership, and conflict-safe reservations.
- Derive zone-wide availability from fresh per-spot status reports, so the zone
  total and spot map do not contradict each other.
- Update `frontend/CONTRACT.md` with the agreed request/response shapes before
  frontend integration. Add database and API tests for permissions, invalid
  spots, duplicate reservations, and the complete operator-to-driver flow.

## Recommended remaining defaults

- Spots with no report or an expired report should be `Unknown` and not
  reservable. Exclude them from the count of available spots.
- Poll the driver spot map every 10 seconds initially; use push updates only
  if the team later requires lower latency.

## Already implemented

Authentication, zones (totals from spot reports), `GET /zones/:id/spots`,
`POST/GET /operator/spot-reports`, `GET /sessions/current`, `POST /sessions`,
`POST /sessions/current/stop`, `POST /sessions/current/confirm-payment`, and the older
zone-wide `POST/GET /operator/reports`. See `frontend/CONTRACT.md`.

## Out of scope

No sensors, bank/payment verification, or claims of real-time availability.
Payment is deliberately a manual demo flow: show the static QR, let the user
enter the fee themselves in their banking app, and let them self-confirm in
Parkly. The backend may record who self-confirmed and when, but must not label
that record as verified or settled payment.
