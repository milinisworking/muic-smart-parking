# Parkly Website Workflow

This document describes what a user can do in the frontend, how the screens
connect, and what the backend is expected to read or change. It is a workflow
guide, not a finalized API specification. Keep request and response shapes in
[`CONTRACT.md`](./CONTRACT.md); agree on new endpoints and update that contract
before connecting the reservation and per-spot workflows.

## Important implementation status

- The website is a demo. Parking data is simulated or typed in by operators; it
  is not real-time availability, and payment is a manual demo declaration.
- Everything below is implemented against the backend API (`VITE_USE_MOCK=false`)
  and documented in [`CONTRACT.md`](./CONTRACT.md): login, signup, profile, zone
  availability, per-spot operator reports, the spot map, parking sessions, the
  demo payment confirmation and the report log.
- Mock mode (`VITE_USE_MOCK=true`) imitates the same endpoints in browser storage
  for frontend-only development.

## Roles, entry points, and navigation

| Route | Role | What the user can do |
|---|---|---|
| `/login` | Public | Log in; follow **Sign up** to `/signup`. |
| `/signup` | Public | Create a driver account; return to `/login`. |
| `/zones` | Driver | Review zone availability; open a zone's details; use the profile icon; start spot selection, or return to an unfinished session. |
| `/zones/:id` | Driver | Review a zone's availability, freshness, and an eligible alternative; **Cancel** returns to `/zones`. |
| `/spots` | Driver | Choose a level/row, browse spot groups, select an available spot, and confirm it. |
| `/session` | Driver | View the active parking session and timer; **Stop** continues to payment. |
| `/payment` | Driver | View the demo fee and QR placeholder; save the QR (toast only) or manually confirm demo payment. |
| `/success` | Driver | Review the demo receipt; **Back to Home** returns to `/zones`. |
| `/profile` | Driver | Edit name and vehicle details, save, or log out. |
| `/operator/update` | Operator | Submit an individual spot status report; open the report log or log out. |
| `/operator/log` | Operator | Filter and review reports; return to the update form. |

Unauthenticated users are sent to `/login`. The backend-provided role is
authoritative: drivers must not access operator routes, and operators must not
access driver routes. A successful login routes a driver to `/zones` and an
operator to `/operator/update`. Logging out returns to `/login`.

### Real API operator accounts

When `VITE_USE_MOCK=false`, operator access is determined by the account role
returned by the backend after authentication; the frontend does not promote
an account based on its email address. The seeded development database
includes these operator accounts:

| Account | Assigned building | Development password |
|---|---|---|
| `somchai.boo@muic-parking.mock` | Adithayathon | `demo-pass-123` |
| `wanchai.tho@muic-parking.mock` | Physics | `demo-pass-123` |

These passwords are available only after loading the database seed and running
`npm run seed:demo` from `backend/`. This development helper sets the same
password for seeded mock accounts; it must never be run against real user
accounts. Operators can submit reports only for zones to which they are
assigned. The backend remains responsible for checking the account's active
status, role, password, and zone assignment.

The `operator1@gmail.com` / `123456789` account exists only in frontend mock
mode. It is not a real API account and will not authenticate when
`VITE_USE_MOCK=false`.

## Driver workflow

### 1. Log in or sign up

1. On `/login`, enter email and password, then press **Log in**.
2. On success, use the role from the authenticated user response to route to
   `/zones` (driver) or `/operator/update` (operator).
3. If login fails, remain on the form and show the API message and any
   field-level validation errors.
4. **Sign up** opens `/signup`. Name, email, and password are required;
   license plate and car model are optional. Successful signup creates a
   driver session and opens `/zones`.

The browser must never choose or submit a trusted role. The server validates
credentials, creates the session, and returns the canonical user and role.

### 2. Review zones

On `/zones`, load and show each parking zone's name, last-known parked-spots/capacity count,
status, and observation age. Selecting a zone marks it as the active choice;
**View details** opens `/zones/:id`. The profile icon opens `/profile`.
The parked count includes spots whose latest known report is Occupied, even if
that report is stale, and spots currently held by a session. Spots with no
report are not counted. Display the count in muted gray for Stale/Unknown zones
and label it as last-known data; it does not change whether a spot can be selected.

Status is not conveyed by color alone:

- **Available**: the data is fresh and at least one space is available.
- **Full**: the data is fresh and no spaces are available.
- **Stale**: the latest data is more than 10 minutes old; label it as possibly
  outdated and do not treat it as current availability.
- **Unknown**: no usable observation exists or freshness cannot be determined.

The detail screen refreshes the selected zone and shows its count, status, and
last update. Suggest another zone only when that zone's report is fresh and it
has available spaces. Keep the simulation disclaimer wherever the displayed
data is mock, manual, or simulated; never describe it as real-time.

### Operator report updates shown to drivers

Operator and driver clients must use the same backend/database as the shared
source of truth. After the backend accepts an operator's per-spot report, it
stores the report and makes the latest status available through the driver's
spot-inventory endpoint. The driver's map fetches that inventory when opened
and polls it about every 10 seconds while visible; it refreshes immediately
when the tab becomes visible again. Therefore, with polling, a driver normally
sees an operator's update within one polling interval, not instantaneously.

The inventory response must combine the latest report/freshness with
reservation/session state. An active reservation/session wins over a reported
Available state until the session is explicitly completed. When an operator
reports Available to confirm a car has left, the backend completes/releases
the session atomically; the driver's active-session screen must refresh the
current session and return to `/zones` when it is no longer active. WebSocket
or server-sent-event push is optional; polling is the recommended first
implementation.

### 3. Choose and confirm a parking spot

1. From `/zones`, press **Select Parking Spot** to open `/spots`.
2. Select a section tab:
   - Adithayathon: `L1`, `L2`, or `L3`, each with 50 spaces.
   - Physics: `A`, `B`, or `C`, each with 30 spaces.
3. Use the previous/next group controls to browse 10 spaces at a time (five on
   each side of the entrance lane). Spot IDs must retain the database format:
   `L1-001` through `L3-050`, and `A-01` through `C-30`.
4. A space can be selected only if it is available. Occupied or otherwise
   unavailable spaces are disabled. The summary shows the selected spot,
   section, and corresponding pillar.
5. **Confirm Parking Spot** stays disabled until a spot is selected. On
   confirmation, the backend must re-check availability and atomically prevent
   another driver from reserving the same spot. One account may have at most
   one unfinished reservation/session at a time, and one spot may have at most
   one active reservation/session. On success, create the driver's active
   parking session and open `/session`. On conflict, keep the user out of a
   false active session, refresh status, and explain that the spot is no
   longer available.

The spot-map availability must come from per-spot status, not from guessing
which spot IDs correspond to a zone-wide available count. A stale, unknown,
occupied, or already reserved/active spot is not reservable.

When a driver has an unfinished session, **View my reserved spot** opens the
map at that session's zone, section, and group; **View selected parking map**
opens the currently selected zone without changing the session. Both maps are
view-only. Keep spot selection disabled until the initial session check has
completed, including while that check is still loading. Refreshing `/spots`
restores only the viewed zone, section, and group from this tab's
`sessionStorage`; session and availability data must still be loaded from the
server, and no selected spot may be restored.

With the real API the map comes only from per-spot inventory
(`GET /zones/{id}/spots`). Only mock mode falls back to the mock zone count for
spots nobody reported.

### 4. Active session and driver completion

`/session` shows the zone, spot ID, section/pillar, start time, and elapsed
`HH:MM:SS` timer. The session must survive page reloads and must not end just
because the browser closes or a timer expires.

1. The driver presses **Stop** and confirms the prompt.
2. The backend changes the driver's active session to stopped/pending demo
   payment and opens `/payment`. The occupied spot remains unavailable while
   awaiting completion.
3. `/payment` shows the session's spot and demo fee. The current mock
   calculates the same fee as the database: ฿0 for the first 5 minutes, then
   ฿20 per started hour (5:01 → ฿20, 1:00:01 → ฿40). Show a static QR;
   the driver manually enters the displayed fee in their banking app and
   initiates the transfer there. The app does not generate a QR containing a
   verified amount or check the transfer/amount. **Save QR to Photos** only
   shows a simulation toast.
4. After returning from the banking app, the driver presses **Confirm
   payment** to self-declare that they completed the transfer. Record this as
   a manual demo confirmation, not evidence that money was received or that
   the amount was correct. Then close the session, release the spot, and open
   `/success`.
5. `/success` shows a demo receipt with spot, zone, duration, and amount.
   **Back to Home** returns to `/zones` with no active reservation/session.

The currently implemented UI does not enforce a QR countdown or expiry. Do
not make QR expiry a backend requirement unless the API contract and UI are
updated together.

### 5. Profile

The profile icon on `/zones` opens `/profile`. Name, license plate, and car
model can be edited; email is read-only. **Save changes** sends the updated
fields and shows a success toast, or leaves field/API errors visible. **Log
out** invalidates the authenticated session and returns to `/login`.

## Operator workflow

### 1. Submit an individual spot report

On `/operator/update`:

1. Select the parking building (Adithayathon or Physics). The UI warns when
   the selected building is not assigned to the operator, but leaves it
   selectable; the report can still be submitted and the database records it
   as rejected for audit. If permissions cannot be loaded, the form stays
   blocked until they can be verified.
2. Select the section (`L1-L3` or `A-C`).
3. Select a spot number. The section and number together identify a valid
   database slot, such as `L2-014` or `B-07`.
4. Choose **Available** or **Occupied**.
5. Leave the observation time empty to use the moment of submission (the
   server stamps it), or enter an earlier time when reporting something seen
   before.
6. Press **Submit spot report**. The UI refreshes that building's spot
   inventory first. If the same spot in the same section already has the
   selected **Available** or **Occupied** status, confirm whether to submit
   the duplicate report anyway; cancel returns to the form without submitting.
   An active session counts as occupied for this warning. If the inventory
   cannot be checked, the UI asks before continuing rather than silently
   treating the spot as a duplicate or as different.

The backend must authorize the operator, validate that the slot belongs to
the selected building and section, validate the observation timestamp, and
persist report history rather than overwriting old reports. Return the saved
result clearly; on success the UI shows a confirmation and opens
`/operator/log`. On validation or server failure, stay on the form and show
the corresponding field or general error.

An accepted fresh report updates the latest status shown for that spot to
drivers. Reports older than 10 minutes are stale. A late-arriving older report
must not override a newer report.

If the operator reports **Available** for a spot with an active session, this
is the operator confirming that the car has left. In that case the backend
must, as one consistent operation:

- record the operator report and who submitted it;
- close the active session as operator-completed and record completion time;
- mark demo payment as manually confirmed (not verified money received);
- release the spot; and
- make the affected driver's next app state the default home state, with no
  active reservation/session.

An operator's **Occupied** report does not end a session. A spot with an
active reservation/session must not be presented as available merely because
of a conflicting report.

### 2. Review the report log

**View report log**, the header log icon, or **Report log** opens
`/operator/log`. The log provides:

- status tabs: **All**, **Accepted**, and **Rejected**;
- a zone/building filter;
- report rows with timestamp, spot/count value, result, and reason where
  applicable;
- previous/next pagination when there is more than one page;
- a **+** control and **Update availability** button back to
  `/operator/update`.

Rows must make the recorded observation/result understandable. Rejected
submissions remain visible for audit and must include a human-readable reason.
Per-spot reports and zone-wide count reports are different report types; do
not mix their payloads or silently reinterpret one as the other.

The log shows per-spot reports from `GET /operator/spot-reports`; the status tabs,
zone filter and pagination apply to that list. Zone-wide count reports are no
longer submitted by the UI.

## Backend behavior and data invariants

1. **Authentication and authorization**: derive user role from trusted server
   data; protect operator actions and restrict each user to their own session.
2. **Canonical slots**: use the existing codes and capacities:

   | Building | Section | IDs | Capacity |
   |---|---|---|---:|
   | Adithayathon | L1 | `L1-001`–`L1-050` | 50 |
   | Adithayathon | L2 | `L2-001`–`L2-050` | 50 |
   | Adithayathon | L3 | `L3-001`–`L3-050` | 50 |
   | Physics | A | `A-01`–`A-30` | 30 |
   | Physics | B | `B-01`–`B-30` | 30 |
   | Physics | C | `C-01`–`C-30` | 30 |

   Each displayed map group contains 10 spaces. The two pillar labels advance
   as pairs per group (1/2, 3/4, …); pad to three digits for L-levels and two
   digits for Physics rows.
3. **Freshness**: a report becomes stale when it is more than 10 minutes old.
   Return enough timestamps/status information for the UI to distinguish
   Available, Full, Stale, and Unknown. Stale/Unknown data is not reservable.
4. **Concurrency**: enforce reservation conflicts in the database/service
   transaction, not only in the UI. Never allow two active reservations or
   sessions for the same spot.
5. **Lifecycle**: a browser close, refresh, or elapsed-time threshold must not
   automatically release a spot or terminate an active session. Release it
   only when driver completion is manually confirmed or an operator confirms
   the car has left by reporting the spot Available.
6. **Auditability**: preserve report and completion history, actor, observed
   time, and server-recorded time. Do not update/delete append-only reports.
7. **Payment language**: show the fee next to a static QR; the driver enters
   the amount manually in their banking app and self-confirms in Parkly. The
   backend may record who self-confirmed and when, but it does not verify the
   transfer or amount. Never describe this as settled or verified payment.
8. **Errors**: return explicit authentication, authorization, validation, and
   conflict errors so the UI can show the right message and refresh state when
   necessary.

## API coordination

All endpoints used by these flows are listed in [`CONTRACT.md`](./CONTRACT.md).
Change that file and `src/services/apiAdapter.ts` together when an endpoint changes.
