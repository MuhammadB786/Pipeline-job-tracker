'use strict';
/**
 * The follow-up engine — and the part that "shows its work".
 *
 * Every scan is a Run made of five recorded Steps:
 *   1. load   — read all applications from the database
 *   2. rules  — apply the follow-up rule to each application
 *   3. flag   — write the follow_up_due flag for due applications
 *   4. draft  — generate a follow-up message per due application (validated)
 *   5. save   — persist drafts + write the run summary
 *
 * Each step row stores its status, timestamps, input/output counts, a human
 * message, and a JSON `detail` payload (including an attempts log). If a step
 * fails, retryStep() re-executes just that step using its stored detail.
 */
const db = require('./db');

const FOLLOW_UP_DAYS = 7;
const RULE_TEXT = `stage = "Applied" AND days since last activity >= ${FOLLOW_UP_DAYS}`;

const now = () => new Date().toISOString();
const parseDetail = (step) => { try { return JSON.parse(step.detail || '{}'); } catch { return {}; } };

function daysSince(dateStr) {
  if (!dateStr) return null;
  const then = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(then.getTime())) return null;
  return Math.floor((Date.now() - then.getTime()) / 86400000);
}

function isDue(app) {
  if (app.stage !== 'Applied') return false;
  const days = daysSince(app.last_activity || app.date_applied);
  return days !== null && days >= FOLLOW_UP_DAYS;
}

function buildDraft(app, { recovery = false } = {}) {
  const days = daysSince(app.last_activity || app.date_applied);
  const roleMissing = !app.role || !app.role.trim();
  if (roleMissing && !recovery) {
    const err = new Error(`Cannot draft follow-up for "${app.company}": role title is missing, so the message cannot be personalised.`);
    err.code = 'MISSING_ROLE';
    err.appId = app.id;
    throw err;
  }
  if (roleMissing && recovery) {
    // Recovery path: still produce a usable draft, clearly flagged so the
    // user completes the missing detail by hand before sending.
    return {
      status: 'needs_manual',
      subject: `Follow-up: my application to ${app.company} — [ROLE TITLE MISSING]`,
      body:
`Hi ${app.company} team,

I hope you're doing well. I'm following up on my application submitted on ${app.date_applied} (${days} days ago).

[BEFORE SENDING: the role title for this application is missing from the tracker — add it here so the message can be personalised.]

I'm still very interested in joining ${app.company} and would welcome any update on next steps. I'm happy to share more work samples or complete an assessment if that would help.

Thank you for your time and consideration.

Best regards`,
    };
  }
  return {
    status: 'ready',
    subject: `Follow-up: ${app.role} application at ${app.company}`,
    body:
`Hi ${app.company} team,

I hope you're doing well. I'm following up on my application for the ${app.role} position, which I submitted on ${app.date_applied} (${days} days ago).

I'm still very enthusiastic about the opportunity to join ${app.company} and would welcome any update on the timeline for next steps. If it would help, I'm glad to share additional work samples or complete a short assessment.

Thank you for your time and consideration.

Best regards`,
  };
}

/* ------------------------------ Step runners ------------------------------ */
/* Each runner receives (run, step, ctx) and returns {input, output, message,
 * detail}. Throwing marks the step failed with the error message recorded. */

const runners = {
  load(run, step, ctx) {
    ctx.apps = db.listApps();
    return {
      input: 0,
      output: ctx.apps.length,
      message: `Loaded ${ctx.apps.length} application(s) from the database.`,
      detail: { applicationIds: ctx.apps.map((a) => a.id) },
    };
  },

  rules(run, step, ctx) {
    ctx.evaluated = ctx.apps.map((app) => {
      const days = daysSince(app.last_activity || app.date_applied);
      return { id: app.id, company: app.company, stage: app.stage, daysWaiting: days, due: isDue(app) };
    });
    const dueCount = ctx.evaluated.filter((e) => e.due).length;
    return {
      input: ctx.apps.length,
      output: ctx.evaluated.length,
      message: `Applied rule (${RULE_TEXT}) to ${ctx.evaluated.length} application(s); ${dueCount} match.`,
      detail: { rule: RULE_TEXT, evaluated: ctx.evaluated },
    };
  },

  flag(run, step, ctx) {
    const due = ctx.evaluated.filter((e) => e.due);
    for (const app of ctx.apps) db.setDue(app.id, isDue(app));
    ctx.dueApps = due.map((e) => db.getApp(e.id)).filter(Boolean);
    return {
      input: ctx.evaluated.length,
      output: due.length,
      message: due.length
        ? `Flagged ${due.length} application(s) as due for follow-up: ${due.map((e) => e.company).join(', ')}.`
        : 'No applications are due for follow-up right now.',
      detail: { dueIds: due.map((e) => e.id) },
    };
  },

  draft(run, step, ctx) {
    const drafted = [];
    const failed = [];
    for (const app of ctx.dueApps) {
      db.deleteDraftsForApp(app.id); // regenerate fresh drafts each scan
      try {
        const d = buildDraft(app);
        const id = db.createDraft({ application_id: app.id, run_id: run.id, subject: d.subject, body: d.body, status: d.status, created_at: now() });
        drafted.push({ appId: app.id, company: app.company, draftId: id });
      } catch (err) {
        failed.push({ appId: app.id, company: app.company, reason: err.message, code: err.code || 'DRAFT_FAILED' });
      }
    }
    const detail = { drafted, failed };
    if (failed.length > 0) {
      const err = new Error(`Draft generation failed for ${failed.length} application(s): ${failed.map((f) => `${f.company} (${f.reason})`).join('; ')}`);
      err.stepResult = { input: ctx.dueApps.length, output: drafted.length, detail };
      throw err;
    }
    return {
      input: ctx.dueApps.length,
      output: drafted.length,
      message: drafted.length
        ? `Drafted ${drafted.length} follow-up message(s).`
        : 'Nothing due, so no drafts were needed.',
      detail,
    };
  },

  save(run, step, ctx) {
    const drafts = db.listDrafts().filter((d) => d.run_id === Number(run.id));
    return {
      input: drafts.length,
      output: drafts.length,
      message: `Saved ${drafts.length} draft(s) and the full step trail for run #${run.id} to the database.`,
      detail: { draftIds: drafts.map((d) => d.id) },
    };
  },
};

const STEP_DEFS = [
  ['load', 'Load applications'],
  ['rules', 'Check follow-up rules'],
  ['flag', 'Flag due applications'],
  ['draft', 'Draft follow-ups'],
  ['save', 'Save results'],
];

/* --------------------------------- Scan ----------------------------------- */
function runScan() {
  const runId = db.createRun(now());
  const run = db.getRun(runId);
  const ctx = { apps: [], evaluated: [], dueApps: [] };
  let anyFailed = false;

  for (const [key, name] of STEP_DEFS) {
    const stepId = db.createStep(runId, key, name);
    db.updateStep(stepId, { status: 'running', started_at: now() });
    try {
      const result = runners[key](run, db.getStep(stepId), ctx);
      db.updateStep(stepId, {
        status: 'success',
        finished_at: now(),
        input_count: result.input,
        output_count: result.output,
        message: result.message,
        detail: JSON.stringify({ ...result.detail, attempts: [{ at: now(), result: 'success' }] }),
      });
    } catch (err) {
      anyFailed = true;
      const partial = err.stepResult || { input: 0, output: 0, detail: {} };
      db.updateStep(stepId, {
        status: 'failed',
        finished_at: now(),
        input_count: partial.input,
        output_count: partial.output,
        message: err.message,
        detail: JSON.stringify({ ...partial.detail, attempts: [{ at: now(), result: 'failed', message: err.message }] }),
      });
      // Downstream steps that depend on this one cannot run honestly; record
      // the skip as a failed step with an explicit reason rather than faking it.
      if (key === 'load' || key === 'rules' || key === 'flag') {
        const remaining = STEP_DEFS.slice(STEP_DEFS.findIndex(([k]) => k === key) + 1);
        for (const [rk, rname] of remaining) {
          const sid = db.createStep(runId, rk, rname);
          db.updateStep(sid, {
            status: 'failed',
            started_at: now(),
            finished_at: now(),
            message: `Skipped: the earlier "${name}" step failed, so this step had no trustworthy input. Retry the failed step to continue.`,
            detail: JSON.stringify({ skippedBecause: key, attempts: [] }),
          });
        }
        break;
      }
      // A draft failure does not block "save": partial results are still saved.
    }
  }

  const steps = db.listSteps(runId);
  const drafts = db.listDrafts().filter((d) => d.run_id === Number(runId));
  const dueCount = steps.find((s) => s.step_key === 'flag')?.output_count ?? 0;
  db.updateRun(runId, {
    finished_at: now(),
    status: anyFailed ? 'completed_with_failures' : 'success',
    summary: `${dueCount} application(s) due for follow-up; ${drafts.length} draft(s) created${anyFailed ? '; 1 step needs attention (see trail)' : ''}.`,
  });
  return getRunWithSteps(runId);
}

/* --------------------------------- Retry ---------------------------------- */
function retryStep(stepId) {
  const step = db.getStep(stepId);
  if (!step) throw new Error('Step not found.');
  if (step.status !== 'failed') throw new Error('Only a failed step can be retried.');
  const run = db.getRun(step.run_id);
  const detail = parseDetail(step);
  const attempts = detail.attempts || [];
  db.updateStep(stepId, { status: 'running', retry_count: step.retry_count + 1 });

  try {
    let result;
    if (step.step_key === 'draft') {
      result = retryDraft(run, step, detail);
    } else {
      // Generic path: rebuild context from the database and re-run the step.
      const ctx = { apps: db.listApps(), evaluated: [], dueApps: [] };
      ctx.evaluated = ctx.apps.map((app) => ({ id: app.id, company: app.company, stage: app.stage, daysWaiting: daysSince(app.last_activity || app.date_applied), due: isDue(app) }));
      ctx.dueApps = ctx.apps.filter(isDue);
      result = runners[step.step_key](run, step, ctx);
    }
    attempts.push({ at: now(), result: 'success', via: 'retry', message: result.message });
    db.updateStep(stepId, {
      status: 'success',
      finished_at: now(),
      input_count: result.input,
      output_count: result.output,
      message: result.message,
      detail: JSON.stringify({ ...result.detail, attempts }),
    });
  } catch (err) {
    attempts.push({ at: now(), result: 'failed', via: 'retry', message: err.message });
    db.updateStep(stepId, { status: 'failed', finished_at: now(), message: err.message, detail: JSON.stringify({ ...detail, attempts }) });
    throw err;
  }

  // Refresh the run's overall status now that a step may have recovered.
  const steps = db.listSteps(run.id);
  const stillFailed = steps.some((s) => s.status === 'failed');
  const drafts = db.listDrafts().filter((d) => d.run_id === Number(run.id));
  // Keep the "save" step's recorded counts honest after a recovery added drafts.
  const saveStep = steps.find((s) => s.step_key === 'save');
  if (saveStep && saveStep.status === 'success') {
    db.updateStep(saveStep.id, {
      input_count: drafts.length,
      output_count: drafts.length,
      message: `Saved ${drafts.length} draft(s) and the full step trail for run #${run.id} to the database.`,
    });
  }
  db.updateRun(run.id, {
    status: stillFailed ? 'completed_with_failures' : 'success',
    summary: `${steps.find((s) => s.step_key === 'flag')?.output_count ?? 0} application(s) due for follow-up; ${drafts.length} draft(s) on file${stillFailed ? '; some steps still need attention' : '; all steps completed'}.`,
  });
  return getRunWithSteps(run.id);
}

function retryDraft(run, step, detail) {
  const failedItems = detail.failed || [];
  if (failedItems.length === 0) {
    return { input: 0, output: 0, message: 'Retried: no failed items remained, nothing to redo.', detail };
  }
  const recovered = [];
  for (const item of failedItems) {
    const app = db.getApp(item.appId);
    if (!app) continue;
    // Recovery mode: generate the draft anyway, flagged for manual completion.
    const d = buildDraft(app, { recovery: true });
    const id = db.createDraft({ application_id: app.id, run_id: run.id, subject: d.subject, body: d.body, status: d.status, created_at: now() });
    recovered.push({ appId: app.id, company: app.company, draftId: id, recoveredFrom: item.code || 'DRAFT_FAILED' });
  }
  const previouslyDrafted = detail.drafted || [];
  return {
    input: failedItems.length,
    output: recovered.length,
    message: `Retry succeeded: recovered ${recovered.length} draft(s) (${recovered.map((r) => r.company).join(', ')}). ` +
      'The recovered draft is flagged "needs manual completion" because its role title is missing from the tracker — fill it in before sending.',
    detail: { drafted: [...previouslyDrafted, ...recovered.map((r) => ({ ...r, recovered: true }))], failed: [], recovered },
  };
}

function getRunWithSteps(runId) {
  const run = db.getRun(runId);
  if (!run) return null;
  return { ...run, steps: db.listSteps(runId).map((s) => ({ ...s, detail: parseDetail(s) })) };
}

module.exports = { runScan, retryStep, getRunWithSteps, FOLLOW_UP_DAYS, RULE_TEXT };
