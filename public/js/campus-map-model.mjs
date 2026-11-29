import { filterResources, normalizeFilters } from './directory-model.mjs';

// Group the active directory records; do not create buildings, coordinates,
// routes, distances or favorable availability claims from the sample layout.
export function groupBuildings(resources) {
  const groups = new Map();
  for (const resource of resources) {
    if (!resource.active || typeof resource.building !== 'string' || !resource.building.trim()) continue;
    if (!groups.has(resource.building)) groups.set(resource.building, []);
    groups.get(resource.building).push(resource);
  }
  return [...groups].map(([name, resources]) => ({ name, resources }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function selectedBuildingResources(resources, input, saved = []) {
  const filters = normalizeFilters(input);
  if (!filters.building) return { building: '', total: 0, matches: [] };
  return {
    building: filters.building,
    total: resources.filter(resource => resource.active && resource.building === filters.building).length,
    matches: filterResources(resources, filters, saved),
  };
}
