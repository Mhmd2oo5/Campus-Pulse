export const statusPreferences = Object.freeze({
  study: ['Quiet', 'Moderate', 'Crowded'],
  labs: ['Many computers free', 'Some computers free', 'Full'],
  printers: ['Working', 'Low paper or toner', 'Out of order'],
  food: ['Short wait', 'Moderate wait', 'Long wait'],
});
export const unknownStatus = () => ({ status: 'Unknown', estimatedCondition: null, score: null, confidence: 'None', activeReportCount: 0, latestReportMinutesAgo: null, breakdown: [] });
const conditions = { 'Study area': statusPreferences.study, 'Computer lab': statusPreferences.labs, Printer: statusPreferences.printers, Cafeteria: statusPreferences.food };

// The API rounds ages down to whole minutes. Expire conservatively in the
// final minute, and never retain an estimate past one refresh interval.
export function statusSnapshot(payload, now = Date.now()) {
  if (payload?.expiryMinutes !== 120 || !Array.isArray(payload.resources)) throw new TypeError('Invalid status response.');
  const result = new Map();
  for (const row of payload.resources) {
    if (!row || !/^[1-9]\d*$/.test(String(row.resourceId))) throw new TypeError('Invalid status resource.');
    const id = String(row.resourceId);
    if (result.has(id)) throw new TypeError('Duplicate status resource.');
    const known = ['Favorable', 'Moderate', 'Unfavorable'].includes(row.status) &&
      typeof row.score === 'number' && Number.isFinite(row.score) && row.score >= 0 && row.score <= 100 &&
      typeof row.latestReportMinutesAgo === 'number' && row.latestReportMinutesAgo >= 0 && row.latestReportMinutesAgo < 119 &&
      Number.isInteger(row.activeReportCount) && row.activeReportCount > 0 && conditions[row.category]?.includes(row.estimatedCondition);
    result.set(id, {
      ...(known ? row : unknownStatus()), category: row.category,
      breakdown: known && Array.isArray(row.breakdown) ? row.breakdown.filter(item => typeof item.condition === 'string' && Number.isFinite(item.weightShare) && item.weightShare >= 0 && item.weightShare <= 100) : [],
      receivedAt: now, expiresAt: known ? now + Math.min(60000, (119 - row.latestReportMinutesAgo) * 60000) : now,
    });
  }
  return result;
}
export function currentStatus(snapshot, resource, now = Date.now()) {
  const row = snapshot.get(resource.id);
  return row && row.category === resource.databaseCategory && now < row.expiresAt ? row : unknownStatus();
}
export function rankRecommendations(resources, { category, building = 'all', preference }, snapshot, now = Date.now()) {
  if (!statusPreferences[category]?.includes(preference)) return [];
  return resources.filter(resource => resource.active && resource.category === category && (building === 'all' || resource.building === building))
    .map(resource => {
      const estimate = currentStatus(snapshot, resource, now);
      const share = estimate.breakdown.find(item => item.condition === preference)?.weightShare ?? 0;
      return { ...resource, estimate, preferenceShare: share, matchScore: estimate.score === null ? null : Math.round(share * .7 + estimate.score * .3) };
    }).sort((a, b) => (a.matchScore === null) - (b.matchScore === null) || (b.matchScore ?? 0) - (a.matchScore ?? 0) ||
      (a.estimate.latestReportMinutesAgo ?? Infinity) - (b.estimate.latestReportMinutesAgo ?? Infinity) || a.name.localeCompare(b.name));
}
