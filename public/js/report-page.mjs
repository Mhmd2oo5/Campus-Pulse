// Standalone "Report & validate" page: report.html?resource=ID
import { apiRequest, el, statusClass } from './reporting-common.mjs';
import { mountReportsPanel } from './reports.mjs';

const params = new URLSearchParams(location.search);
const resourceId = params.get('resource');
const heading = document.querySelector('#page-title');
const sub = document.querySelector('#page-sub');
const content = document.querySelector('#content');

async function showPicker() {
  heading.textContent = 'Report a resource';
  sub.textContent = 'Choose a place to see its current condition, add a report or confirm other students’ reports.';
  content.replaceChildren(el('p', { class: 'rp-muted', role: 'status', text: 'Loading resources…' }));
  try {
    const { resources } = await apiRequest('/api/status');
    if (!resources.length) { content.replaceChildren(el('p', { class: 'rp-muted', text: 'No active resources yet.' })); return; }
    const groups = new Map();
    for (const item of resources) { if (!groups.has(item.category)) groups.set(item.category, []); groups.get(item.category).push(item); }
    content.replaceChildren(...[...groups].map(([category, items]) => el('section', { class: 'rp-card' }, [
      el('h2', { class: 'rp-title', text: category }),
      el('ul', { class: 'rp-picker' }, items.map(item => el('li', {}, [
        el('a', { href: `report.html?resource=${item.resourceId}` }, [
          el('span', { class: 'rp-picker-name', text: item.name }),
          el('span', { class: 'rp-muted', text: item.building }),
          el('span', { class: `status-pill ${statusClass(item.status)}`, text: item.status }),
        ]),
      ]))),
    ])));
  } catch (error) {
    content.replaceChildren(el('p', { class: 'rp-error', role: 'alert', text: error.message }),
      el('button', { type: 'button', class: 'secondary-button', text: 'Try again', onclick: showPicker }));
  }
}

if (!/^\d+$/.test(resourceId || '')) {
  showPicker();
} else {
  heading.textContent = 'Loading…';
  mountReportsPanel(content, resourceId, {
    onLoaded({ resource }) {
      heading.textContent = resource.name;
      sub.textContent = `${resource.building} · ${resource.category}${resource.isActive ? '' : ' · Inactive'}`;
      document.title = `${resource.name} · Campus Pulse`;
    },
  });
}
