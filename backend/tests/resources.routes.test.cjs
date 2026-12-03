const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createResourceRouter } = require('../routes/resources.cjs');

test('read-only resource routes call existing service with active-only filtering and no-store', async t => {
  const calls = [];
  const rows = [{ id: 1, name: 'Test library', building: 'Test building', category: 'Study area', is_active: 1 }];
  const service = {
    getAllResources: async options => { calls.push(options); return rows; },
    getResourceById: async (id, options) => { calls.push([id, options]); return id === 1 ? rows[0] : null; },
  };
  const app = express();
  app.use('/api/resources', createResourceRouter(service));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const list = await fetch(`${base}/api/resources?includeInactive=true`);
  assert.equal(list.status, 200);
  assert.equal(list.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await list.json(), rows);
  const detail = await fetch(`${base}/api/resources/1`);
  assert.deepEqual(await detail.json(), rows[0]);
  assert.equal((await fetch(`${base}/api/resources/2`)).status, 404);
  assert.equal((await fetch(`${base}/api/resources/invalid`)).status, 400);
  assert.equal((await fetch(`${base}/api/resources/4294967296`)).status, 400);
  assert.equal((await fetch(`${base}/api/resources/1`, { method: 'DELETE' })).status, 404);
  assert.deepEqual(calls, [{ includeInactive: false }, [1, { includeInactive: false }], [2, { includeInactive: false }]]);
});

test('resource failures produce generic errors rather than fabricated collections', async t => {
  const service = { getAllResources: async () => { throw Error('private database details'); }, getResourceById: async () => { throw Error('private database details'); } };
  const app = express(); app.use('/api/resources', createResourceRouter(service));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  for (const suffix of ['', '/1']) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/resources${suffix}`);
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /private database/);
  }
});
