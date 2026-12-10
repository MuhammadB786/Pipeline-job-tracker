'use strict';
const $ = (sel) => document.querySelector(sel);
const api = async (method, url, body) => {
  // Static demo build: answer from the in-browser engine instead of a server.
  if (window.PipelineDemo) {
    const { status, body: data } = window.PipelineDemo.request(method, url, body ? JSON.parse(JSON.stringify(body)) : undefined);
    if (status >= 400) throw new Error(data.error || `Request failed (${status})`);
    return JSON.parse(JSON.stringify(data));
  }
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—');
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2600);
}
function daysWaiting(app) {
  const d = app.last_activity || app.date_applied;
  if (!d) return null;
  return Math.floor((Date.now() - new Date(d + 'T00:00:00').getTime()) / 86400000);
}

/* -------------------------------- Routing -------------------------------- */
function showView(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
window.addEventListener('hashchange', () => {
  const name = location.hash.slice(1);
  if (['dashboard', 'how', 'followups'].includes(name)) showView(name);
});

/* ------------------------------- Dashboard -------------------------------- */
async function loadApps() {
  const { apps, stats } = await api('GET', '/api/apps');
  $('#stats').innerHTML = `
    <div class="stat"><div class="num">${stats.total}</div><div class="lbl">Total applications</div></div>
    <div class="stat"><div class="num">${stats.awaiting}</div><div class="lbl">Awaiting response</div></div>
    <div class="stat"><div class="num">${stats.interviewing}</div><div class="lbl">Interviewing</div></div>
    <div class="stat ${stats.due ? 'alert' : ''}"><div class="num">${stats.due}</div><div class="lbl">Flagged due for follow-up</div></div>`;
  const tbody = $('#apps-table tbody');
  tbody.innerHTML = apps.map((a) => {
    const days = daysWaiting(a);
    return `<tr>
      <td class="company">${esc(a.company)}</td>
      <td>${esc(a.role) || '<span class="muted">— missing —</span>'}</td>
      <td><span class="pill ${esc(a.stage)}">${esc(a.stage)}</span></td>
      <td>${esc(a.date_applied) || '—'}</td>
      <td>${esc(a.last_activity) || '—'}</td>
      <td>${days === null ? '—' : `<span class="${a.stage === 'Applied' && days >= 7 ? 'waiting-late' : ''}">${days}d</span>`}</td>
      <td>${a.follow_up_due ? '<span class="due-tag">Follow-up due</span>' : ''}</td>
      <td style="white-space:nowrap">
        <button class="btn small" data-edit="${a.id}">Edit</button>
        <button class="btn small danger" data-del="${a.id}">Delete</button>
      </td></tr>`;
  }).join('');
  $('#no-apps').classList.toggle('hidden', apps.length > 0);
  tbody.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openForm(apps.find((a) => a.id === Number(b.dataset.edit)))));
  tbody.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this application and its drafts?')) return;
    await api('DELETE', `/api/apps/${b.dataset.del}`);
    toast('Application deleted');
    refresh();
  }));
}

const form = $('#app-form');
function openForm(app) {
  form.classList.remove('hidden');
  $('#f-id').value = app ? app.id : '';
  $('#f-company').value = app ? app.company : '';
  $('#f-role').value = app ? app.role : '';
  $('#f-stage').value = app ? app.stage : 'Saved';
  $('#f-date').value = app ? app.date_applied : '';
  $('#f-activity').value = app ? app.last_activity : '';
  $('#f-notes').value = app ? app.notes : '';
  $('#f-company').focus();
}
$('#toggle-add').addEventListener('click', () => (form.classList.contains('hidden') ? openForm(null) : form.classList.add('hidden')));
$('#cancel-form').addEventListener('click', () => form.classList.add('hidden'));
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    company: $('#f-company').value, role: $('#f-role').value, stage: $('#f-stage').value,
    date_applied: $('#f-date').value, last_activity: $('#f-activity').value, notes: $('#f-notes').value,
  };
  const id = $('#f-id').value;
  try {
    if (id) { await api('PUT', `/api/apps/${id}`, payload); toast('Application updated'); }
    else { await api('POST', '/api/apps', payload); toast('Application added'); }
    form.classList.add('hidden');
    refresh();
  } catch (err) { alert(err.message); }
});

/* --------------------------------- Runs ----------------------------------- */
async function runScan(btn) {
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Running…';
  try {
    const run = await api('POST', '/api/scan');
    toast(run.status === 'success' ? 'Scan complete — see the trail' : 'Scan finished with a failed step — retry it from the trail');
    await refresh();
    showView('how');
    const el = document.getElementById(`run-${run.id}`);
    if (el) { el.classList.add('open'); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  } catch (err) { alert(err.message); }
  btn.disabled = false;
  btn.textContent = original;
}
$('#run-scan').addEventListener('click', (e) => runScan(e.currentTarget));
$('#run-scan-2').addEventListener('click', (e) => runScan(e.currentTarget));

function paintDiagram(runs) {
  const latest = runs[0];
  document.querySelectorAll('#diagram .node').forEach((n) => n.classList.remove('ok', 'bad'));
  if (!latest) return;
  for (const step of latest.steps) {
    const node = document.querySelector(`#diagram .node[data-step="${step.step_key}"]`);
    if (node) node.classList.add(step.status === 'success' ? 'ok' : step.status === 'failed' ? 'bad' : '');
  }
}

async function loadRuns() {
  const runs = await api('GET', '/api/runs');
  paintDiagram(runs);
  $('#no-runs').classList.toggle('hidden', runs.length > 0);
  $('#runs').innerHTML = runs.map((run, idx) => `
    <div class="run ${idx === 0 ? 'open' : ''}" id="run-${run.id}">
      <div class="run-head" data-toggle="${run.id}">
        <span class="run-title">Run #${run.id}</span>
        <span class="status-pill ${esc(run.status)}">${esc(run.status.replaceAll('_', ' '))}</span>
        <span class="summary">${esc(run.summary)}</span>
        <span class="step-meta">${fmtTime(run.started_at)}</span>
      </div>
      <div class="steps">
        ${run.steps.map((s) => `
          <div class="step">
            <div class="step-icon ${esc(s.status)}">${s.status === 'success' ? '✓' : s.status === 'failed' ? '!' : '…'}</div>
            <div class="step-body">
              <div class="step-top">
                <span class="step-name">${esc(s.step_name)}</span>
                <span class="step-meta">in: ${s.input_count} · out: ${s.output_count}${s.retry_count ? ` · retries: ${s.retry_count}` : ''} · ${fmtTime(s.finished_at || s.started_at)}</span>
                ${s.status === 'failed' ? `<button class="btn small retry" data-retry="${s.id}">↻ Retry this step</button>` : ''}
              </div>
              <p class="step-msg ${s.status === 'failed' ? 'fail' : ''}">${esc(s.message)}</p>
              ${s.detail && s.detail.attempts && s.detail.attempts.length > 1
                ? `<p class="attempts">Attempts: ${s.detail.attempts.map((a) => `${a.via === 'retry' ? 'retry' : 'initial'} → ${a.result} (${fmtTime(a.at)})`).join(' · ')}</p>`
                : ''}
            </div>
          </div>`).join('')}
      </div>
    </div>`).join('');
  document.querySelectorAll('[data-toggle]').forEach((h) => h.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    h.parentElement.classList.toggle('open');
  }));
  document.querySelectorAll('[data-retry]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    b.textContent = 'Retrying…';
    try {
      await api('POST', `/api/steps/${b.dataset.retry}/retry`);
      toast('Step retried successfully — trail updated');
    } catch (err) {
      toast(`Retry failed: ${err.message}`);
    }
    refresh();
  }));
}

/* -------------------------------- Drafts ---------------------------------- */
async function loadDrafts() {
  const drafts = await api('GET', '/api/drafts');
  $('#draft-count').textContent = drafts.length;
  $('#draft-count').classList.toggle('hidden', drafts.length === 0);
  $('#no-drafts').classList.toggle('hidden', drafts.length > 0);
  $('#drafts').innerHTML = drafts.map((d) => `
    <div class="draft">
      <div class="draft-head">
        <span class="subject">${esc(d.subject)}</span>
        <span>
          <span class="pill ${esc(d.status)}">${d.status === 'needs_manual' ? 'Needs manual completion' : 'Ready to send'}</span>
          <button class="btn small" data-copy="${d.id}">Copy</button>
        </span>
      </div>
      <p class="muted" style="margin:6px 0 0;font-size:13px">${esc(d.company)} · drafted by run #${d.run_id} · ${fmtTime(d.created_at)}</p>
      <pre id="draft-body-${d.id}">${esc(d.body)}</pre>
    </div>`).join('');
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const text = document.getElementById(`draft-body-${b.dataset.copy}`).textContent;
    try { await navigator.clipboard.writeText(text); toast('Draft copied to clipboard'); }
    catch { toast('Copy failed — select the text manually'); }
  }));
}

/* --------------------------------- Init ----------------------------------- */
async function refresh() {
  await Promise.all([loadApps(), loadRuns(), loadDrafts()]);
}
showView((location.hash || '#dashboard').slice(1) in { dashboard: 1, how: 1, followups: 1 } ? location.hash.slice(1) : 'dashboard');
refresh().catch((err) => alert(`Could not load data: ${err.message}`));
