'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const engine = require('./engine');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const STAGES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'];
function validateApp(body, { partial = false } = {}) {
  const app = {
    company: (body.company ?? '').toString().trim(),
    role: (body.role ?? '').toString().trim(),
    stage: STAGES.includes(body.stage) ? body.stage : 'Saved',
    date_applied: (body.date_applied ?? '').toString().trim(),
    last_activity: (body.last_activity ?? '').toString().trim(),
    notes: (body.notes ?? '').toString().trim(),
  };
  if (!partial && !app.company) throw new Error('Company is required.');
  if (!app.last_activity && app.date_applied) app.last_activity = app.date_applied;
  return app;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  try {
    /* ------------------------------- API -------------------------------- */
    if (p === '/api/meta') {
      return sendJson(res, 200, { backend: db.backend, dataset: db.dataset, followUpDays: engine.FOLLOW_UP_DAYS, rule: engine.RULE_TEXT });
    }
    if (p === '/api/apps' && req.method === 'GET') {
      const apps = db.listApps();
      const stats = {
        total: apps.length,
        awaiting: apps.filter((a) => a.stage === 'Applied').length,
        interviewing: apps.filter((a) => a.stage === 'Interviewing').length,
        due: apps.filter((a) => a.follow_up_due).length,
      };
      return sendJson(res, 200, { apps, stats });
    }
    if (p === '/api/apps' && req.method === 'POST') {
      const app = validateApp(await readBody(req));
      const id = db.createApp(app);
      return sendJson(res, 201, db.getApp(id));
    }
    const appMatch = p.match(/^\/api\/apps\/(\d+)$/);
    if (appMatch && req.method === 'PUT') {
      const existing = db.getApp(appMatch[1]);
      if (!existing) return sendJson(res, 404, { error: 'Application not found.' });
      const app = validateApp({ ...existing, ...(await readBody(req)) });
      db.updateApp(appMatch[1], app);
      return sendJson(res, 200, db.getApp(appMatch[1]));
    }
    if (appMatch && req.method === 'DELETE') {
      db.deleteApp(appMatch[1]);
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/scan' && req.method === 'POST') {
      return sendJson(res, 201, engine.runScan());
    }
    if (p === '/api/runs' && req.method === 'GET') {
      return sendJson(res, 200, db.listRuns().map((r) => engine.getRunWithSteps(r.id)));
    }
    const retryMatch = p.match(/^\/api\/steps\/(\d+)\/retry$/);
    if (retryMatch && req.method === 'POST') {
      return sendJson(res, 200, engine.retryStep(Number(retryMatch[1])));
    }
    if (p === '/api/drafts' && req.method === 'GET') {
      return sendJson(res, 200, db.listDrafts());
    }
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found.' });

    /* ----------------------------- Static ------------------------------- */
    const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Job Tracker (Shows Its Work) listening on http://localhost:${PORT} — database: ${db.backend}, dataset: ${db.dataset}`);
});
