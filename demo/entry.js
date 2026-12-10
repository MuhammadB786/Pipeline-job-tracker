'use strict';
/* Wires the shared routes to the browser data layer and exposes them to app.js. */
const db = require('./db');
const engine = require('./engine');
const routes = require('./routes')(db, engine);

window.PipelineDemo = {
  request(method, path, body) {
    const result = routes.handle(method, path, body || {});
    return result || { status: 404, body: { error: 'Not found.' } };
  },
  reset() { db.reset(); window.location.reload(); },
};
