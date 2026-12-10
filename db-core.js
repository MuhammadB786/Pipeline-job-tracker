'use strict';
/**
 * Storage pieces that need no Node APIs, shared by db.js (Node) and the
 * in-browser demo (demo/browser-db.js).
 *
 * makeDocImpl(load, save) implements the same data API as the SQLite backend
 * over one plain JS document. db.js persists it to a JSON file; the browser
 * demo persists it to localStorage.
 */
function makeDocImpl(load, save) {
  let data = { applications: [], runs: [], run_steps: [], drafts: [], seq: { applications: 1, runs: 1, run_steps: 1, drafts: 1 } };
  const loaded = load();
  if (loaded) data = loaded;
  const persist = () => save(data);
  const byId = (table, id) => data[table].find((r) => r.id === Number(id));
  return {
    listApps: () => [...data.applications],
    getApp: (id) => byId('applications', id),
    createApp: (a) => { const id = data.seq.applications++; data.applications.push({ id, follow_up_due: 0, role: '', date_applied: '', last_activity: '', notes: '', ...a }); persist(); return id; },
    updateApp: (id, a) => { Object.assign(byId('applications', id), a); persist(); },
    deleteApp: (id) => { data.applications = data.applications.filter((r) => r.id !== Number(id)); data.drafts = data.drafts.filter((d) => d.application_id !== Number(id)); persist(); },
    setDue: (id, due) => { byId('applications', id).follow_up_due = due ? 1 : 0; persist(); },
    createRun: (startedAt) => { const id = data.seq.runs++; data.runs.push({ id, started_at: startedAt, finished_at: '', status: 'running', summary: '' }); persist(); return id; },
    updateRun: (id, fields) => { Object.assign(byId('runs', id), fields); persist(); },
    getRun: (id) => byId('runs', id),
    listRuns: () => [...data.runs].sort((a, b) => b.id - a.id),
    createStep: (runId, key, name) => { const id = data.seq.run_steps++; data.run_steps.push({ id, run_id: Number(runId), step_key: key, step_name: name, status: 'pending', started_at: '', finished_at: '', input_count: 0, output_count: 0, message: '', detail: '{}', retry_count: 0 }); persist(); return id; },
    updateStep: (id, fields) => { Object.assign(byId('run_steps', id), fields); persist(); },
    getStep: (id) => byId('run_steps', id),
    listSteps: (runId) => data.run_steps.filter((s) => s.run_id === Number(runId)),
    createDraft: (d) => { const id = data.seq.drafts++; data.drafts.push({ id, ...d }); persist(); return id; },
    listDrafts: () => [...data.drafts].sort((a, b) => b.id - a.id).map((d) => { const app = byId('applications', d.application_id) || {}; return { ...d, company: app.company || '(deleted)', role: app.role || '' }; }),
    deleteDraftsForApp: (appId) => { data.drafts = data.drafts.filter((d) => d.application_id !== Number(appId)); persist(); },
    countApps: () => data.applications.length,
  };
}

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

function sampleApplications() {
  return [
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
}

module.exports = { makeDocImpl, sampleApplications };
