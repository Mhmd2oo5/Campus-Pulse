const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let model, createAdminSource;
before(async () => {
  model = await import('../../public/js/admin-model.mjs');
  ({ createAdminSource } = await import('../../public/js/admin-source.mjs'));
});
const fields = overrides => ({ name: ' Reading room ', building: ' Library ', category: 'Study area', tags: '', openingHour: '', closingHour: '', maxCapacity: '', currentCondition: '', latitude: '', longitude: '', isActive: '1', ...overrides });
const row = overrides => ({ id: 21, name: 'Reading room', building: 'Library', category: 'Study area', tags: null, opening_hour: null, closing_hour: null, max_capacity: null, current_condition: null, latitude: null, longitude: null, is_active: 1, ...overrides });
const report = overrides => ({ id: 41, resource_id: 21, reported_condition: 'Quiet', comment: null, is_moderated: 0, author_first_name: 'Student', author_last_name: 'Example', created_at: '2026-11-29T10:00:00Z', confirm_count: '0', dispute_count: 0, ...overrides });
const api = overrides => ({ getSession: async () => ({ is_admin: 1 }), getAllResources: async () => [row()], getAllReports: async () => [report()], ...overrides });

test('resource forms use exact database categories and nullable service arguments', () => {
  const result = model.validateResource(fields({ maxCapacity: '0', latitude: '0', longitude: '-35.123456', openingHour: '23:45:37', closingHour: '02:00' }));
  assert.equal(result.valid, true);
  assert.equal(result.fields.name, 'Reading room');
  assert.equal(result.fields.tags, null);
  assert.equal(result.fields.currentCondition, null);
  assert.equal(result.fields.maxCapacity, 0);
  assert.equal(result.fields.latitude, 0);
  assert.equal(result.fields.openingHour, '23:45:37');
  assert.deepEqual(model.adminCategories, ['Study area', 'Computer lab', 'Printer', 'Cafeteria']);
});
test('resource validation enforces schema lengths, required fields and enum values', () => {
  const result = model.validateResource(fields({ name: ' ', building: 'x'.repeat(121), category: 'labs', tags: 'x'.repeat(256), currentCondition: 'x'.repeat(51) }));
  assert.equal(result.valid, false);
  assert.deepEqual(Object.keys(result.errors).sort(), ['building', 'category', 'currentCondition', 'name', 'tags']);
  assert.equal(model.validateResource(fields({ name: 'x'.repeat(150), building: 'x'.repeat(120), tags: 'x'.repeat(255), currentCondition: 'x'.repeat(50) })).valid, true);
});
test('invalid capacity, time, coordinates and boolean values are rejected', () => {
  for (const maxCapacity of [-1, 1.5, 4294967296, '1e3', '0x10', false, 'NaN']) assert.ok(model.validateResource(fields({ maxCapacity })).errors.maxCapacity);
  for (const openingHour of ['24:00', '12:99', 'abc']) assert.ok(model.validateResource(fields({ openingHour })).errors.openingHour);
  for (const latitude of [91, -91, '0.1234567', false, Infinity]) assert.ok(model.validateResource(fields({ latitude })).errors.latitude);
  for (const longitude of [181, -181, 'NaN']) assert.ok(model.validateResource(fields({ longitude })).errors.longitude);
  for (const isActive of ['false', 'true', null, {}, 2]) assert.ok(model.validateResource(fields({ isActive })).errors.isActive);
  assert.equal(model.validateResource(fields({ latitude: '-90', longitude: '180', maxCapacity: '4294967295' })).valid, true);
});
test('read-side resource fields map to write-side camelCase without losing seconds or inactive status', () => {
  const resource = model.resourceFromRow(row({ is_active: '0', opening_hour: '08:30:25', max_capacity: 0, latitude: '-33.123456' }));
  assert.equal(resource.id, '21');
  assert.equal(resource.isActive, false);
  assert.equal(resource.openingHour, '08:30:25');
  assert.equal(resource.maxCapacity, 0);
  assert.equal(resource.latitude, -33.123456);
  assert.equal(resource.currentCondition, null);
  assert.ok(!Object.hasOwn(resource, 'description'));
});
test('report rows retain moderation, counts, comments and unknown resource ids', () => {
  const item = model.reportFromRow(report({ resource_id: 99, is_moderated: '1', comment: '<script>sample</script>' }));
  assert.equal(item.resourceId, '99');
  assert.equal(item.moderated, true);
  assert.equal(item.confirms, 0);
  assert.equal(item.author, 'Student Example');
  assert.equal(item.comment, '<script>sample</script>');
  for (const overrides of [{ id: 0 }, { resource_id: null }, { is_moderated: 'false' }, { confirm_count: -1 }, { reported_condition: '' }]) assert.throws(() => model.reportFromRow(report(overrides)));
  assert.throws(() => model.uniqueRows([row(), row()], model.resourceFromRow));
});
test('resource and moderation filters compose without changing data', () => {
  const data = model.previewData(), snapshot = JSON.stringify(data);
  assert.equal(model.filterAdminResources(data.resources, { category: 'Cafeteria', status: 'inactive', query: 'science' }).length, 1);
  assert.equal(model.filterAdminResources(data.resources, { query: 'no match' }).length, 0);
  assert.equal(model.filterAdminReports(data.reports, data.resources).length, 3);
  assert.equal(model.filterAdminReports(data.reports, data.resources, { status: 'moderated', query: 'paper' }).length, 1);
  assert.equal(JSON.stringify(data), snapshot);
});
test('default preview loads independent sample copies and makes no network requests', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw Error('No network allowed'); };
  try {
    const source = createAdminSource();
    assert.equal(source.mode, 'preview');
    const data = await source.load();
    assert.equal(data.resources.length, 12);
    assert.equal(data.resources.filter(item => item.isActive).length, 11);
    assert.equal(data.reports.length, 5);
    data.resources[0].name = 'Mutated copy';
    assert.notEqual((await source.load()).resources[0].name, 'Mutated copy');
  } finally { globalThis.fetch = originalFetch; }
});
test('preview add/edit/status/moderation last for one source instance only', async () => {
  const source = createAdminSource();
  const added = await source.saveResource(null, fields());
  assert.match(added.id, /^preview-resource-/);
  const edited = await source.saveResource(added.id, fields({ name: 'Edited' }));
  assert.equal(edited.name, 'Edited');
  await source.setResourceActiveStatus(added.id, false);
  const reportId = (await source.load()).reports[0].id;
  await source.setReportModerated(reportId, true);
  const data = await source.load();
  assert.equal(data.resources.length, 13);
  assert.equal(data.resources.at(-1).isActive, false);
  assert.equal(data.reports[0].moderated, true);
  assert.equal(data.resources[0].currentCondition, null);
  assert.equal((await createAdminSource().load()).resources.length, 12);
  await assert.rejects(source.saveResource('missing', fields()), { code: 'missing' });
  await assert.rejects(source.setReportModerated('missing', true), { code: 'missing' });
  await assert.rejects(source.saveResource(null, fields({ name: '' })), { code: 'validation' });
});
test('server mode requires an authenticated admin session and never reads on denial', async () => {
  for (const session of [null, { is_admin: 0 }, { is_admin: 'true' }, { is_admin: 2 }, { isAdmin: true }]) {
    let reads = 0;
    const source = createAdminSource(api({ getSession: async () => session, getAllResources: async () => { reads++; return []; } }));
    assert.equal(source.mode, 'server');
    assert.equal(source.can('createResource'), false);
    await assert.rejects(source.load(), { code: 'forbidden' });
    assert.equal(reads, 0);
    await assert.rejects(source.saveResource(null, fields()), { code: 'unavailable' });
  }
});
test('partial configurations, rejected reads and malformed collections never become previews', async () => {
  await assert.rejects(createAdminSource({ createResource: async () => row() }).load(), { code: 'unavailable' });
  const source = createAdminSource(api({ getAllReports: null, createResource: async () => row() }));
  await assert.rejects(source.load(), { code: 'unavailable' });
  assert.equal(source.can('createResource'), false);
  await assert.rejects(createAdminSource(api({ getAllResources: async () => '<html>' })).load(), TypeError);
  await assert.rejects(createAdminSource(api({ getAllReports: async () => { throw Error('Unavailable'); } })).load(), /Unavailable/);
  const data = await createAdminSource(api({ getAllResources: async () => [], getAllReports: async () => [] })).load();
  assert.deepEqual(data, { resources: [], reports: [] });
});
test('server reads include inactive resources and moderated reports; missing writes stay unavailable', async () => {
  const calls = [];
  const source = createAdminSource(api({
    getSession: async options => { assert.ok(options.signal instanceof AbortSignal); return { is_admin: '1' }; },
    getAllResources: async options => { calls.push(options); return [row({ is_active: 0 })]; },
    getAllReports: async options => { calls.push(options); return [report({ is_moderated: 1 })]; },
  }));
  const data = await source.load();
  assert.equal(data.resources[0].isActive, false);
  assert.equal(data.reports[0].moderated, true);
  assert.deepEqual(calls, [{ includeInactive: true }, { includeModerated: true }]);
  assert.equal(source.can('updateResource'), false);
  await assert.rejects(source.setResourceActiveStatus('21', false), { code: 'unavailable' });
  await assert.rejects(source.setReportModerated('41', true), { code: 'unavailable' });
});
test('server writes receive schema-aligned arguments and require confirmed matching records', async () => {
  const calls = [];
  const source = createAdminSource(api({
    createResource: async payload => { calls.push(payload); return row(); },
    updateResource: async (id, payload) => { calls.push([id, payload]); return row({ name: payload.name }); },
    setResourceActiveStatus: async (id, active) => row({ id, is_active: active }),
    setReportModerated: async (id, moderated) => report({ id, is_moderated: moderated }),
  }));
  await assert.rejects(source.saveResource(null, fields()), { code: 'unavailable' });
  await source.load();
  assert.equal((await source.saveResource(null, fields())).id, '21');
  assert.equal((await source.saveResource('21', fields({ name: 'Updated' }))).name, 'Updated');
  assert.equal(calls[0].isActive, true);
  assert.equal(calls[0].openingHour, null);
  assert.ok(!Object.hasOwn(calls[0], 'createdBy'));
  assert.equal((await source.setResourceActiveStatus('21', false)).isActive, false);
  assert.equal((await source.setReportModerated('41', true)).moderated, true);
  const invalid = createAdminSource(api({ updateResource: async () => row({ id: 22 }), setReportModerated: async () => true, setResourceActiveStatus: async () => row() }));
  await invalid.load();
  await assert.rejects(invalid.saveResource('21', fields()), { code: 'invalid' });
  await assert.rejects(invalid.setResourceActiveStatus('21', false), { code: 'invalid' });
  await assert.rejects(invalid.setReportModerated('41', true), TypeError);
});
test('server timeouts and cancellation stop loading without granting mutation capability', async () => {
  let aborted = false;
  const source = createAdminSource(api({ getSession: ({ signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); }), createResource: async () => row() }), { timeoutMs: 15 });
  await assert.rejects(source.load(), { code: 'timeout' });
  assert.equal(aborted, true);
  assert.equal(source.can('createResource'), false);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(source.load({ signal: controller.signal }), { code: 'canceled' });
});
test('lost session and failed reload revoke previously available write controls', async () => {
  let session = { is_admin: true };
  const source = createAdminSource(api({ getSession: async () => session, createResource: async () => row() }));
  await source.load();
  assert.equal(source.can('createResource'), true);
  session = null;
  await assert.rejects(source.load(), { code: 'forbidden' });
  assert.equal(source.can('createResource'), false);
});
