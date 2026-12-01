import { adminCategories, filterAdminResources, filterAdminReports, validateResource } from './admin-model.mjs';
import { createAdminSource } from './admin-source.mjs';
import { adminApi } from './admin-api-config.mjs';
import { clearLegacyAuth } from './auth-state.mjs';

clearLegacyAuth();

const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const source = createAdminSource(adminApi);
const preview = source.mode === 'preview';
const state = { resources: [], reports: [], section: 'overview', loaded: false, busy: false, uncertain: false, generation: 0 };
let editId = null, pendingAction = null, invoker = null, loadController = null;
const titles = {
  overview: ['Overview', 'A clearer view of your campus resources.'],
  resources: ['Resources', 'Thoughtful spaces start with accurate listings.'],
  reports: ['Report moderation', 'Keep community reports useful and considered.'],
};
const unavailable = 'This action needs an authenticated admin API and is currently unavailable.';
const allowed = action => state.loaded && !state.busy && !state.uncertain && source.can(action);

$('#mode-badge').textContent = preview ? 'Sample preview' : 'Server connection';
$('#add-resource').textContent = preview ? 'Add sample resource' : 'Add resource';
if (!preview) {
  $('#mode-notice').innerHTML = '<span class="banner-icon" aria-hidden="true">i</span><div><strong>Authenticated server connection</strong><p>Administrator access must be verified by the configured session API. Only actions with connected APIs are enabled. Failed requests never become sample data.</p></div>';
  $('.sidebar-note').innerHTML = '<span class="label">Server connection</span><p>Administrator access is checked before loading records.</p>';
  $('#workspace-footer').textContent = 'Server workspace · Role enforcement is required on every backend request';
  $('#integration-title').textContent = 'Connected through admin adapters';
  $('#integration-description').textContent = 'Available actions depend on the configured authenticated APIs. Missing write adapters stay disabled. Recorded conditions and report timestamps are not live availability estimates.';
}

function notify(message, error = false) {
  $('#notice').textContent = message;
  $('#notice').classList.toggle('error', error);
  $('#notice').hidden = false;
}
function showSection(section, { focus = true, updateUrl = true } = {}) {
  state.section = Object.hasOwn(titles, section) ? section : 'overview';
  for (const key of Object.keys(titles)) {
    $(`#section-${key}`).hidden = key !== state.section;
    const button = $(`[data-section="${key}"]`);
    if (key === state.section) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('#page-title').textContent = titles[state.section][0];
  $('#page-description').textContent = titles[state.section][1];
  if (updateUrl) history.replaceState(null, '', `#${state.section}`);
  if (focus) $('#page-title').focus();
}

function resourceFilters() { return { query: $('#resource-search').value, category: $('#resource-category').value, status: $('#resource-status').value }; }
function reportFilters() { return { query: $('#report-search').value, status: $('#report-status').value }; }
function resourceName(id) { return state.resources.find(resource => resource.id === id)?.name || `Unavailable resource (ID ${id})`; }
function renderOverview() {
  const active = state.resources.filter(item => item.isActive).length;
  const pending = state.reports.filter(item => !item.moderated);
  $('#stat-total').textContent = state.resources.length;
  $('#stat-active').textContent = active;
  $('#stat-inactive').textContent = `${state.resources.length - active} inactive`;
  $('#stat-pending').textContent = pending.length;
  $('#stat-moderated').textContent = state.reports.length - pending.length;
  $('#nav-report-count').textContent = pending.length;
  $('#queue-description').textContent = pending.length ? `${pending.length} ${preview ? 'sample ' : ''}report${pending.length === 1 ? '' : 's'} waiting for a closer look.` : 'No unmoderated reports in the loaded collection.';
  $('#category-breakdown').innerHTML = adminCategories.map(category => {
    const count = state.resources.filter(item => item.category === category).length;
    return `<div class="category-line"><strong>${escape(category)}</strong><span>${count} resource${count === 1 ? '' : 's'}</span><div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${state.resources.length ? count / state.resources.length * 100 : 0}%"></div></div></div>`;
  }).join('');
  $('#queue-samples').innerHTML = pending.slice(0, 2).map(report => `<div class="queue-item"><strong>${escape(resourceName(report.resourceId))}</strong><span>${escape(report.condition)} · ${escape(report.author)}</span></div>`).join('');
}
function renderResources() {
  const items = filterAdminResources(state.resources, resourceFilters());
  $('#resource-count').textContent = `${items.length} of ${state.resources.length} ${preview ? 'sample ' : ''}resources`;
  $('#resource-empty').hidden = items.length > 0;
  $('#resource-table-wrap').hidden = !items.length;
  $('#resource-empty-text').textContent = state.resources.length ? 'Try another search or clear the category and status filters.' : preview ? 'Add a sample resource to try the management workflow.' : 'The server returned no resources. Add one when the create API is available.';
  $('#add-resource').disabled = !allowed('createResource');
  const missing = ['createResource', 'updateResource', 'setResourceActiveStatus', 'deleteResource'].some(action => !source.can(action));
  $('#resource-capability').hidden = !missing && !state.uncertain;
  $('#resource-capability').textContent = state.uncertain ? 'A server change could not be confirmed. Refresh the workspace before making another change.' : 'Some resource actions are unavailable until their authenticated APIs are connected. You can still view loaded records.';
  $('#resource-rows').innerHTML = items.map(item => `<tr>
    <td><span class="resource-name">${escape(item.name)}</span><span class="resource-building">${escape(item.building)}</span></td>
    <td data-label="Category">${escape(item.category)}</td><td data-label="Status"><span class="status-pill${item.isActive ? '' : ' inactive'}">${item.isActive ? 'Active' : 'Inactive'}</span></td>
    <td><div class="row-actions"><button type="button" class="button subtle" data-resource-id="${escape(item.id)}" data-resource-action="edit">${source.can('updateResource') && !state.uncertain ? 'View / edit' : 'View details'}</button><button type="button" class="button subtle${item.isActive ? ' danger-text' : ''}" data-resource-id="${escape(item.id)}" data-resource-action="status" ${allowed('setResourceActiveStatus') ? '' : 'disabled'} ${source.can('setResourceActiveStatus') ? '' : `title="${unavailable}"`}>${item.isActive ? 'Deactivate' : 'Reactivate'}</button><button type="button" class="button subtle danger-text" data-resource-id="${escape(item.id)}" data-resource-action="delete" ${allowed('deleteResource') ? '' : 'disabled'} ${source.can('deleteResource') ? '' : `title="${unavailable}"`}>Delete</button>
    </div></td>  </tr>`).join('');
}
function renderReports() {
  const items = filterAdminReports(state.reports, state.resources, reportFilters());
  $('#report-count').textContent = `${items.length} of ${state.reports.length} ${preview ? 'sample ' : ''}reports`;
  $('#report-empty').hidden = !!items.length;
  $('#report-empty-text').textContent = state.reports.length ? 'No reports match this view. Try another status or search.' : 'No reports were returned. This does not require a moderation action.';
  $('#report-capability').hidden = source.can('setReportModerated') && !state.uncertain;
  $('#report-capability').textContent = state.uncertain ? 'Refresh the workspace to confirm server state before moderating another report.' : 'Report moderation is unavailable until its authenticated API is connected. Reports can still be reviewed.';
  $('#report-list').innerHTML = items.map(report => `<article class="report-card">
    <div class="report-card-top"><h3>${escape(resourceName(report.resourceId))}</h3><span class="status-pill${report.moderated ? ' inactive' : ''}">${report.moderated ? 'Moderated' : 'To review'}</span></div>
    <p class="report-meta">${escape(report.author)} · ${escape(report.createdAt || 'Timestamp not provided')}</p>
    <p class="report-condition">Reported condition: <strong>${escape(report.condition)}</strong></p><p class="report-comment">${escape(report.comment || 'No comment provided.')}</p>
    <div class="report-card-bottom"><span class="vote-count">${report.confirms} confirms · ${report.disputes} disputes</span><button type="button" class="button subtle" data-report-id="${escape(report.id)}">Review report</button></div></article>`).join('');
}
function render() { renderOverview(); renderResources(); renderReports(); }

async function load() {
  if (state.busy) return;
  loadController?.abort();
  loadController = new AbortController();
  const generation = ++state.generation;
  state.loaded = false;
  $('#dashboard-content').hidden = true;
  $('#load-state').hidden = false;
  $('#load-state').setAttribute('role', 'status');
  $('#load-state').innerHTML = '<span class="spinner" aria-hidden="true"></span><h2>Loading workspace…</h2><p>Preparing resources and reports.</p>';
  $('#refresh-workspace').disabled = true;
  $('#notice').hidden = true;
  try {
    const meRes = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: loadController.signal
    });
    if (generation !== state.generation) return;
    if (!meRes.ok) {
      $('#refresh-workspace').disabled = false;
      location.replace('login.html');
      return;
    }
    const meData = await meRes.json();
    if (generation !== state.generation) return;
    if (!meData?.authenticated || meData.user?.is_admin !== true) {
      $('#refresh-workspace').disabled = false;
      location.replace('index.html');
      return;
    }

    const data = await source.load({ signal: loadController.signal });
    if (generation !== state.generation) return;
    state.resources = data.resources;
    state.reports = data.reports;
    state.loaded = true;
    state.uncertain = false;
    render();
    $('#load-state').hidden = true;
    $('#dashboard-content').hidden = false;
  } catch (error) {
    if (generation !== state.generation) return;
    $('#load-state').setAttribute('role', 'alert');
    const message = error.code === 'forbidden' ? error.message : 'The admin workspace could not be loaded. Check the configured session and collection APIs, then retry. No sample data was substituted.';
    $('#load-state').innerHTML = `<h2>${error.code === 'forbidden' ? 'Administrator access required' : 'Unable to load workspace'}</h2><p>${escape(message)}</p><button type="button" class="button primary" id="retry-load">Try again</button><p><a href="index.html">Return to campus</a></p>`;
  } finally {
    if (generation === state.generation) $('#refresh-workspace').disabled = false;
  }
}

function rememberInvoker() {
  const element = document.activeElement;
  invoker = { element, resource: element?.dataset.resourceId, action: element?.dataset.resourceAction, report: element?.dataset.reportId };
}
function restoreFocus() {
  let target = invoker?.element;
  if (!target?.isConnected && invoker?.resource) target = [...document.querySelectorAll('[data-resource-id]')].find(element => element.dataset.resourceId === invoker.resource && element.dataset.resourceAction === invoker.action);
  if (!target?.isConnected && invoker?.report) target = [...document.querySelectorAll('[data-report-id]')].find(element => element.dataset.reportId === invoker.report);
  (target?.isConnected && !target.disabled ? target : $('#page-title')).focus();
  invoker = null;
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('cancel', event => { if (state.busy) event.preventDefault(); });
  dialog.addEventListener('close', restoreFocus);
}
function closeDialog(id) { if (!state.busy) $(`#${id}`).close(); }
function clearErrors() {
  $('#form-errors').hidden = true;
  for (const error of document.querySelectorAll('.field-error')) error.textContent = '';
  for (const input of $('#resource-form').elements) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}
function formValidation(errors) {
  clearErrors();
  $('#form-errors').hidden = false;
  $('#form-errors').innerHTML = `<p><strong>Check ${Object.keys(errors).length} field${Object.keys(errors).length === 1 ? '' : 's'} before continuing.</strong></p><ul>${Object.entries(errors).map(([key, message]) => `<li><a href="#field-${key}">${escape(message)}</a></li>`).join('')}</ul>`;
  for (const [key, message] of Object.entries(errors)) {
    $(`#error-${key}`).textContent = message;
    $(`#field-${key}`).setAttribute('aria-invalid', 'true');
    $(`#field-${key}`).setAttribute('aria-describedby', `error-${key}`);
  }
  $('#form-errors').focus();
}
function openResource(id = null) {
  const resource = state.resources.find(item => item.id === id);
  if (id && !resource) return;
  rememberInvoker();
  editId = id;
  $('#resource-form').reset();
  clearErrors();
  const editable = allowed(id ? 'updateResource' : 'createResource');
  $('#resource-dialog-title').textContent = `${id ? editable ? 'Edit' : 'View' : 'Add'} ${preview ? 'sample ' : ''}resource`;
  $('#resource-dialog-note').textContent = preview ? 'This changes sample data in this admin preview only. Nothing is saved to the database or student directory.' : editable ? 'Changes will be submitted to the configured authenticated resource API.' : 'Read-only record. Editing is unavailable until the update API is connected and server state is confirmed.';
  for (const input of $('#resource-form').elements) {
    if (!input.name) continue;
    input.disabled = !editable;
    if (resource) input.value = input.name === 'isActive' ? resource.isActive ? '1' : '0' : resource[input.name] ?? '';
  }
  $('#save-resource').hidden = !editable;
  $('#save-resource').disabled = !editable;
  $('#save-resource').textContent = preview ? id ? 'Update preview' : 'Add to preview' : id ? 'Save resource' : 'Create resource';
  $('#resource-dialog').showModal();
}
function showResourceStatus(id) {
  const resource = state.resources.find(item => item.id === id);
  if (!resource || !allowed('setResourceActiveStatus')) return;
  rememberInvoker();
  pendingAction = { kind: 'resource', id, value: !resource.isActive };
  const verb = resource.isActive ? 'Deactivate' : 'Reactivate';
  $('#action-eyebrow').textContent = 'Resource status';
  $('#action-title').textContent = `${verb} ${preview ? 'sample ' : ''}resource?`;
  $('#action-context').innerHTML = `<strong>${escape(resource.name)}</strong><p>${escape(resource.building)} · ${escape(resource.category)}</p>`;
  $('#action-description').textContent = resource.isActive ? 'Deactivating marks this listing as inactive. It keeps the record available in the admin workspace.' : 'Reactivating marks this listing as active. It does not verify its current availability or condition.';
  prepareAction(`${verb}${preview ? ' in preview' : ' resource'}`, 'setResourceActiveStatus');
}
function showDeleteResource(id) {
  const resource = state.resources.find(item => item.id === id);
  if (!resource || !allowed('deleteResource')) return;
  rememberInvoker();
  pendingAction = { kind: 'delete-resource', id };
  $('#action-eyebrow').textContent = 'Delete resource';
  $('#action-title').textContent = `Delete ${preview ? 'sample ' : ''}resource?`;
  $('#action-context').innerHTML = `<strong>${escape(resource.name)}</strong><p>${escape(resource.building)} · ${escape(resource.category)}</p>`;
  $('#action-description').textContent = 'Permanently removes this resource and any associated reports and votes from the database. This cannot be undone.';
  prepareAction(`Delete${preview ? ' in preview' : ' resource'}`, 'deleteResource');
}
function showReport(id) {
  const report = state.reports.find(item => item.id === id);
  if (!report) return;
  rememberInvoker();
  pendingAction = { kind: 'report', id, value: !report.moderated };
  $('#action-eyebrow').textContent = 'Report review';
  $('#action-title').textContent = report.moderated ? 'Restore this report?' : 'Mark this report as moderated?';
  $('#action-context').innerHTML = `<strong>${escape(resourceName(report.resourceId))}</strong><span class="report-meta">${escape(report.author)} · ${escape(report.createdAt || 'Timestamp not provided')}</span><p>Reported condition: <strong>${escape(report.condition)}</strong></p><p>${escape(report.comment || 'No comment provided.')}</p><p>${report.confirms} confirms · ${report.disputes} disputes</p>`;
  $('#action-description').textContent = report.moderated ? 'Restoring clears the moderation flag so the report can be included in unmoderated report queries again.' : 'Moderation sets is_moderated to true. Unmoderated report queries exclude it. The report is retained and its resource’s recorded condition stays unchanged.';
  prepareAction(`${report.moderated ? 'Restore' : 'Hide'}${preview ? ' in preview' : ' report'}`, 'setReportModerated');
}
function prepareAction(label, capability) {
  $('#action-mode-note').textContent = preview ? 'Sample preview only. This does not change database records or the student directory. Reloading resets this change.' : allowed(capability) ? 'This action will be submitted to the configured authenticated API.' : unavailable;
  $('#confirm-action').textContent = label;
  $('#confirm-action').disabled = !allowed(capability);
  $('#confirm-action').hidden = !source.can(capability);
  $('#action-error').hidden = true;
  $('#action-dialog').showModal();
}
function setBusy(busy, dialog) {
  state.busy = busy;
  dialog.setAttribute('aria-busy', String(busy));
  for (const button of dialog.querySelectorAll('button')) button.disabled = busy;
  $('#refresh-workspace').disabled = busy;
}
function writeError(target) {
  state.uncertain = !preview;
  target.hidden = false;
  target.textContent = preview ? 'The preview change could not be completed. Close this dialog, refresh the workspace, and try again.' : 'The server change could not be confirmed. Close this dialog and refresh the workspace before trying again; the server may already have applied it.';
  target.focus();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.dataset.section) showSection(button.dataset.section);
  if (button.dataset.openSection) showSection(button.dataset.openSection);
  if (button.dataset.closeDialog) closeDialog(button.dataset.closeDialog);
  if (button.id === 'retry-load' || button.id === 'refresh-workspace') void load();
  if (button.id === 'add-resource') openResource();
  if (button.dataset.resourceAction === 'edit') openResource(button.dataset.resourceId);
  if (button.dataset.resourceAction === 'status') showResourceStatus(button.dataset.resourceId);
  if (button.dataset.reportId) showReport(button.dataset.reportId);
  if (button.dataset.resourceAction === 'delete') showDeleteResource(button.dataset.resourceId);
});
for (const [id, renderList] of [['resource-filters', renderResources], ['report-filters', renderReports]]) {
  $(`#${id}`).addEventListener('submit', event => event.preventDefault());
  $(`#${id}`).addEventListener('input', renderList);
  $(`#${id}`).addEventListener('change', renderList);
  $(`#${id}`).addEventListener('reset', event => {
    // Cancel the native reset so rendering always sees the cleared controls.
    event.preventDefault();
    for (const field of event.currentTarget.querySelectorAll('input, select')) {
      field.value = field.tagName === 'SELECT' ? [...field.options].find(option => option.defaultSelected)?.value ?? field.options[0].value : field.defaultValue;
    }
    renderList();
  });
}
$('#form-errors').addEventListener('click', event => {
  const link = event.target.closest('a');
  if (link) { event.preventDefault(); $(link.getAttribute('href'))?.focus(); }
});
$('#resource-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!allowed(editId ? 'updateResource' : 'createResource')) return;
  const input = Object.fromEntries(new FormData(event.currentTarget));
  const checked = validateResource(input);
  for (const field of event.currentTarget.querySelectorAll('input[type="number"], input[type="time"]')) {
    if (field.validity.badInput || field.validity.stepMismatch) checked.errors[field.name] = 'Enter a valid value using the indicated format and precision.';
  }
  if (Object.keys(checked.errors).length) return formValidation(checked.errors);
  clearErrors();
  const dialog = $('#resource-dialog'), label = $('#save-resource').textContent;
  setBusy(true, dialog);
  $('#save-resource').textContent = preview ? 'Updating preview…' : 'Saving…';
  let succeeded = false;
  try {
    const resource = await source.saveResource(editId, checked.fields);
    const index = state.resources.findIndex(item => item.id === resource.id);
    if (index === -1) state.resources.push(resource); else state.resources[index] = resource;
    notify(preview ? `“${resource.name}” ${editId ? 'updated' : 'added'} in this admin preview only. No database or student directory changes were made.` : `The server confirmed ${editId ? 'the update to' : 'the creation of'} “${resource.name}”.`);
    succeeded = true;
  } catch { writeError($('#form-errors')); }
  finally {
    setBusy(false, dialog);
    $('#save-resource').textContent = label;
    if (state.uncertain) $('#save-resource').disabled = true;
    render();
    if (succeeded) dialog.close();
  }
});
$('#confirm-action').addEventListener('click', async () => {
  const requiredCap = !pendingAction
    ? null
    : pendingAction.kind === 'resource'
      ? 'setResourceActiveStatus'
      : pendingAction.kind === 'delete-resource'
        ? 'deleteResource'
        : 'setReportModerated';
  if (!pendingAction || !allowed(requiredCap)) return;
  const action = pendingAction, dialog = $('#action-dialog'), label = $('#confirm-action').textContent;
  setBusy(true, dialog);
  $('#confirm-action').textContent = preview ? 'Updating preview…' : 'Submitting…';
  let succeeded = false;
  try {
    if (action.kind === 'delete-resource') {
      await source.deleteResource(action.id);
      state.resources = state.resources.filter(item => item.id !== action.id);
      state.reports = state.reports.filter(report => report.resourceId !== action.id);
      notify(preview ? 'Resource removed in this admin preview only.' : 'The server confirmed the resource deletion.');
    } else if (action.kind === 'resource') {
      const record = await source.setResourceActiveStatus(action.id, action.value);
      const index = state.resources.findIndex(item => item.id === record.id);
      if (index !== -1) state.resources[index] = record;
      notify(preview ? 'Resource status changed in this admin preview only. No database or student directory changes were made.' : 'The server confirmed the resource status change.');
    } else {
      const record = await source.setReportModerated(action.id, action.value);
      const index = state.reports.findIndex(item => item.id === record.id);
      if (index !== -1) state.reports[index] = record;
      notify(preview ? 'Report moderation changed in this admin preview only. No database or student directory changes were made.' : 'The server confirmed the report moderation change.');
    }
    succeeded = true;
  } catch { writeError($('#action-error')); }
  finally {
    setBusy(false, dialog);
    $('#confirm-action').textContent = label;
    if (state.uncertain) $('#confirm-action').disabled = true;
    render();
    if (succeeded) dialog.close();
  }
});
window.addEventListener('hashchange', () => {
  const section = location.hash.slice(1);
  if (Object.hasOwn(titles, section)) showSection(section, { updateUrl: false });
});
showSection(location.hash.slice(1), { focus: false, updateUrl: false });
void load();
