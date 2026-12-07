'use strict';
/**
 * Data layer — node:sqlite (built into Node >= 22).
 * If node:sqlite is unavailable, an identical API is implemented over a
 * JSON file so the app still runs anywhere Node runs.
 */
const fs = require('fs');
const path = require('path');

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
  let data = { applications: [], runs: [], run_steps: [], drafts: [], seq: { applications: 1, runs: 1, run_steps: 1, drafts: 1 } };
  if (fs.existsSync(file)) { try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* start fresh */ } }
  const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 2));
  const byId = (table, id) => data[table].find((r) => r.id === Number(id));
  return {
    listApps: () => [...data.applications],
    getApp: (id) => byId('applications', id),
    createApp: (a) => { const id = data.seq.applications++; data.applications.push({ id, follow_up_due: 0, role: '', date_applied: '', last_activity: '', notes: '', ...a }); save(); return id; },
    updateApp: (id, a) => { Object.assign(byId('applications', id), a); save(); },
    deleteApp: (id) => { data.applications = data.applications.filter((r) => r.id !== Number(id)); data.drafts = data.drafts.filter((d) => d.application_id !== Number(id)); save(); },
    setDue: (id, due) => { byId('applications', id).follow_up_due = due ? 1 : 0; save(); },
    createRun: (startedAt) => { const id = data.seq.runs++; data.runs.push({ id, started_at: startedAt, finished_at: '', status: 'running', summary: '' }); save(); return id; },
    updateRun: (id, fields) => { Object.assign(byId('runs', id), fields); save(); },
    getRun: (id) => byId('runs', id),
    listRuns: () => [...data.runs].sort((a, b) => b.id - a.id),
    createStep: (runId, key, name) => { const id = data.seq.run_steps++; data.run_steps.push({ id, run_id: Number(runId), step_key: key, step_name: name, status: 'pending', started_at: '', finished_at: '', input_count: 0, output_count: 0, message: '', detail: '{}', retry_count: 0 }); save(); return id; },
    updateStep: (id, fields) => { Object.assign(byId('run_steps', id), fields); save(); },
    getStep: (id) => byId('run_steps', id),
    listSteps: (runId) => data.run_steps.filter((s) => s.run_id === Number(runId)),
    createDraft: (d) => { const id = data.seq.drafts++; data.drafts.push({ id, ...d }); save(); return id; },
    listDrafts: () => [...data.drafts].sort((a, b) => b.id - a.id).map((d) => { const app = byId('applications', d.application_id) || {}; return { ...d, company: app.company || '(deleted)', role: app.role || '' }; }),
    deleteDraftsForApp: (appId) => { data.drafts = data.drafts.filter((d) => d.application_id !== Number(appId)); save(); },
    countApps: () => data.applications.length,
  };
}

/* --------------------------------- Seed ----------------------------------- */
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function seedIfEmpty() {
  if (impl.countApps() > 0) return;
  if (DATASET === 'real') {
    const { realApplications } = require('./seed-real');
    for (const s of realApplications) impl.createApp(s);
    return;
  }
  const samples = [
    { company: 'Northwind Labs',       role: 'Software Engineering Intern', stage: 'Applied',     date_applied: daysAgo(16), last_activity: daysAgo(16), notes: 'Referred by a classmate.' },
    { company: 'Bluepeak Systems',     role: 'Data Analyst Intern',         stage: 'Applied',     date_applied: daysAgo(11), last_activity: daysAgo(11), notes: 'Met the team at a virtual career fair.' },
    { company: 'Harbor & Finch',       role: 'IT Support Intern',           stage: 'Interviewing', date_applied: daysAgo(26), last_activity: daysAgo(3),  notes: 'Phone screen done; panel interview next.' },
    { company: 'Copperline Health',    role: 'QA Engineering Intern',       stage: 'Applied',     date_applied: daysAgo(2),  last_activity: daysAgo(2),  notes: 'Applied via company site.' },
    // Deliberately incomplete record: no role title. The draft step will fail
    // validation on this one so the retry path can be demonstrated end-to-end.
    { company: 'Fernway Media',        role: '',                            stage: 'Applied',     date_applied: daysAgo(18), last_activity: daysAgo(18), notes: 'Role title was not captured when this was saved.' },
    { company: 'Solstice Robotics',    role: 'Machine Learning Intern',     stage: 'Offer',       date_applied: daysAgo(39), last_activity: daysAgo(5),  notes: 'Offer received; deciding this week.' },
    { company: 'Marble Peak Outfitters', role: 'Business Analyst Intern',   stage: 'Rejected',    date_applied: daysAgo(34), last_activity: daysAgo(15), notes: 'Position filled; asked to stay in touch.' },
    { company: 'Juniper Cloud Co',     role: 'DevOps Intern',               stage: 'Saved',       date_applied: '',           last_activity: daysAgo(1),  notes: 'Posting closes soon; apply this week.' },
  ];
  for (const s of samples) impl.createApp(s);
}

seedIfEmpty();
impl.seedIfEmpty = seedIfEmpty;
module.exports = impl;
