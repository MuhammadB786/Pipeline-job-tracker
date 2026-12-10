# Pipeline — a job tracker that shows its work

**Track every application, let the follow-up engine chase the stale ones — and audit every step it took.**

Pipeline is a local-first job application tracker with a built-in follow-up
engine. Plenty of apps can *store* your applications; Pipeline also *works*
them — it scans for applications that have gone quiet, flags them, and drafts
the follow-up messages — and, unusually, it **shows its work**: every
automated run is recorded as a step-by-step trail in the database, so you can
see exactly what the automation did, why, and what it produced. If a step
fails, you can **retry just that step** from its trail entry.

Built for Handshake Skills Studio's *"Build an App that Shows Its Work"*
mission (job tracker variant).

## The problem

A serious job search means dozens of applications in flight at once. The
tracking is easy; the failure mode is quieter: an application you sent two
weeks ago gets no reply, and because nothing reminds you, the follow-up
email — often the thing that revives it — never gets written. Spreadsheets
don't chase anyone, and generic "AI assistants" that do act on your behalf
rarely show you what they actually did.

Pipeline's answer: a small, honest automation. One rule, applied on demand,
with a complete audit trail and a recovery path when something goes wrong.

## Features

- **Application tracker (full CRUD)** — company, role, stage
  (`Saved → Applied → Interviewing → Offer → Rejected`), date applied, last
  activity, notes, and a live "days waiting" column. Stats row up top:
  total applications, awaiting response, interviewing, flagged due.
- **Follow-up engine** — one click runs a scan that finds applications whose
  stage is `Applied` with **no activity for 7+ days**, flags them as due,
  and drafts a personalised follow-up message for each.
- **The run trail ("shows its work")** — every scan is a *run* of five
  recorded steps. Each step stores its status, timestamps, input/output
  counts, a plain-language message, a JSON detail payload (including the
  per-application rule evaluations), and an attempts log. The *How it
  works* page renders the pipeline as a diagram — nodes coloured by the
  latest run's results — above the full expandable trail history.
- **Per-step retry** — a failed step gets a **Retry this step** button.
  Retrying re-executes only that step from its stored context, appends the
  new attempt to the same trail entry, and recomputes the run's status.
  Nothing is silently rewritten: the failure stays in the record.
- **Follow-ups inbox** — every drafted message in one view, with a copy
  button; drafts recovered by a retry are flagged
  **"needs manual completion"** with the missing detail called out inside
  the message itself.
- **SQLite persistence** — applications, runs, steps, and drafts all live
  in a real database (`node:sqlite`), with a transparent JSON-file fallback
  if the SQLite module is unavailable.
- **Zero dependencies, fully offline** — Node.js standard library only;
  no build step, no CDN, no accounts, no telemetry. Your data never leaves
  your machine.

## Screenshots

The dashboard — eight fictional sample applications, three flagged due:

![Dashboard](screenshots-sample/dashboard.png)

The *How it works* page after a real scan + retry — the diagram is green and
the trail shows the Draft step's failed first attempt and its successful
retry:

![How it works — the run trail](screenshots-sample/how-it-works.png)

The Follow-ups view — two ready drafts and the recovered Fernway Media
draft, flagged for manual completion:

![Drafted follow-ups](screenshots-sample/followups.png)

## Architecture — how it works

```
server.js   HTTP server + JSON API (Node standard library only)
engine.js   the follow-up engine: scan pipeline, step recording, retry
db.js       data layer — SQLite via node:sqlite, JSON-file fallback, seeding
public/     index.html · styles.css · app.js  (dashboard / how / follow-ups)
data/       the database file, created on first run
```

### The five-step pipeline

Every scan (`POST /api/scan`) executes five steps, in order:

| # | Step | What it does |
|---|------|--------------|
| 1 | **Load applications** | Reads every application from the database. |
| 2 | **Check follow-up rules** | Evaluates the rule — `stage = "Applied" AND days since last activity >= 7` — against each application, recording every individual evaluation (stage, days waiting, verdict) in the step's detail payload. |
| 3 | **Flag due applications** | Writes the `follow_up_due` flag for the matches; the dashboard highlights them. |
| 4 | **Draft follow-ups** | Generates a personalised follow-up message per due application. Drafting is *validated*: a record missing its role title fails validation for that item (see retry, below). Drafts are regenerated fresh on each scan — no duplicates. |
| 5 | **Save results** | Confirms the drafts and the complete trail of the run itself are persisted, and writes the run summary. |

### The trail

A **run** row holds the overall status (`success` /
`completed_with_failures`) and a human summary. Each **step** row holds:

- `status`, `started_at`, `finished_at`
- `input_count` / `output_count` — how many records went in and came out
- `message` — a plain-language account of what happened
- `detail` — a JSON payload: the rule applied, per-application evaluations,
  which drafts were created, which items failed and why
- an **attempts log** inside `detail`, so the initial attempt and every
  retry are all part of the permanent record

Failure handling is deliberately conservative: if an early step (Load,
Check rules, Flag) fails, the dependent steps are recorded as *skipped —
failed, with the reason stated* — never faked as successes. A Draft failure
doesn't block Save: partial results are still persisted.

### Retry mechanics

`POST /api/steps/:id/retry` only accepts steps whose status is `failed`
(anything else gets a `400`). For the Draft step, retry re-processes just
the items that failed, in **recovery mode**: instead of failing validation
again, it produces the draft anyway — clearly flagged
`needs_manual` — with the gap called out in the message body
(`[ROLE TITLE MISSING]` in the subject, a `[BEFORE SENDING: …]` note in the
text). The step's attempts log gains a `retry → success` entry, its counts
are updated, the Save step's counts are refreshed so the trail stays
internally consistent, and the run's status is recomputed.

The seeded sample data demonstrates the whole arc end-to-end: **Fernway
Media** is deliberately missing its role title, so a first scan ends
`completed_with_failures` (3 due, 2 drafts, Draft step failed) — one retry
recovers the third draft and flips the run to `success`. Fixing the data
instead (adding the role on the dashboard) also works: the next scan drafts
it normally.

## Tech stack

- **Node.js ≥ 22**, zero npm dependencies
- **SQLite** via the built-in `node:sqlite` module; identical data layer
  over a JSON file as fallback (`GET /api/meta` reports the active backend)
- **Vanilla HTML/CSS/JS** frontend — no framework, no build step
- Seed data: 8 fictional sample applications with varied stages and dates,
  created on first run only

## Run it locally

```bash
npm start          # or: node server.js
```

Open http://localhost:3000 — the port is configurable via `PORT`
(e.g. `PORT=8080 npm start`). Nothing to install.

**Replit:** import the project (or upload `job-tracker-app.zip`); it runs
with `node server.js` (see `.replit`) and listens on `PORT` when set.

## Static demo (no server)

```bash
npm run build:demo   # writes dist/
```

`dist/` is a static copy of the app for hosts without a Node server, such as
Vercel or GitHub Pages. It bundles the same `engine.js` and `routes.js` the
server uses, but stores data in the visitor's browser (`localStorage`), so
each visitor gets a private copy of the sample data. A banner offers a
**Reset sample data** button.

## API (JSON)

| Method | Route | Purpose |
| ------ | ----- | ------- |
| GET | `/api/apps` | list applications + stats |
| POST | `/api/apps` | add an application |
| PUT / DELETE | `/api/apps/:id` | edit / delete an application |
| POST | `/api/scan` | run the follow-up engine |
| GET | `/api/runs` | all runs with their step trails |
| POST | `/api/steps/:id/retry` | retry one failed step |
| GET | `/api/drafts` | all drafted follow-ups |
| GET | `/api/meta` | active DB backend + the follow-up rule |

## Testing

Verified end-to-end against the running server (see `TESTING.md` for the
full record):

- **Seed & scan** — first run seeds the 8 sample applications; a scan flags
  exactly the 3 that match the rule and drafts for them.
- **Failure path** — the Draft step fails on the record with the missing
  role title while the other drafts succeed; the run ends
  `completed_with_failures` with the reason recorded in the trail.
- **Retry** — retrying the failed step recovers the missing draft (flagged
  `needs_manual`), appends the attempt to the log, and flips the run to
  `success`; retrying a non-failed step is rejected with `400`.
- **CRUD & repeat scans** — add/edit/delete verified; a second scan
  regenerates drafts with no duplicates.
- **Browser QA** — all three views rendered and inspected in headless
  Chrome (one hash-navigation bug found and fixed along the way).

## Future work

- **Email import** — parse application-confirmation emails so new
  applications add themselves (the natural next step: the tracker's input
  becomes automatic, the engine's trail covers ingestion too).
- Per-application follow-up cadence (a second nudge at 14 days, escalating
  tone), and a "mark follow-up sent" action that resets the clock.
- Saved filters and search on the dashboard; CSV export of the trail.
- Optional multi-user mode with authentication — deliberately out of scope
  for a local-first tool today.
