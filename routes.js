'use strict';
/**
 * API routes, shared by the Node server (server.js) and the in-browser demo
 * (demo/). handle() takes a method, a path and a parsed JSON body, and returns
 * { status, body }. It never touches HTTP directly, so the same code answers
 * requests whether it runs behind http.createServer or inside a browser tab.
 */
module.exports = function makeRoutes(db, engine) {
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

  const ok = (status, body) => ({ status, body });

  /** Returns { status, body } for an /api/ path, or null if the path is not an API route. */
  function handle(method, p, body = {}) {
    if (!p.startsWith('/api/')) return null;
    try {
      if (p === '/api/meta') {
        return ok(200, { backend: db.backend, dataset: db.dataset, followUpDays: engine.FOLLOW_UP_DAYS, rule: engine.RULE_TEXT });
      }
      if (p === '/api/apps' && method === 'GET') {
        const apps = db.listApps();
        const stats = {
          total: apps.length,
          awaiting: apps.filter((a) => a.stage === 'Applied').length,
          interviewing: apps.filter((a) => a.stage === 'Interviewing').length,
          due: apps.filter((a) => a.follow_up_due).length,
        };
        return ok(200, { apps, stats });
      }
      if (p === '/api/apps' && method === 'POST') {
        const id = db.createApp(validateApp(body));
        return ok(201, db.getApp(id));
      }
      const appMatch = p.match(/^\/api\/apps\/(\d+)$/);
      if (appMatch && method === 'PUT') {
        const existing = db.getApp(appMatch[1]);
        if (!existing) return ok(404, { error: 'Application not found.' });
        db.updateApp(appMatch[1], validateApp({ ...existing, ...body }));
        return ok(200, db.getApp(appMatch[1]));
      }
      if (appMatch && method === 'DELETE') {
        db.deleteApp(appMatch[1]);
        return ok(200, { ok: true });
      }
      if (p === '/api/scan' && method === 'POST') return ok(201, engine.runScan());
      if (p === '/api/runs' && method === 'GET') return ok(200, db.listRuns().map((r) => engine.getRunWithSteps(r.id)));
      const retryMatch = p.match(/^\/api\/steps\/(\d+)\/retry$/);
      if (retryMatch && method === 'POST') return ok(200, engine.retryStep(Number(retryMatch[1])));
      if (p === '/api/drafts' && method === 'GET') return ok(200, db.listDrafts());
      return ok(404, { error: 'Not found.' });
    } catch (err) {
      return ok(400, { error: err.message });
    }
  }

  return { handle, validateApp };
};
