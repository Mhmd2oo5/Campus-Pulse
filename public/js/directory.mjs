import { categories, normalizeFilters, filterResources, parseSaved } from './directory-model.mjs';
import { statusPreferences as preferences, statusSnapshot, currentStatus, rankRecommendations } from './student-status.mjs';
import { mountReportsPanel } from './reports.mjs';
import { apiRequest, onDataChanged } from './reporting-common.mjs';
import { resourceApi } from './resource-api-config.mjs';
import { createResourceSource } from './resource-source.mjs';
import { createCampusMap } from './campus-map.mjs';
import { groupBuildings } from './campus-map-model.mjs';

const $ = selector => document.querySelector(selector);
const icons = {
  book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/>',
  monitor: '<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8m-4-5v5"/>',
  printer: '<path d="M7 8V3h10v5M7 17H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-3"/><path d="M7 14h10v7H7zM17 11h1"/>',
  cup: '<path d="M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm13 1h2a3 3 0 0 1 0 6h-2M7 2v2m4-2v2m4-2v2"/>',
  pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  bookmark: '<path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.book}</svg>`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
let source = createResourceSource(resourceApi);
let resources = [];
let loadState = 'loading';
let listController;
let listVersion = 0;
let detailController;
let detailVersion = 0;
let detailId;
let reportsPanel;
let statuses = new Map();
let statusState = 'loading';
let statusController;
let statusVersion = 0;
let savedKey = 'cp_saved_resources';
let saved = [];
const memorySaved = new Map();
let filters = normalizeFilters();
let opener;
let openerArea;
let openerControl;
const scrollToDirectory = () => $('#directory').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
const campusMap = createCampusMap({
  onSelectBuilding: building => updateFilters({ building }),
  onClearOtherFilters: () => {
    $('#resource-search').value = '';
    updateFilters({ query: '', category: 'all', savedOnly: false });
  },
});

function readUrl() {
  const params = new URLSearchParams(location.search);
  filters = normalizeFilters({ query: params.get('q'), category: params.get('category'), sort: params.get('sort'), savedOnly: params.get('view') === 'saved', building: params.get('building') });
  $('#resource-search').value = filters.query;
  $('#sort-resources').value = filters.sort;
}

function writeUrl() {
  const url = new URL(location.href);
  for (const key of ['q', 'category', 'sort', 'view', 'building']) url.searchParams.delete(key);
  if (filters.query) url.searchParams.set('q', filters.query);
  if (filters.category !== 'all') url.searchParams.set('category', filters.category);
  if (filters.sort !== 'featured') url.searchParams.set('sort', filters.sort);
  if (filters.savedOnly) url.searchParams.set('view', 'saved');
  if (filters.building) url.searchParams.set('building', filters.building);
  history.replaceState(null, '', url);
}

function card(resource, compact = false) {
  const category = categories.find(item => item.id === resource.category);
  const isSaved = saved.includes(resource.id);
  const estimate = currentStatus(statuses, resource);
  const freshness = estimate.score === null ? 'No current valid reports' : `${estimate.activeReportCount} active reports · latest ${estimate.latestReportMinutesAgo} min ago · ${escape(estimate.confidence)} confidence`;
  return `<article class="resource-card${compact ? ' compact-card' : ''}">
    <div class="card-art art-${escape(resource.category)}"><img src="assets/${escape(resource.art)}.svg" alt="" loading="lazy" width="600" height="320"><span class="sample-badge">${resource.source === 'sample' ? 'Sample resource' : 'Resource illustration'}</span>
      <button class="save-button${isSaved ? ' is-saved' : ''}" type="button" data-save="${escape(resource.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? 'Unsave' : 'Save'} ${escape(resource.name)}">${icon('bookmark')}</button>
    </div>
    <div class="card-body"><p class="category-label text-${escape(resource.category)}">${icon(category.icon)}${escape(category.singular)}</p>
      <h3><button type="button" class="title-button" data-details="${escape(resource.id)}">${escape(resource.name)}</button></h3>
      <p class="resource-location">${icon('pin')}${escape(resource.location)}</p>
      <div class="feature-list">${resource.features.slice(0, 2).map(feature => `<span>${escape(feature)}</span>`).join('')}</div>
      <p class="estimate-freshness">${freshness}</p>
      ${compact ? `<p class="match-explanation">${resource.matchScore == null ? 'Unranked · Unknown is not favorable' : `Match ${resource.matchScore}/100 · ${resource.preferenceShare}% selected-condition share + favorable score ${estimate.score}/100`}</p>` : ''}
      <div class="card-bottom"><span class="status-pill status-${estimate.status.toLowerCase()}">Estimated: ${escape(estimate.estimatedCondition || estimate.status)}</span><button type="button" class="text-button" data-details="${escape(resource.id)}" aria-label="View details for ${escape(resource.name)}">View details</button></div>
    </div></article>`;
}

function render() {
  const ready = loadState === 'ready';
  const sample = source.mode === 'sample';
  const filtered = filterResources(resources, filters, saved);
  $('#directory-loading').hidden = loadState !== 'loading';
  $('#directory-error').hidden = loadState !== 'error';
  $('#resource-grid').setAttribute('aria-busy', String(loadState === 'loading'));
  $('#resource-grid').innerHTML = filtered.map(resource => card(resource)).join('');
  $('#result-count').textContent = ready ? `${filtered.length}${sample ? ' sample' : ''} ${filtered.length === 1 ? 'resource' : 'resources'}${filters.building ? ` in ${filters.building}` : ''}${filters.query ? ` matching “${filters.query}”` : ''}` : loadState === 'loading' ? 'Loading resources…' : 'Resources unavailable';
  $('#source-title').textContent = sample ? 'Sample preview.' : 'Campus resources.';
  $('#source-description').textContent = sample ? 'These examples are not live campus records. Conditions and opening hours have not been verified.' : 'Listings come from the campus database. Estimates use recent reports and community validation; they are not guaranteed availability.';
  $('#status-feedback').textContent = sample ? 'Sample preview has no live conditions.' : statusState === 'loading' ? 'Loading current conditions…' : statusState === 'error' ? 'Current conditions could not be refreshed. Estimates are Unknown until a successful refresh.' : 'Report-based estimates refresh every minute. Unknown is not favorable.';
  $('#retry-status').hidden = sample || statusState !== 'error';
  $('#footer-source').textContent = `Campus resource directory${sample ? ' · Sample preview' : ''}`;
  $('#reload-resources').hidden = sample;
  $('#reload-resources').disabled = loadState === 'loading';
  $('#directory-title').textContent = filters.savedOnly ? 'Your saved places.' : 'A place for every plan.';
  $('#empty-state').hidden = !ready || filtered.length > 0;
  const available = resources.some(resource => resource.active);
  $('#empty-title').textContent = !available ? 'No campus resources available yet.' : filters.savedOnly && saved.length === 0 ? 'Your next favorite is waiting.' : 'No places found.';
  $('#empty-description').textContent = !available ? 'Please check back later for active campus resources.' : filters.savedOnly && saved.length === 0 ? 'Save a resource with the bookmark button to find it here.' : 'Try a different search or clear your filters to explore every resource.';
  $('#empty-reset').hidden = !available;
  $('#clear-filters').hidden = !filters.query && filters.category === 'all' && !filters.savedOnly && filters.sort === 'featured' && !filters.building;
  $('#saved-count').textContent = saved.length;
  updateNavigation();
  document.querySelectorAll('[data-category]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.category === filters.category)));
  document.querySelectorAll('[data-category-count]').forEach(label => {
    label.textContent = ready ? resources.filter(resource => resource.active && resource.category === label.dataset.categoryCount).length : '—';
  });
  const buildings = groupBuildings(resources).map(group => group.name);
  const options = buildings.map(building => new Option(building, building));
  if (filters.building && !buildings.includes(filters.building)) options.push(new Option(`${filters.building} (not currently listed)`, filters.building));
  $('#building-filter').replaceChildren(new Option('All buildings', ''), ...options);
  $('#building-filter').value = filters.building;
  $('#building-filter').disabled = !ready;
  $('#clear-building').hidden = !filters.building;
  campusMap.render({ resources: resources.map(resource => ({ ...resource, condition: currentStatus(statuses, resource).estimatedCondition || 'Unknown' })), filters, saved, loadState });
}

function readSaved() {
  savedKey = source.mode === 'sample' ? 'cp_saved_resources' : 'cp_saved_database_resources';
  const activeResources = resources.filter(resource => resource.active);
  if (memorySaved.has(savedKey)) {
    saved = parseSaved(JSON.stringify(memorySaved.get(savedKey)), activeResources);
  } else {
    try { saved = parseSaved(localStorage.getItem(savedKey), activeResources); } catch { saved = []; }
  }
  memorySaved.set(savedKey, saved);
}

function updateLocations() {
  const previous = $('#recommendation-location').value;
  const buildings = [...new Set(resources.filter(resource => resource.active).map(resource => resource.building))].sort();
  $('#recommendation-location').replaceChildren(new Option('Any building', 'all'), ...buildings.map(building => new Option(building, building)));
  $('#recommendation-location').value = buildings.includes(previous) ? previous : 'all';
}

async function loadDirectory(preview = false) {
  const version = ++listVersion;
  listController?.abort();
  listController = new AbortController();
  if ($('#resource-dialog').open) $('#resource-dialog').close();
  source = createResourceSource(preview ? {} : resourceApi);
  ++statusVersion;
  statusController?.abort();
  statuses = new Map();
  statusState = 'loading';
  resources = [];
  saved = [];
  loadState = 'loading';
  render();
  renderRecommendations();
  try {
    const loaded = await source.loadResources({ signal: listController.signal });
    if (version !== listVersion) return;
    resources = loaded;
    loadState = 'ready';
    readSaved();
    updateLocations();
  } catch {
    if (version !== listVersion) return;
    loadState = 'error';
  }
  render();
  renderRecommendations();
  if (loadState === 'ready' && source.mode === 'database') void refreshStatuses();
}

async function refreshStatuses() {
  if (source.mode !== 'database' || loadState !== 'ready') return;
  const version = ++statusVersion;
  statusController?.abort();
  statusController = new AbortController();
  const requestController = statusController;
  const timer = setTimeout(() => requestController.abort(), 10000);
  statusState = 'loading';
  try {
    const data = await apiRequest('/api/status', { signal: requestController.signal });
    if (version !== statusVersion) return;
    statuses = statusSnapshot(data);
    statusState = 'ready';
  } catch {
    if (version !== statusVersion) return;
    statuses = new Map();
    statusState = 'error';
  } finally {
    clearTimeout(timer);
    if (version === statusVersion) redrawEstimates();
  }
}
function redrawEstimates() {
  const active = document.activeElement;
  const area = active.closest?.('#resource-grid, #recommendation-grid, #map-resources');
  const attribute = active.dataset?.details ? 'data-details' : active.dataset?.save ? 'data-save' : null;
  const id = attribute ? active.getAttribute(attribute) : null;
  render(); renderRecommendations(); updateOpenEstimate();
  if (area && attribute && !active.isConnected) {
    [...area.querySelectorAll(`[${attribute}]`)].find(element => element.getAttribute(attribute) === id && element.className === active.className)?.focus({ preventScroll: true });
  }
}
function updateOpenEstimate() {
  if (!$('#resource-dialog').open) return;
  const resource = resources.find(item => item.id === detailId);
  if (!resource) return;
  const estimate = currentStatus(statuses, resource);
  $('#dialog-condition').textContent = estimate.estimatedCondition || 'Unknown';
  $('#dialog-condition-note').textContent = estimate.score === null ? 'No current report-based estimate is available.' : `Estimated from ${estimate.activeReportCount} active reports · latest ${estimate.latestReportMinutesAgo} min ago. Reports older than 120 minutes do not count.`;
}

function updateNavigation() {
  const forYou = location.hash === '#recommendations';
  const map = location.hash === '#campus-map';
  $('#for-you-nav').setAttribute('aria-current', forYou ? 'location' : 'false');
  $('#map-nav').setAttribute('aria-current', map ? 'location' : 'false');
  $('#saved-nav').setAttribute('aria-current', !forYou && !map && filters.savedOnly ? 'location' : 'false');
  $('#explore-nav').setAttribute('aria-current', !forYou && !map && !filters.savedOnly ? 'location' : 'false');
}

function updateFilters(changes) {
  filters = normalizeFilters({ ...filters, ...changes });
  writeUrl();
  render();
}

function toggleSaved(id) {
  if (!resources.some(resource => resource.id === id)) return;
  saved = saved.includes(id) ? saved.filter(value => value !== id) : [...saved, id];
  memorySaved.set(savedKey, saved);
  let persisted = true;
  try { localStorage.setItem(savedKey, JSON.stringify(saved)); } catch { persisted = false; }
  render();
  renderRecommendations();
  if ($('#resource-dialog').open) updateDialogSave(id);
  const name = resources.find(resource => resource.id === id).name;
  $('#announcements').textContent = `${name} ${saved.includes(id) ? 'saved' : 'removed from saved places'}.${persisted ? '' : ' Storage is unavailable; changes last only for this visit.'}`;
}

function updateDialogSave(id) {
  const button = $('#dialog-save');
  // Only update the resource currently shown in the dialog.
  if (button.dataset.save !== id) return;
  button.textContent = saved.includes(id) ? 'Remove from saved' : 'Save this resource';
  button.setAttribute('aria-pressed', String(saved.includes(id)));
}

function openDetails(id, trigger) {
  const resource = resources.find(item => item.id === id);
  if (!resource) return;
  const category = categories.find(item => item.id === resource.category);
  opener = trigger;
  openerArea = trigger.closest('#map-resources') ? '#map-resources' : trigger.closest('#recommendation-grid') ? '#recommendation-grid' : '#resource-grid';
  openerControl = trigger.classList.contains('map-resource-link') ? '.map-resource-link' : trigger.classList.contains('title-button') ? '.title-button' : '.text-button';
  $('#dialog-art').src = `assets/${resource.art}.svg`;
  $('#dialog-category').textContent = category.singular;
  $('#dialog-title').textContent = resource.name;
  $('#dialog-location').textContent = resource.location;
  $('#dialog-badge').textContent = resource.source === 'sample' ? 'Sample resource' : 'Resource illustration';
  detailId = id;
  $('#resource-dialog').showModal();
  loadDetails(id);
}

function renderDetails(resource) {
  $('#dialog-title').textContent = resource.name;
  $('#dialog-location').textContent = resource.location;
  $('#dialog-category').textContent = categories.find(category => category.id === resource.category).singular;
  $('#dialog-art').src = `assets/${resource.art}.svg`;
  $('#dialog-description').textContent = resource.description;
  $('#dialog-capacity').textContent = resource.capacity;
  $('#dialog-hours').textContent = resource.openingHours;
  $('#dialog-condition').textContent = resource.condition;
  $('#dialog-active').textContent = resource.source === 'sample' ? 'Active in sample directory' : 'Active';
  $('#dialog-condition-note').textContent = resource.condition === 'Unknown' ? 'No current condition has been supplied.' : 'From the resource record. Report freshness is unavailable; this condition may be out of date.';
  const coordinates = Number.isFinite(resource.latitude) && Number.isFinite(resource.longitude);
  $('#dialog-coordinates-fact').hidden = !coordinates;
  $('#dialog-coordinates').textContent = coordinates ? `${resource.latitude}, ${resource.longitude}` : '';
  $('#dialog-note').textContent = resource.source === 'sample' ? 'Example information only. Confirm campus details before visiting.' : 'Resource information may change. Confirm campus details before visiting.';
  reportsPanel?.destroy();
  reportsPanel = null;
  if (resource.source === 'sample') $('#dialog-reports').textContent = 'Sample preview only. No reports can be submitted for sample resources.';
  else reportsPanel = mountReportsPanel($('#dialog-reports'), resource.id);
  updateOpenEstimate();
  $('#dialog-features').replaceChildren(...resource.features.map(feature => {
    const item = document.createElement('li');
    item.textContent = feature;
    return item;
  }));
  if (!resource.features.length) {
    const item = document.createElement('li');
    item.textContent = 'No features provided';
    $('#dialog-features').append(item);
  }
  $('#dialog-save').dataset.save = resource.id;
  updateDialogSave(resource.id);
}

async function loadDetails(id) {
  reportsPanel?.destroy();
  reportsPanel = null;
  const version = ++detailVersion;
  detailController?.abort();
  detailController = new AbortController();
  $('#dialog-content').hidden = true;
  $('#dialog-state').hidden = false;
  $('#dialog-state').setAttribute('aria-busy', 'true');
  $('#dialog-message').textContent = 'Loading resource details…';
  $('#retry-details').hidden = true;
  try {
    const resource = await source.loadResource(id, { resources, signal: detailController.signal });
    if (version !== detailVersion || !$('#resource-dialog').open) return;
    if (!resource || !resource.active) {
      resources = resources.filter(resource => resource.id !== id);
      saved = saved.filter(savedId => savedId !== id);
      updateLocations();
      render();
      renderRecommendations();
      $('#dialog-message').textContent = 'This resource is no longer available in the directory.';
      return;
    }
    resources = resources.map(item => item.id === id ? resource : item);
    render();
    updateLocations();
    renderRecommendations();
    renderDetails(resource);
    $('#dialog-state').hidden = true;
    $('#dialog-content').hidden = false;
  } catch {
    if (version !== detailVersion || !$('#resource-dialog').open) return;
    $('#dialog-message').textContent = 'Resource details couldn’t be loaded. Please try again.';
    $('#retry-details').hidden = false;
  } finally {
    if (version === detailVersion) $('#dialog-state').setAttribute('aria-busy', 'false');
  }
}

function renderRecommendations() {
  if (loadState !== 'ready') {
    $('#recommendation-grid').replaceChildren();
    $('#recommendation-status').textContent = loadState === 'loading' ? 'Loading places…' : 'Places are unavailable. Try reloading the directory.';
    return;
  }
  const category = $('#recommendation-category').value;
  const building = $('#recommendation-location').value;
  const preference = $('#recommendation-preference').value;
  const matches = rankRecommendations(resources, { category, building, preference }, statuses);
  const preview = matches.slice(0, 4);
  $('#recommendation-grid').innerHTML = preview.length ? preview.map(resource => card(resource, true)).join('') : '<p class="recommendation-empty">No resources match this building and category. Try any building.</p>';
  $('#recommendation-status').textContent = `Showing ${preview.length} of ${matches.length} compatible places · ${preference}${source.mode === 'sample' ? ' · sample preview, no live scores' : statusState === 'loading' ? ' · checking current reports' : ''}`;
}

function updatePreferences() {
  $('#recommendation-preference').replaceChildren(...preferences[$('#recommendation-category').value].map(preference => new Option(preference, preference)));
}

updatePreferences();

$('#category-grid').innerHTML = categories.map(category => `<button type="button" class="category-tile" data-category="${category.id}" aria-pressed="false"><span class="category-icon icon-${category.id}">${icon(category.icon)}</span><span><strong>${category.label}</strong><small>${category.note}</small></span><span class="category-total" data-category-count="${category.id}">—</span></button>`).join('');
$('#category-filters').innerHTML = [{ id: 'all', label: 'All resources' }, ...categories].map(category => `<button type="button" class="filter-button" data-category="${category.id}" aria-pressed="${category.id === 'all'}">${category.label}</button>`).join('');

document.addEventListener('click', event => {
  const category = event.target.closest('[data-category]');
  const save = event.target.closest('[data-save]');
  const details = event.target.closest('[data-details]');
  if (category) {
    updateFilters({ category: category.dataset.category });
    if (category.closest('#category-grid')) scrollToDirectory();
  }
  if (save) {
    const id = save.dataset.save;
    const section = save.closest('#recommendation-grid') ? '#recommendation-grid' : '#resource-grid';
    toggleSaved(id);
    if (!$('#resource-dialog').open) {
      // Rendering replaces cards; retain keyboard focus at the equivalent control.
      (document.querySelector(`${section} [data-save="${id}"]`) || $('#directory-title')).focus({ preventScroll: true });
    }
  }
  if (details) openDetails(details.dataset.details, details);
});

$('#search-form').addEventListener('submit', event => {
  event.preventDefault();
  updateFilters({ query: $('#resource-search').value });
  scrollToDirectory();
  $('#directory-title').focus({ preventScroll: true });
});
$('#resource-search').addEventListener('input', () => updateFilters({ query: $('#resource-search').value }));
$('#sort-resources').addEventListener('change', event => updateFilters({ sort: event.target.value }));
$('#building-filter').addEventListener('change', event => updateFilters({ building: event.target.value }));
$('#clear-building').addEventListener('click', () => { updateFilters({ building: '' }); $('#building-filter').focus(); });
$('#map-view-directory').addEventListener('click', () => $('#directory-title').focus({ preventScroll: true }));
$('#recommendation-category').addEventListener('change', () => { updatePreferences(); renderRecommendations(); });
$('#recommendation-location').addEventListener('change', renderRecommendations);
$('#recommendation-preference').addEventListener('change', renderRecommendations);

function resetFilters() {
  $('#resource-search').value = '';
  $('#sort-resources').value = 'featured';
  updateFilters({ query: '', category: 'all', savedOnly: false, sort: 'featured', building: '' });
}
$('#clear-filters').addEventListener('click', resetFilters);
$('#empty-reset').addEventListener('click', () => { resetFilters(); $('#directory-title').focus(); });
async function reloadDirectory(preview = false) {
  await loadDirectory(preview);
  if (loadState === 'ready') $('#directory-title').focus({ preventScroll: true });
}
$('#retry-resources').addEventListener('click', () => reloadDirectory());
$('#reload-resources').addEventListener('click', () => reloadDirectory());
$('#preview-resources').addEventListener('click', () => reloadDirectory(true));
$('#retry-details').addEventListener('click', () => { $('#dialog-close').focus(); loadDetails(detailId); });
$('#saved-nav').addEventListener('click', () => { updateFilters({ savedOnly: true }); closeMenu(); });
$('#explore-nav').addEventListener('click', () => { updateFilters({ savedOnly: false }); closeMenu(); });
$('#for-you-nav').addEventListener('click', closeMenu);
$('#map-nav').addEventListener('click', closeMenu);
$('#dialog-close').addEventListener('click', () => $('#resource-dialog').close());
$('#resource-dialog').addEventListener('click', event => {
  const bounds = event.currentTarget.getBoundingClientRect();
  if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) event.currentTarget.close();
});
$('#resource-dialog').addEventListener('close', () => {
  reportsPanel?.destroy();
  reportsPanel = null;
  ++detailVersion;
  detailController?.abort();
  // The original opener may have been replaced when a saved state changed.
  const id = opener?.dataset.details;
  (opener?.isConnected ? opener : document.querySelector(`${openerArea} ${openerControl}[data-details="${id}"]`) || $(openerArea === '#map-resources' ? '#map-selection-title' : '#directory-title')).focus({ preventScroll: true });
});

function closeMenu() {
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
  $('#site-navigation').classList.remove('is-open');
}
$('#menu-toggle').addEventListener('click', () => {
  const open = $('#menu-toggle').getAttribute('aria-expanded') !== 'true';
  $('#menu-toggle').setAttribute('aria-expanded', String(open));
  $('#site-navigation').classList.toggle('is-open', open);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('#menu-toggle').getAttribute('aria-expanded') === 'true') { closeMenu(); $('#menu-toggle').focus(); }
});
window.addEventListener('popstate', () => { readUrl(); render(); });
window.addEventListener('hashchange', updateNavigation);
window.addEventListener('storage', event => {
  if (loadState === 'ready' && (event.key === savedKey || event.key === null)) { saved = parseSaved(event.newValue, resources.filter(resource => resource.active)); memorySaved.set(savedKey, saved); render(); renderRecommendations(); if ($('#resource-dialog').open) updateDialogSave($('#dialog-save').dataset.save); }
});

readUrl();
loadDirectory();
$('#retry-status').addEventListener('click', refreshStatuses);
const stopStatusEvents = onDataChanged(() => { if (!document.hidden) void refreshStatuses(); });
const statusTimer = setInterval(() => { if (!document.hidden) void refreshStatuses(); }, 60000);
const expiryTimer = setInterval(() => {
  if (!document.hidden && [...statuses.values()].some(value => value.expiresAt > 0 && value.expiresAt <= Date.now())) {
    for (const [id, value] of statuses) if (value.expiresAt <= Date.now()) statuses.delete(id);
    redrawEstimates();
  }
}, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshStatuses(); });
window.addEventListener('pagehide', () => { reportsPanel?.destroy(); statusController?.abort(); clearInterval(statusTimer); clearInterval(expiryTimer); stopStatusEvents(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
