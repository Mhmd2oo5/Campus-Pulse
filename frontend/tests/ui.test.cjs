const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../public');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('page scripts keep their required literal ID references after UI elements are removed', () => {
  const pairs = [
    ['js/admin.mjs', 'admin.html'],
    ['js/directory.mjs', 'index.html'],
    ['js/campus-map.mjs', 'index.html'],
    ['js/dashboard.mjs', 'dashboard.html'],
    ['js/forgot-password.mjs', 'forgot-password.html'],
  ];
  for (const [script, page] of pairs) {
    const ids = new Set([...read(page).matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
    const references = [...read(script).matchAll(/\$\(['"]#([\w-]+)['"]\)/g)].map(match => match[1]);
    const missing = [...new Set(references)].filter(id => !ids.has(id));
    assert.deepEqual(missing, [], `${script} references missing elements in ${page}`);
  }
});

test('normal admin presentation omits integration notices while retaining sample and action feedback', () => {
  const html = read('admin.html');
  const script = read('js/admin.mjs');
  assert.doesNotMatch(html + script, /Authenticated server connection|Server connection|configured authenticated|configured session|is_moderated|No sample data was substituted/);
  assert.doesNotMatch(html, /id="(?:mode-badge|mode-notice|integration-title|integration-description|workspace-footer)"|class="sidebar-note"/);
  assert.match(html, /id="sample-notice"[^>]*hidden/);
  for (const id of ['notice', 'load-state', 'form-errors', 'action-description', 'action-error', 'confirm-action']) {
    assert.ok(html.includes(`id="${id}"`), `${id} remains available for user feedback or confirmation`);
  }
});
