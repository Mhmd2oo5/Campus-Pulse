import { previewData, readFlag, resourceFromRow, reportFromRow, uniqueRows, validateResource } from './admin-model.mjs';

export class AdminError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function createAdminSource(api = {}, { timeoutMs = 10000 } = {}) {
  const preview = Object.values(api).every(value => value === null || value === undefined);
  const data = previewData();
  let authorized = false, nextId = data.resources.length + 1;
  const copy = value => structuredClone(value);
  const failure = () => new AdminError('unavailable', 'This server action is unavailable. No preview change was made.');
  const can = action => preview || (authorized && typeof api[action] === 'function');
  async function invoke(action, args, signal) {
    if (typeof api[action] !== 'function') throw failure();
    const controller = new AbortController();
    let timer, abort;
    const canceled = new Promise((_, reject) => {
      abort = () => { controller.abort(); reject(new AdminError('canceled', 'The request was canceled.')); };
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => { controller.abort(); reject(new AdminError('timeout', 'The server did not respond in time.')); }, timeoutMs);
    });
    try {
      if (signal?.aborted) return await canceled;
      return await Promise.race([Promise.resolve().then(() => api[action](...args, { signal: controller.signal })), canceled]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  async function load({ signal } = {}) {
    if (preview) return copy(data);
    authorized = false;
    const session = await invoke('getSession', [], signal);
    let admin = false;
    try { admin = !!session && readFlag(session.is_admin); } catch { /* fail closed */ }
    if (!admin) throw new AdminError('forbidden', 'An authenticated administrator session is required. Demo sign-in does not grant admin access.');
    // Both collections must load before enabling any mutation controls.
    const [resources, reports] = await Promise.all([
      invoke('getAllResources', [{ includeInactive: true }], signal),
      invoke('getAllReports', [{ includeModerated: true }], signal),
    ]);
    const result = { resources: uniqueRows(resources, resourceFromRow), reports: uniqueRows(reports, reportFromRow) };
    authorized = true;
    return result;
  }
  async function saveResource(resourceId, input, { signal } = {}) {
    const action = resourceId ? 'updateResource' : 'createResource';
    if (!can(action)) throw failure();
    const checked = validateResource(input);
    if (!checked.valid) throw new AdminError('validation', 'Correct the resource fields before saving.');
    if (preview) {
      const record = { id: resourceId || `preview-resource-${nextId++}`, ...checked.fields };
      if (resourceId) {
        const index = data.resources.findIndex(item => item.id === resourceId);
        if (index === -1) throw new AdminError('missing', 'This resource is no longer available.');
        data.resources[index] = record;
      } else data.resources.push(record);
      return copy(record);
    }
    const row = await invoke(action, resourceId ? [resourceId, checked.fields] : [checked.fields], signal);
    const record = resourceFromRow(row);
    if (resourceId && record.id !== resourceId) throw new AdminError('invalid', 'The server returned a different resource.');
    return record;
  }
  async function setResourceActiveStatus(resourceId, active, { signal } = {}) {
    if (!can('setResourceActiveStatus')) throw failure();
    const isActive = readFlag(active);
    if (preview) {
      const resource = data.resources.find(item => item.id === resourceId);
      if (!resource) throw new AdminError('missing', 'This resource is no longer available.');
      resource.isActive = isActive;
      return copy(resource);
    }
    const resource = resourceFromRow(await invoke('setResourceActiveStatus', [resourceId, isActive], signal));
    if (resource.id !== resourceId || resource.isActive !== isActive) throw new AdminError('invalid', 'Resource status was not confirmed.');
    return resource;
  }
  async function setReportModerated(reportId, moderated, { signal } = {}) {
    if (!can('setReportModerated')) throw failure();
    const value = readFlag(moderated);
    if (preview) {
      const report = data.reports.find(item => item.id === reportId);
      if (!report) throw new AdminError('missing', 'This report is no longer available.');
      report.moderated = value;
      return copy(report);
    }
    const report = reportFromRow(await invoke('setReportModerated', [reportId, value], signal));
    if (report.id !== reportId || report.moderated !== value) throw new AdminError('invalid', 'Report moderation was not confirmed.');
    return report;
  }

  async function deleteResource(resourceId, { signal } = {}) {
    if (!can('deleteResource')) throw failure();
    if (preview) {
      const index = data.resources.findIndex(item => item.id === resourceId);
      if (index === -1) throw new AdminError('missing', 'This resource is no longer available.');
      data.resources.splice(index, 1);
      data.reports = data.reports.filter(report => report.resourceId !== resourceId);
      return { deletedId: resourceId };
    }
    const result = await invoke('deleteResource', [resourceId], signal);
    return { deletedId: String(result?.deletedId ?? resourceId) };
  }
  return { mode: preview ? 'preview' : 'server', can, load, saveResource, setResourceActiveStatus, deleteResource, setReportModerated };
}
