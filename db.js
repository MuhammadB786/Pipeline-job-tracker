'use strict';
/**
 * Data layer — node:sqlite (built into Node >= 22).
 * If node:sqlite is unavailable, an identical API is implemented over a
 * JSON file so the app still runs anywhere Node runs.
 */
const fs = require('fs');
const path = require('path');
const { makeDocImpl, sampleApplications } = require('./db-core');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* Dataset selection: default is the fictional sample seed. `SEED=real`
 * loads the user's real application process (see seed-real.js) into a
 * SEPARATE database file, so the sample demo database is never touched. */
const DATASET = process.env.SEED === 'real' ? 'real' : 'sample';
const DB_BASENAME = DATASET === 'real' ? 'jobtracker-real' : 'jobtracker';

let impl;
try {
  const { DatabaseSync } = require('node:sqlite');
  impl = makeSqliteImpl(new DatabaseSync(path.join(DATA_DIR, `${DB_BASENAME}.db`)));
  impl.backend = 'sqlite (node:sqlite)';
} catch (err) {
  impl = makeJsonImpl(path.join(DATA_DIR, `${DB_BASENAME}.json`));
  impl.backend = 'json-file fallback';
}
impl.dataset = DATASET;

/* ------------------------------- SQLite impl ------------------------------ */
function makeSqliteImpl(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company TEXT NOT NULL,
      role TEXT DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'Saved',
      date_applied TEXT DEFAULT '',
      last_activity TEXT DEFAULT '',
      follow_up_due INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'running',
      summary TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS run_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES runs(id),
      step_key TEXT NOT NULL,
      step_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      started_at TEXT DEFAULT '',
      finished_at TEXT DEFAULT '',
      input_count INTEGER DEFAULT 0,
      output_count INTEGER DEFAULT 0,
      message TEXT DEFAULT '',
      detail TEXT DEFAULT '{}',
      retry_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id),
      run_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready',
      created_at TEXT NOT NULL
    );
  `);
  const q = (sql) => db.prepare(sql);
  return {
    listApps: () => q('SELECT * FROM applications ORDER BY id').all(),
    getApp: (id) => q('SELECT * FROM applications WHERE id = ?').get(id),
    createApp: (a) => q(`INSERT INTO applications (company, role, stage, date_applied, last_activity, notes)
                         VALUES (?, ?, ?, ?, ?, ?)`)
      .run(a.company, a.role || '', a.stage, a.date_applied || '', a.last_activity || '', a.notes || '').lastInsertRowid,
    updateApp: (id, a) => q(`UPDATE applications SET company=?, role=?, stage=?, date_applied=?, last_activity=?, notes=? WHERE id=?`)
      .run(a.company, a.role || '', a.stage, a.date_applied || '', a.last_activity || '', a.notes || '', id),
    deleteApp: (id) => { q('DELETE FROM drafts WHERE application_id = ?').run(id); q('DELETE FROM applications WHERE id = ?').run(id); },
    setDue: (id, due) => q('UPDATE applications SET follow_up_due = ? WHERE id = ?').run(due ? 1 : 0, id),
    createRun: (startedAt) => q('INSERT INTO runs (started_at, status) VALUES (?, ?)').run(startedAt, 'running').lastInsertRowid,
    updateRun: (id, fields) => {
      const cur = q('SELECT * FROM runs WHERE id = ?').get(id);
      const next = { ...cur, ...fields };
      q('UPDATE runs SET finished_at=?, status=?, summary=? WHERE id=?').run(next.finished_at, next.status, next.summary, id);
    },
    getRun: (id) => q('SELECT * FROM runs WHERE id = ?').get(id),
    listRuns: () => q('SELECT * FROM runs ORDER BY id DESC').all(),
    createStep: (runId, key, name) => q(`INSERT INTO run_steps (run_id, step_key, step_name, status) VALUES (?, ?, ?, 'pending')`)
      .run(runId, key, name).lastInsertRowid,
    updateStep: (id, fields) => {
      const cur = q('SELECT * FROM run_steps WHERE id = ?').get(id);
      const next = { ...cur, ...fields };
      q(`UPDATE run_steps SET status=?, started_at=?, finished_at=?, input_count=?, output_count=?, message=?, detail=?, retry_count=? WHERE id=?`)
        .run(next.status, next.started_at, next.finished_at, next.input_count, next.output_count, next.message, next.detail, next.retry_count, id);
    },
    getStep: (id) => q('SELECT * FROM run_steps WHERE id = ?').get(id),
    listSteps: (runId) => q('SELECT * FROM run_steps WHERE run_id = ? ORDER BY id').all(runId),
    createDraft: (d) => q(`INSERT INTO drafts (application_id, run_id, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(d.application_id, d.run_id, d.subject, d.body, d.status, d.created_at).lastInsertRowid,
    listDrafts: () => q(`SELECT drafts.*, applications.company, applications.role
                         FROM drafts JOIN applications ON applications.id = drafts.application_id
                         ORDER BY drafts.id DESC`).all(),
    deleteDraftsForApp: (appId) => q('DELETE FROM drafts WHERE application_id = ?').run(appId),
    countApps: () => q('SELECT COUNT(*) AS n FROM applications').get().n,
  };
}

/* ----------------------------- JSON-file impl ----------------------------- */
function makeJsonImpl(file) {
  return makeDocImpl(
    () => { if (!fs.existsSync(file)) return null; try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; /* start fresh */ } },
    (data) => fs.writeFileSync(file, JSON.stringify(data, null, 2)),
  );
}

/* --------------------------------- Seed ----------------------------------- */
function seedIfEmpty() {
  if (impl.countApps() > 0) return;
  if (DATASET === 'real') {
    const { realApplications } = require('./seed-real');
    for (const s of realApplications) impl.createApp(s);
    return;
  }
  const samples = sampleApplications();
  for (const s of samples) impl.createApp(s);
}

seedIfEmpty();
impl.seedIfEmpty = seedIfEmpty;
module.exports = impl;
