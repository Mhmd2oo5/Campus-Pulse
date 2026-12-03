// Shared helpers for the reports panel and the dashboard (Member 2).

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = 'NETWORK', data = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// JSON request helper. Sends the session cookie, parses JSON, and turns every
// failure into an ApiClientError with a message that is safe to show.
export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiClientError('Cannot reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON body */ }
  if (!response.ok) {
    throw new ApiClientError(data?.error || `Request failed (${response.status}).`, { status: response.status, code: data?.code || 'HTTP_ERROR', data });
  }
  return data;
}

export function loginUrl() {
  return `login.html?next=${encodeURIComponent(location.pathname.split('/').pop() + location.search)}`;
}

// Tiny element builder. Text always goes through textContent, so user-written
// comments and names can never inject HTML.
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function timeAgo(minutes) {
  const m = Math.floor(Math.max(0, Number(minutes) || 0));
  if (m < 1) return 'just now';
  if (m === 1) return '1 minute ago';
  if (m < 120) return `${m} minutes ago`;
  const hours = Math.floor(m / 60);
  if (hours < 48) return `${hours} hours ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

export const statusClass = status => `status-${String(status || 'unknown').toLowerCase()}`;

// Lets an open dashboard refresh the moment a report or vote happens in another
// tab (or elsewhere on the page). Falls back silently where unsupported.
const CHANNEL = 'campus-pulse-data';
let channel = null;
try { channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null; } catch { channel = null; }

export function notifyDataChanged(detail = {}) {
  try { channel?.postMessage(detail); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('cp:data-changed', { detail }));
}

export function onDataChanged(callback) {
  const handler = event => callback(event.detail || event.data || {});
  window.addEventListener('cp:data-changed', handler);
  channel?.addEventListener('message', handler);
  return () => { window.removeEventListener('cp:data-changed', handler); channel?.removeEventListener('message', handler); };
}
