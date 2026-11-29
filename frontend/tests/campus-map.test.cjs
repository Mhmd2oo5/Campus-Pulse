const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let model, map, adapter;
before(async () => {
  model = await import('../../public/js/directory-model.mjs');
  map = await import('../../public/js/campus-map-model.mjs');
  adapter = await import('../../public/js/resource-adapter.mjs');
});

test('sample map groups all twelve active resources into six existing buildings', () => {
  const groups = map.groupBuildings(model.resources);
  assert.equal(groups.length, 6);
  assert.equal(groups.reduce((total, group) => total + group.resources.length, 0), 12);
  assert.equal(groups.find(group => group.name === 'Main Library').resources.length, 3);
  assert.deepEqual(groups.map(group => group.name), groups.map(group => group.name).toSorted((a, b) => a.localeCompare(b)));
});

test('building filtering composes with search, category, saved places and sorting', () => {
  const input = { building: 'Main Library', category: 'printers', query: 'document', savedOnly: true, sort: 'name' };
  assert.deepEqual(model.filterResources(model.resources, input, ['library-print', 'student-print']).map(resource => resource.id), ['library-print']);
  assert.equal(model.filterResources(model.resources, { ...input, building: 'Engineering Building' }, ['library-print']).length, 0);
  assert.equal(model.filterResources(model.resources, { building: '' }).length, 12);
});

test('selected building exposes total listings separately from filtered matches', () => {
  const selection = map.selectedBuildingResources(model.resources, { building: 'Main Library', category: 'study' });
  assert.equal(selection.total, 3);
  assert.equal(selection.matches.length, 2);
  assert.ok(selection.matches.every(resource => resource.building === selection.building));
  assert.deepEqual(map.selectedBuildingResources(model.resources, {}), { building: '', total: 0, matches: [] });
});

test('unknown buildings and saved/category mismatches remain honest empty results', () => {
  const selection = map.selectedBuildingResources(model.resources, { building: 'Unlisted building' });
  assert.equal(selection.total, 0);
  assert.deepEqual(selection.matches, []);
  assert.equal(map.selectedBuildingResources(model.resources, { building: 'Main Library', savedOnly: true }, ['computing-lab']).matches.length, 0);
  assert.equal(map.selectedBuildingResources(model.resources, { building: 'Main Library', category: 'labs' }).matches.length, 0);
});

test('inactive resources never create a map building or increase its count', () => {
  const resources = [...model.resources, { ...model.resources[0], id: 'inactive', building: 'Closed building', active: false }];
  assert.equal(map.groupBuildings(resources).length, 6);
  const inactive = [{ ...model.resources[0], active: false }];
  assert.deepEqual(map.groupBuildings(inactive), []);
  assert.deepEqual(map.groupBuildings([]), []);
});

test('database building names group dynamically without invented coordinates or sample buildings', () => {
  const rows = [
    { id: 1, name: 'A', building: 'Library Annex', category: 'Study area', is_active: 1 },
    { id: 2, name: 'B', building: 'Library', category: 'Printer', is_active: 1 },
    { id: 3, name: 'C', building: 'Library Annex', category: 'Computer lab', is_active: '1' },
    { id: 4, name: 'D', building: 'Inactive', category: 'Cafeteria', is_active: 0 },
  ];
  const resources = adapter.normalizeResourceRows(rows);
  const groups = map.groupBuildings(resources);
  assert.deepEqual(groups.map(group => group.name), ['Library', 'Library Annex']);
  assert.equal(groups.find(group => group.name === 'Library Annex').resources.length, 2);
  assert.deepEqual(model.filterResources(resources, { building: 'Library' }).map(resource => resource.id), ['2']);
  assert.ok(groups.every(group => !Object.hasOwn(group, 'latitude') && !Object.hasOwn(group, 'longitude')));
});

test('building filter normalization handles URL values without broad coercion', () => {
  assert.equal(model.normalizeFilters({ building: '  Main Library  ' }).building, 'Main Library');
  for (const building of [null, 0, true, {}, []]) assert.equal(model.normalizeFilters({ building }).building, '');
  assert.equal(model.normalizeFilters({ building: 'x'.repeat(140) }).building.length, 120);
  const original = { query: 'library', category: 'Study area', building: 'Main Library' };
  const roundtrip = new URLSearchParams({ q: original.query, category: original.category, building: original.building });
  assert.equal(model.normalizeFilters({ query: roundtrip.get('q'), category: roundtrip.get('category'), building: roundtrip.get('building') }).building, 'Main Library');
});

test('map grouping and selection do not mutate directory records or infer favorable conditions', () => {
  const before = JSON.stringify(model.resources);
  const selection = map.selectedBuildingResources(model.resources, { building: 'Main Library', sort: 'name' });
  map.groupBuildings(model.resources);
  assert.equal(JSON.stringify(model.resources), before);
  assert.ok(selection.matches.every(resource => resource.condition === 'Unknown' && resource.score === undefined));
});
