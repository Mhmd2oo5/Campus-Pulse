const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let model;
before(async () => { model = await import('../../public/js/student-status.mjs'); });
const now = 1000000;
const resource = (id, overrides = {}) => ({ id: String(id), name: `Resource ${id}`, category: 'study', databaseCategory: 'Study area', building: 'Library', active: true, ...overrides });
const status = (id, overrides = {}) => ({ resourceId: id, category: 'Study area', status: 'Favorable', estimatedCondition: 'Quiet', score: 100, confidence: 'High', activeReportCount: 2, latestReportMinutesAgo: 5, breakdown: [{ condition: 'Quiet', weightShare: 100 }], ...overrides });
const snapshot = rows => model.statusSnapshot({ expiryMinutes: 120, resources: rows }, now);

test('only current, report-backed estimates can be favorable; zero stays known', () => {
  const data = snapshot([status(1), status(2, { score: 0, status: 'Unfavorable', estimatedCondition: 'Crowded' })]);
  assert.equal(model.currentStatus(data, resource(1), now).status, 'Favorable');
  assert.equal(model.currentStatus(data, resource(2), now).score, 0);
  assert.equal(model.currentStatus(data, resource(3), now).score, null);
  assert.equal(model.currentStatus(data, resource(1, { databaseCategory: 'Printer' }), now).status, 'Unknown');
});
test('unknown, expired, future, unreported and malformed scores never become favorable', () => {
  for (const overrides of [{ status: 'Unknown' }, { estimatedCondition: 'Unknown' }, { latestReportMinutesAgo: 121 }, { latestReportMinutesAgo: 119 }, { latestReportMinutesAgo: -1 }, { activeReportCount: 0 }, { score: null }, { score: '100' }, { score: NaN }, { score: 101 }]) {
    assert.equal(model.currentStatus(snapshot([status(1, overrides)]), resource(1), now).score, null);
  }
  assert.equal(model.currentStatus(snapshot([status(1)]), resource(1), now + 60000).status, 'Unknown');
});
test('ranking composes active category/building/preference and places Unknown after known zero', () => {
  const rows = [resource(1), resource(2), resource(3), resource(4, { active: false }), resource(5, { building: 'Elsewhere' }), resource(6, { category: 'food' })];
  const data = snapshot([status(1), status(2, { status: 'Unfavorable', score: 0, estimatedCondition: 'Crowded', breakdown: [{ condition: 'Crowded', weightShare: 100 }] })]);
  const ranked = model.rankRecommendations(rows, { category: 'study', building: 'Library', preference: 'Quiet' }, data, now);
  assert.deepEqual(ranked.map(item => item.id), ['1', '2', '3']);
  assert.equal(ranked[0].matchScore, 100);
  assert.equal(ranked[1].matchScore, 0);
  assert.equal(ranked[2].matchScore, null);
  assert.deepEqual(model.rankRecommendations(rows, { category: 'study', preference: 'Working' }, data, now), []);
});
test('a category-specific preference changes ranking using declared 70/30 formula', () => {
  const data = snapshot([status(1), status(2, { status: 'Unfavorable', score: 0, estimatedCondition: 'Crowded', breakdown: [{ condition: 'Crowded', weightShare: 100 }] })]);
  const items = [resource(1), resource(2)];
  const before = JSON.stringify(items);
  const ranked = model.rankRecommendations(items, { category: 'study', preference: 'Crowded' }, data, now);
  assert.deepEqual(ranked.map(item => item.id), ['2', '1']);
  assert.deepEqual(ranked.map(item => item.matchScore), [70, 30]);
  assert.equal(JSON.stringify(items), before);
});
test('all UI preferences match existing backend condition options', () => {
  const backend = require('../../backend/services/statusModel.cjs');
  for (const [key, category] of Object.entries({ study: 'Study area', labs: 'Computer lab', printers: 'Printer', food: 'Cafeteria' })) {
    assert.deepEqual(model.statusPreferences[key], backend.getConditionOptions(category).map(item => item.value));
  }
  assert.throws(() => model.statusSnapshot({ resources: [] }), TypeError);
  assert.throws(() => snapshot([status(1), status(1)]), TypeError);
});
