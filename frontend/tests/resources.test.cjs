const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let adapter, model, createResourceSource;
before(async () => {
  adapter = await import('../../public/js/resource-adapter.mjs');
  model = await import('../../public/js/directory-model.mjs');
  ({ createResourceSource } = await import('../../public/js/resource-source.mjs'));
});

const row = overrides => ({ id: 101, name: 'Library desks', building: 'Library', category: 'Study area', tags: 'Quiet, Wi-Fi, Quiet', opening_hour: '08:30:00', closing_hour: '22:00:00', max_capacity: 40, current_condition: 'Quiet', latitude: '33.900000', longitude: '35.480000', is_active: 1, ...overrides });
const options = overrides => ({ listUrl: '/fixture-rows.json', baseUrl: 'https://campus.test/', ...overrides });

test('frontend category names match the checked-in database enum', () => {
  const schema = fs.readFileSync(path.join(__dirname, '../../backend/sql/schema.sql'), 'utf8');
  const values = schema.match(/category ENUM\(([^)]+)\)/)[1].split(',').map(value => value.trim().replaceAll("'", ''));
  assert.deepEqual(model.categories.map(category => category.singular), values);
});

test('all database categories map to existing UI filters', () => {
  for (const category of model.categories) {
    const resource = adapter.normalizeResourceRow(row({ category: category.singular }));
    assert.equal(resource.category, category.id);
    assert.equal(model.normalizeFilters({ category: category.singular }).category, category.id);
  }
});

test('resource service fields normalize without inventing descriptions, floors or freshness', () => {
  const resource = adapter.normalizeResourceRow(row());
  assert.equal(resource.id, '101');
  assert.equal(resource.location, 'Library');
  assert.deepEqual(resource.features, ['Quiet', 'Wi-Fi']);
  assert.equal(resource.openingHours, '08:30 – 22:00');
  assert.equal(resource.capacity, '40');
  assert.equal(resource.condition, 'Quiet');
  assert.equal(resource.source, 'database');
  assert.equal(resource.latitude, 33.9);
  assert.equal(resource.longitude, 35.48);
  assert.equal(resource.description, 'No description has been provided for this resource.');
  assert.equal(resource.reportedAt, undefined);
  assert.equal(resource.score, undefined);
});

test('null and zero fields stay distinct; MySQL boolean representations are handled', () => {
  for (const is_active of [false, 0, '0']) assert.equal(adapter.normalizeResourceRow(row({ is_active })).active, false);
  for (const is_active of [true, 1, '1']) assert.equal(adapter.normalizeResourceRow(row({ is_active })).active, true);
  const resource = adapter.normalizeResourceRow(row({ max_capacity: 0, tags: null, current_condition: null, latitude: null, longitude: '' }));
  assert.equal(resource.capacity, '0');
  assert.equal(resource.condition, 'Unknown');
  assert.deepEqual(resource.features, []);
  assert.equal(resource.latitude, null);
  assert.equal(resource.longitude, null);
  assert.equal(adapter.normalizeResourceRow(row({ max_capacity: null })).capacity, 'Not provided');
  for (const current_condition of ['', ' ', 'UNKNOWN']) assert.equal(adapter.normalizeResourceRow(row({ current_condition })).condition, 'Unknown');
});

test('opening hours handle midnight, partial records and overnight closing', () => {
  assert.equal(adapter.openingHours('00:00:00', '02:00:00'), '00:00 – 02:00');
  assert.equal(adapter.openingHours('22:00:00', '02:00:00'), '22:00 – 02:00 (next day)');
  assert.equal(adapter.openingHours('08:00:00', null), 'Opens at 08:00 · closing time not provided');
  assert.equal(adapter.openingHours(null, '18:00:00'), 'Closes at 18:00 · opening time not provided');
  assert.equal(adapter.openingHours('25:00:00', null), 'Not provided');
});

test('invalid records and duplicate identities fail instead of silently losing data', () => {
  for (const value of [null, [], row({ id: 0 }), row({ id: '1\" onclick=alert(1)' }), row({ id: true }), row({ category: 'Other' }), row({ building: '' }), row({ is_active: 'false' })]) assert.throws(() => adapter.normalizeResourceRow(value));
  assert.throws(() => adapter.normalizeResourceRows({ resources: [row()] }));
  assert.throws(() => adapter.normalizeResourceRows([row(), row({ id: '101' })]));
});

test('database records preserve search, inactive filtering, saved view and unknown recommendations', () => {
  const resources = adapter.normalizeResourceRows([row({ current_condition: null }), row({ id: 102, is_active: '0' })]);
  assert.equal(model.filterResources(resources, { query: 'wi-fi', category: 'Study area' }).length, 1);
  assert.equal(model.filterResources(resources, { savedOnly: true }, ['101']).length, 1);
  assert.deepEqual(model.parseSaved('["101",101,"missing"]', resources), ['101']);
  assert.equal(model.recommendResources(resources, { category: 'study' })[0].condition, 'Unknown');
});

test('unconfigured source preserves twelve samples without any Fetch calls', async () => {
  const source = createResourceSource({ fetchImpl: () => { throw new Error('Unexpected request'); } });
  const resources = await source.loadResources();
  assert.equal(source.mode, 'sample');
  assert.equal(resources.length, 12);
  assert.equal((await source.loadResource('library-quiet', { resources })).source, 'sample');
});

test('configured list fetch returns normalized rows and accepts a genuinely empty list', async () => {
  let request;
  const source = createResourceSource(options({ fetchImpl: async (url, init) => { request = { url, init }; return Response.json([row()]); } }));
  assert.equal((await source.loadResources())[0].id, '101');
  assert.equal(request.init.credentials, 'same-origin');
  assert.equal(request.init.headers.Accept, 'application/json');
  const empty = createResourceSource(options({ fetchImpl: async () => Response.json([]) }));
  assert.deepEqual(await empty.loadResources(), []);
});

test('HTTP, non-JSON and invalid payload errors never masquerade as sample or empty results', async () => {
  for (const response of [new Response('Unavailable', { status: 503 }), new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }), new Response('{', { headers: { 'content-type': 'application/json' } }), Response.json({ message: 'error' }), Response.json([row({ category: 'Other' })])]) {
    const source = createResourceSource(options({ fetchImpl: async () => response }));
    await assert.rejects(source.loadResources());
  }
});

test('detail snapshot is reused without guessing a route', async () => {
  let calls = 0;
  const source = createResourceSource(options({ fetchImpl: async () => { calls++; return Response.json([row()]); } }));
  const resources = await source.loadResources();
  assert.equal((await source.loadResource('101', { resources })).condition, 'Quiet');
  assert.equal(calls, 1);
  assert.equal(source.detailAvailable, false);
});

test('configured details support changed conditions, missing resources and identity checks', async () => {
  const detailOptions = { ...options(), detailUrl: () => '/fixture-row.json' };
  let response = () => Response.json(row({ current_condition: 'Crowded' }));
  const source = createResourceSource({ ...detailOptions, fetchImpl: async () => response() });
  assert.equal((await source.loadResource('101')).condition, 'Crowded');
  response = () => new Response('', { status: 404 });
  assert.equal(await source.loadResource('101'), null);
  response = () => Response.json(row({ id: 102 }));
  await assert.rejects(source.loadResource('101'));
});

test('timeout and caller cancellation abort outstanding requests', async () => {
  const fetchImpl = async (url, { signal }) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(new Error('Aborted'));
    signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
  });
  await assert.rejects(createResourceSource(options({ timeoutMs: 15, fetchImpl })).loadResources());
  const controller = new AbortController();
  const pending = createResourceSource(options({ fetchImpl })).loadResources({ signal: controller.signal });
  controller.abort();
  await assert.rejects(pending);
});

test('URL configuration cannot send campus requests to another origin', async () => {
  let called = false;
  const source = createResourceSource(options({ listUrl: 'https://another.test/rows.json', fetchImpl: async () => { called = true; } }));
  await assert.rejects(source.loadResources());
  assert.equal(called, false);
});
