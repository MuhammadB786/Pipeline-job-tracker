'use strict';
/**
 * In-browser data layer for the static demo. Same API as db.js, backed by
 * localStorage, so every visitor gets a private copy of the sample data that
 * nobody else can see or change.
 */
const { makeDocImpl, sampleApplications } = require('./db-core');

const KEY = 'pipeline-demo-v1';
const storage = (() => {
  try { const s = window.localStorage; s.setItem(KEY + ':probe', '1'); s.removeItem(KEY + ':probe'); return s; }
  catch { return null; } // private mode or storage blocked: keep data in memory for this tab
})();

const impl = makeDocImpl(
  () => { if (!storage) return null; try { return JSON.parse(storage.getItem(KEY) || 'null'); } catch { return null; } },
  (data) => { if (storage) storage.setItem(KEY, JSON.stringify(data)); },
);
impl.backend = storage ? 'your browser (localStorage)' : 'this tab only (memory)';
impl.dataset = 'sample';

function seedIfEmpty() {
  if (impl.countApps() > 0) return;
  for (const s of sampleApplications()) impl.createApp(s);
}
seedIfEmpty();
impl.seedIfEmpty = seedIfEmpty;
impl.reset = () => { if (storage) storage.removeItem(KEY); };
module.exports = impl;
