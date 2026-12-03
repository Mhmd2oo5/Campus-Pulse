// Campus conditions dashboard (Member 2). Loads /api/dashboard with Fetch and
// re-renders in place (no page reload) every 20 s, on demand, and immediately
// when a report/vote happens in another tab.
import { apiRequest, el, onDataChanged, statusClass, timeAgo } from './reporting-common.mjs';

const REFRESH_MS = 20_000;
const $ = selector => document.querySelector(selector);
let lastData = null;
let loading = false;

function statCard(label, value, hint) {
  return el('div', { class: 'stat-card' }, [el('span', { class: 'stat-label', text: label }), el('strong', { class: 'stat-value', text: String(value) }), el('span', { class: 'rp-fineprint', text: hint })]);
}

function renderStats(d) {
  $('#stats').replaceChildren(
    statCard('Active resources', d.activeResourceCount, 'Currently open to reports'),
    statCard('Active reports', d.activeReportCount, `Submitted in the last ${d.expiryMinutes} min`),
    statCard('Recently reported', d.resourcesWithRecentReports, 'Resources with a current report'),
  );
}

function renderConditions(d) {
  const rows = d.conditionBreakdown;
  $('#conditions').replaceChildren(...(d.activeReportCount === 0
    ? [el('p', { class: 'rp-muted', text: 'No active reports right now, so there is nothing to chart yet.' })]
    : rows.map(row => el('div', { class: 'chart-row' }, [
      el('span', { class: 'chart-label', text: row.label }),
      el('span', { class: 'chart-track', role: 'img', 'aria-label': `${row.label}: ${row.count} reports, ${row.percent} percent` }, [el('span', { class: `chart-fill ${statusClass(row.label)}`, style: `width:${row.percent}%` })]),
      el('span', { class: 'chart-value', text: `${row.percent}% (${row.count})` }),
    ]))));
}

function renderCategories(d) {
  const order = ['Favorable', 'Moderate', 'Unfavorable', 'Unknown'];
  $('#categories').replaceChildren(
    el('ul', { class: 'legend', 'aria-label': 'Legend' }, order.map(status => el('li', {}, [el('span', { class: `legend-dot ${statusClass(status)}` }), status]))),
    ...d.byCategory.map(row => el('div', { class: 'chart-row' }, [
      el('span', { class: 'chart-label', text: row.category }),
      el('span', { class: 'chart-track stacked', role: 'img', 'aria-label': `${row.category}: ${order.map(status => `${row[status]} ${status.toLowerCase()}`).join(', ')}` },
        row.resources === 0 ? [] : order.filter(status => row[status] > 0).map(status => el('span', { class: `chart-fill ${statusClass(status)}`, style: `width:${(row[status] / row.resources) * 100}%`, title: `${status}: ${row[status]}` }))),
      el('span', { class: 'chart-value', text: `${row.resources}` }),
    ])));
}

function resourceList(target, items, emptyText) {
  $(target).replaceChildren(items.length === 0
    ? el('p', { class: 'rp-muted', text: emptyText })
    : el('ul', { class: 'dash-list' }, items.map(item => el('li', {}, [
      el('a', { href: `report.html?resource=${item.resourceId}` }, [
        el('span', { class: 'rp-picker-name', text: item.name }),
        el('span', { class: 'rp-muted', text: `${item.building} · ${item.estimatedCondition} · ${timeAgo(item.latestReportMinutesAgo)}` }),
      ]),
    ]))));
}

function renderLatest(d) {
  $('#latest').replaceChildren(d.latestReports.length === 0
    ? el('p', { class: 'rp-muted', text: 'No reports yet.' })
    : el('ul', { class: 'dash-list' }, d.latestReports.map(report => el('li', {}, [
      el('a', { href: `report.html?resource=${report.resourceId}` }, [
        el('span', { class: 'rp-picker-name', text: `${report.resourceName}: ${report.condition}` }),
        report.comment ? el('span', { class: 'rp-comment', text: report.comment }) : null,
        el('span', { class: 'rp-muted', text: timeAgo(report.ageMinutes) }),
      ]),
    ]))));
}

function render(d) {
  renderStats(d);
  renderConditions(d);
  renderCategories(d);
  resourceList('#favorable', d.favorableResources, 'No resource is currently estimated favorable.');
  resourceList('#unfavorable', d.unfavorableResources, 'No resource is currently estimated unfavorable.');
  renderLatest(d);
  $('#updated').textContent = `Updated ${new Date(d.generatedAt).toLocaleTimeString()}`;
}

async function refresh({ manual = false } = {}) {
  if (loading) return;
  loading = true;
  const button = $('#refresh');
  button.disabled = true;
  if (!lastData) $('#dash-status').textContent = 'Loading dashboard…';
  try {
    lastData = await apiRequest('/api/dashboard');
    $('#error').hidden = true;
    $('#dash-status').textContent = '';
    $('#dashboard').setAttribute('aria-busy', 'false');
    render(lastData);
    if (manual) $('#dash-status').textContent = 'Dashboard updated.';
  } catch (error) {
    $('#dashboard').setAttribute('aria-busy', 'false');
    $('#dash-status').textContent = '';
    $('#error-text').textContent = lastData ? `${error.message} Showing the last data we received.` : error.message;
    $('#error').hidden = false;
  } finally {
    loading = false;
    button.disabled = false;
  }
}

$('#refresh').addEventListener('click', () => refresh({ manual: true }));
$('#retry').addEventListener('click', () => refresh({ manual: true }));
onDataChanged(() => refresh());
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
