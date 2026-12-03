import { categories } from './directory-model.mjs';
import { groupBuildings, selectedBuildingResources } from './campus-map-model.mjs';

const buildingArt = `<svg viewBox="0 0 120 95" fill="none" aria-hidden="true">
  <ellipse cx="60" cy="82" rx="49" ry="10" fill="currentColor" opacity=".1"/>
  <path d="m17 37 42-24 44 25-43 25Z" fill="#dae6d4" stroke="currentColor" stroke-width="1.6"/>
  <path d="m17 37 43 26v22L17 60Z" fill="#e9eee0" stroke="currentColor" stroke-width="1.6"/>
  <path d="m60 63 43-25v23L60 85Z" fill="#b8cdb1" stroke="currentColor" stroke-width="1.6"/>
  <path d="m29 37 30-17 32 18-31 18Z" fill="#9cb695"/>
  <path d="m28 49 8 5v13l-8-5Zm16 9 8 5v13l-8-5Zm27 7 8-5v13l-8 5Zm16-9 8-5v13l-8 5Z" fill="currentColor" opacity=".65"/>
</svg>`;

export function createCampusMap({ onSelectBuilding, onClearOtherFilters }) {
  const $ = selector => document.querySelector(selector);
  const buttons = new Map();
  let names = [];

  $('#campus-buildings').addEventListener('click', event => {
    const button = event.target.closest('[data-map-building]');
    if (button) onSelectBuilding(button.dataset.mapBuilding);
  });
  function restoreBuildingFocus() {
    const selected = [...buttons.values()].find(({ button }) => button.getAttribute('aria-pressed') === 'true');
    return selected?.button || buttons.values().next().value?.button;
  }
  $('#map-clear-building').addEventListener('click', () => {
    const previous = restoreBuildingFocus();
    onSelectBuilding('');
    previous?.focus({ preventScroll: true });
  });
  $('#map-clear-other-filters').addEventListener('click', () => {
    onClearOtherFilters();
    restoreBuildingFocus()?.focus({ preventScroll: true });
  });

  return {
    render({ resources, filters, saved, loadState }) {
      const groups = groupBuildings(resources);
      const nextNames = groups.map(group => group.name);
      const ready = loadState === 'ready';
      const selection = selectedBuildingResources(resources, filters, saved);
      const hasOtherFilters = Boolean(filters.query || filters.category !== 'all' || filters.savedOnly);
      $('#map-summary').textContent = ready ? `${groups.length} ${groups.length === 1 ? 'building' : 'buildings'} · ${groups.reduce((total, group) => total + group.resources.length, 0)} listed resources` : loadState === 'loading' ? 'Loading buildings…' : 'Buildings unavailable';
      $('#campus-buildings').setAttribute('aria-busy', String(loadState === 'loading'));
      $('#map-state').hidden = ready && groups.length > 0;
      $('#map-state').textContent = !ready ? loadState === 'loading' ? 'Loading campus buildings…' : 'Map resources are unavailable. Try reloading the resource directory below.' : 'There are no buildings with active resources to show yet.';
      $('#campus-map-canvas').hidden = !ready || groups.length === 0;

      // Keep building button nodes stable while counts/filters change, so
      // keyboard focus stays on the selected building after a rerender.
      if (JSON.stringify(nextNames) !== JSON.stringify(names)) {
        buttons.clear();
        const nodes = groups.map(group => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'map-building';
          button.dataset.mapBuilding = group.name;
          button.setAttribute('aria-controls', 'map-resources resource-grid');
          const art = document.createElement('span');
          art.className = 'map-building-art';
          art.innerHTML = buildingArt;
          const label = document.createElement('span');
          label.className = 'map-building-name';
          label.textContent = group.name;
          const count = document.createElement('span');
          count.className = 'map-building-count';
          button.append(art, label, count);
          buttons.set(group.name, { button, count });
          return button;
        });
        $('#campus-buildings').replaceChildren(...nodes);
        names = nextNames;
      }
      for (const group of groups) {
        const { button, count } = buttons.get(group.name);
        button.setAttribute('aria-pressed', String(group.name === filters.building));
        count.textContent = `${group.resources.length} ${group.resources.length === 1 ? 'resource' : 'resources'}`;
      }

      $('#map-selection-title').textContent = selection.building || 'Choose a building.';
      $('#map-selection-description').textContent = !ready ? 'Building resources will appear when the directory is ready.' : selection.building ? `${selection.matches.length} of ${selection.total} listed resources match your current filters.` : 'Select a building on the sample layout to see its resources and filter the directory.';
      $('#map-clear-building').hidden = !selection.building;
      $('#map-view-directory').hidden = !ready || !selection.building;
      $('#map-clear-other-filters').hidden = !ready || !selection.building || !hasOtherFilters;
      $('#map-empty').hidden = !ready || !selection.building || selection.matches.length > 0;
      $('#map-empty').textContent = selection.total ? 'No resources match the current search, category, or saved-place filters.' : 'No active resources are currently listed for this building.';
      $('#map-resources').replaceChildren(...selection.matches.map(resource => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'map-resource-link';
        button.dataset.details = resource.id;
        button.textContent = resource.name;
        const category = document.createElement('span');
          category.textContent = `${categories.find(category => category.id === resource.category).singular} · Estimated: ${resource.condition}`;
        item.append(button, category);
        return item;
      }));
    },
  };
}
