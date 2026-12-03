import { resources as sampleResources } from './directory-model.mjs';
import { normalizeResourceRow, normalizeResourceRows } from './resource-adapter.mjs';

// URL configuration is trusted, checked-in configuration, never a query string.
// The default preview makes no network requests. There is no implicit fallback
// on request errors: the UI must visibly offer sample mode instead.
export function createResourceSource({ listUrl = null, detailUrl = null, fetchImpl = globalThis.fetch, baseUrl = globalThis.location?.href, timeoutMs = 10000 } = {}) {
  const mode = listUrl ? 'database' : 'sample';

  async function readJson(url, { signal, allowMissing = false } = {}) {
    const resolved = new URL(url, baseUrl);
    if (!['http:', 'https:'].includes(resolved.protocol) || resolved.origin !== new URL(baseUrl).origin || resolved.username || resolved.password) {
      throw new TypeError('Resource URLs must use the site origin.');
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, timeoutMs);
    try {
      const response = await fetchImpl(resolved.href, { signal: controller.signal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (allowMissing && response.status === 404) return null;
      if (!response.ok) throw new Error(`Resource request failed (${response.status}).`);
      if (!/\bapplication\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get('content-type') || '')) throw new TypeError('Expected a JSON resource response.');
      return await response.json();
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  return {
    mode,
    detailAvailable: mode === 'database' && typeof detailUrl === 'function',
    async loadResources({ signal } = {}) {
      return mode === 'sample' ? sampleResources : normalizeResourceRows(await readJson(listUrl, { signal }));
    },
    async loadResource(id, { resources = [], signal } = {}) {
      if (mode === 'sample' || typeof detailUrl !== 'function') return resources.find(resource => resource.id === id) || null;
      const row = await readJson(detailUrl(id), { signal, allowMissing: true });
      if (row === null) return null;
      const resource = normalizeResourceRow(row);
      if (resource.id !== id) throw new TypeError('The resource response has a different id.');
      return resource;
    },
  };
}
