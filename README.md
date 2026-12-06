# Pipeline — a job tracker that shows its work

A job application tracker with a built-in **follow-up engine** — and a twist:
the app *shows its work*. Every automated run is broken into steps that are
recorded in the database with timestamps, input/output counts and results, so
you can inspect exactly what the automation did, and **retry any step that
failed**.

Built for Handshake Skills Studio's *"Build an App that Shows Its Work"*
mission (job tracker variant).

## What it does

- **Dashboard** — track applications (company, role, stage: Saved / Applied /
  Interviewing / Offer / Rejected, date applied, last activity), with
  add / edit / delete and a stats row (total, awaiting response, interviews,
  flagged due).
- **Follow-up engine** — one click runs a scan that:
  1. loads all applications from the database,
  2. applies the follow-up rule — *stage is `Applied` and no activity for
     7+ days*,
  3. flags the applications that are due,
  4. drafts a personalised follow-up message for each one,
  5. saves the drafts — and the full trail of the run itself.
- **Follow-ups view** — every drafted message, ready to copy and send.

## How the "shows its work" trail works

Each scan creates a **run** made of five **steps** (Load → Check rules →
Flag due → Draft → Save). Every step is a database row storing:

- status (`success` / `failed`), start and finish timestamps,
- how many records went in and came out,
- a plain-language message describing what happened,
- a JSON detail payload (the rule that was applied, per-application
  evaluations, which drafts were created, which items failed and why),
- an **attempts log**, so retries are part of the record too.

The *How it works* page draws the pipeline as a diagram (nodes coloured by the
latest run's results) and lists every run with its expandable step-by-step
trail.

## How retry works

If a step fails, its trail entry gets a **Retry this step** button. Retrying
re-executes *only that step*, using the context stored in its detail payload,
and appends the new attempt to the step's attempts log. The run's overall
status is then recomputed.

The seeded data demonstrates this end-to-end: one sample application
(**Fernway Media**) is deliberately missing its role title, so the Draft step
fails validation on it ("role title is missing, so the message cannot be
personalised") while the other drafts succeed. Retrying the Draft step
recovers it: the engine generates the draft anyway, clearly flagged
**"needs manual completion"** with the gap called out inside the message, and
the step — and the run — end in success. Fixing the underlying data (adding
the role on the Dashboard) also works: the next scan drafts it normally.

## Running it

```bash
npm start          # or: node server.js
```

Then open http://localhost:3000 (port configurable via `PORT`).
No dependencies to install — the server uses only the Node.js standard
library.

**Replit:** import the project (or upload `job-tracker-app.zip`), and it runs
with `node server.js` (see `.replit`); the app listens on `PORT` when set.

## Tech

- **Node.js** (≥ 22), zero npm dependencies.
- **Database:** SQLite via the built-in `node:sqlite` module. If that module
  is unavailable, `db.js` transparently falls back to the same data layer
  over a JSON file (`data/jobtracker.json`) — the API and behaviour are
  identical either way; the active backend is shown by `GET /api/meta`.
- **Frontend:** vanilla HTML/CSS/JS, no build step, no external requests —
  works fully offline.
- **Seed data:** 8 fictional sample applications (Northwind Labs, Bluepeak
  Systems, …) with varied stages and dates, created on first run only.

## Project layout

```
server.js        HTTP server + JSON API (no dependencies)
engine.js        the follow-up engine: scan pipeline, step recording, retry
db.js            data layer (node:sqlite, JSON-file fallback) + seed data
public/          index.html · styles.css · app.js (the three views)
data/            the database file (created on first run)
```

## API (JSON)

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/apps` | list applications + stats |
| POST | `/api/apps` | add an application |
| PUT / DELETE | `/api/apps/:id` | edit / delete an application |
| POST | `/api/scan` | run the follow-up engine |
| GET | `/api/runs` | all runs with their step trails |
| POST | `/api/steps/:id/retry` | retry one failed step |
| GET | `/api/drafts` | all drafted follow-ups |
| GET | `/api/meta` | active DB backend + the follow-up rule |
