const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let model, state, createAuthApi;
before(async () => {
  model = await import('../../public/js/auth-model.mjs');
  state = await import('../../public/js/auth-state.mjs');
  ({ createAuthApi } = await import('../../public/js/auth-api.mjs'));
});
const email = 'student@mail.aub.edu';
const fields = { firstName: ' Student ', lastName: ' Example ', email: ' Student@MAIL.AUB.EDU ', password: 'sample-password' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const user = { id: 1, email, is_email_verified: 1, is_admin: 1 };
function memoryStorage(data = {}) {
  const items = new Map(Object.entries(data));
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key), items };
}

test('auth validation matches university domain, names and existing password policy', () => {
  const result = model.validateAuth('register', fields);
  assert.equal(result.valid, true);
  assert.equal(result.fields.email, email);
  assert.equal(result.fields.firstName, 'Student');
  assert.equal(result.fields.password, fields.password);
  const invalid = model.validateAuth('register', { firstName: ' ', lastName: 'x'.repeat(101), email: 'student@aub.edu', password: 'short' });
  assert.deepEqual(Object.keys(invalid.errors).sort(), ['email', 'firstName', 'lastName', 'password']);
  for (const address of [null, 'student@mail.aub.edu.evil.test', 'a b@mail.aub.edu', 'student@other.edu', '<img>@mail.aub.edu']) assert.equal(model.validEmail(address), false);
});
test('login does not trim passwords or impose signup rules on existing credentials', () => {
  assert.equal(model.validateAuth('login', { email, password: ' a ' }).fields.password, ' a ');
  assert.equal(model.validateAuth('login', { email, password: '' }).valid, false);
});
test('six-digit code validation preserves leading zeroes and rejects malformed values', () => {
  assert.equal(model.validateAuth('verify', { email, code: ' 012345 ' }).fields.code, '012345');
  for (const code of ['12345', '1234567', '12e345', '12 345', '١٢٣٤٥٦', 123456]) assert.equal(model.validateAuth('verify', { email, code }).valid, false);
});
test('cooldown uses elapsed time, ceilings and server values rather than decrementing a counter', () => {
  assert.equal(model.RESEND_COOLDOWN_SECONDS, 120);
  assert.equal(model.remainingCooldown(121001, 1000), 121);
  assert.equal(model.remainingCooldown(120000, 80000), 40);
  assert.equal(model.remainingCooldown(120000, 121000), 0);
  assert.equal(model.cooldownSeconds(7.1), 8);
  for (const seconds of [null, -1, '5', Infinity]) assert.equal(model.cooldownSeconds(seconds), 120);
});
test('pending state whitelists only email/deadline and survives a reload read', () => {
  const storage = memoryStorage();
  assert.equal(state.savePending({ email: fields.email, resendAt: 120000, password: 'never-store', code: '012345', user, token: 'never-store' }, storage), true);
  assert.deepEqual(JSON.parse(storage.getItem(state.PENDING_KEY)), { email, resendAt: 120000 });
  assert.deepEqual(state.readPending(storage), { email, resendAt: 120000 });
  state.clearPending(storage);
  assert.equal(state.readPending(storage), null);
});
test('corrupt, missing, unavailable and full storage do not block authentication', () => {
  assert.equal(state.readPending(memoryStorage({ [state.PENDING_KEY]: '{' })), null);
  assert.equal(state.readPending(memoryStorage({ [state.PENDING_KEY]: JSON.stringify({ email: 'wrong', resendAt: 2 }) })), null);
  assert.equal(state.readPending(null), null);
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); }, removeItem() { throw Error('blocked'); } };
  assert.equal(state.readPending(blocked), null);
  assert.equal(state.savePending({ email, resendAt: 0 }, blocked), false);
  assert.equal(state.savePending({ email: 'wrong' }, blocked), false);
  assert.doesNotThrow(() => state.clearLegacyAuth(blocked, blocked));
  assert.doesNotThrow(() => state.clearPending(blocked));
});
test('legacy demo identities/passwords are removed without clearing saved places', () => {
  const local = memoryStorage({ cp_users: 'old-demo-passwords', cp_current_user: 'fake-admin', cp_saved_resources: '["library-quiet"]' });
  const session = memoryStorage({ cp_current_user: 'fake-user', cp_pending_email: email, [state.PENDING_KEY]: JSON.stringify({ email, resendAt: 0 }) });
  state.clearLegacyAuth(local, session);
  assert.equal(local.getItem('cp_users'), null);
  assert.equal(local.getItem('cp_current_user'), null);
  assert.equal(session.getItem('cp_current_user'), null);
  assert.equal(session.getItem('cp_pending_email'), null);
  assert.equal(local.getItem('cp_saved_resources'), '["library-quiet"]');
  assert.equal(state.readPending(session).email, email);
});
test('API calls use the four actual backend routes, exact payload fields and session credentials', async () => {
  const calls = [];
  const api = createAuthApi({ fetchImpl: async (url, options) => {
    calls.push([url, options]);
    if (url.endsWith('/register')) return json({ requiresVerification: true, email, user: { ...user, is_email_verified: 0 } }, 201);
    if (url.endsWith('/resend-code')) return json({ message: 'Code sent.', cooldownSeconds: 120 });
    return json({ message: 'Accepted.', user });
  } });
  const registration = await api.request('register', { ...fields, isAdmin: true });
  assert.match(registration.message, /Account created/);
  await api.request('verify', { email, code: '012345', password: 'excluded' });
  await api.request('resend', { email, code: 'excluded' });
  const login = await api.request('login', { email, password: fields.password, is_admin: true });
  assert.deepEqual(calls.map(([url]) => url), ['/api/auth/register', '/api/auth/verify-email', '/api/auth/resend-code', '/api/auth/login']);
  assert.deepEqual(JSON.parse(calls[0][1].body), { email, firstName: 'Student', lastName: 'Example', password: fields.password });
  assert.deepEqual(JSON.parse(calls[1][1].body), { email, code: '012345' });
  assert.deepEqual(JSON.parse(calls[2][1].body), { email });
  for (const [, options] of calls) {
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'include');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.equal(login.user, undefined);
  assert.equal(login.is_admin, undefined);
  assert.equal(login.token, undefined);
  assert.equal(login.isAdmin, true); // current backend's verified role response
});
test('all configured auth paths exist in backend route definitions', async () => {
  const routes = fs.readFileSync(path.join(__dirname, '../../backend/routes/auth.cjs'), 'utf8');
  for (const endpoint of ['register', 'verify-email', 'resend-code', 'login']) assert.ok(routes.includes(`router.post("/api/auth/${endpoint}"`));
});
test('invalid input fails before any network request', async () => {
  let calls = 0;
  const api = createAuthApi({ fetchImpl: async () => { calls++; return json({}); } });
  await assert.rejects(api.request('register', {}), { kind: 'validation' });
  await assert.rejects(api.request('verify', { email, code: 'bad' }), { kind: 'validation' });
  await assert.rejects(api.request('unknown', { email }), TypeError);
  assert.equal(calls, 0);
});
test('login 403 verification flow requires the backend flag and matching email', async () => {
  for (const payload of [{ requiresVerification: true, email }, { requiresVerification: true, email: 'another@mail.aub.edu' }, { requiresVerification: 'true', email }]) {
    const api = createAuthApi({ fetchImpl: async () => json({ message: 'Verify email.', ...payload }, 403) });
    await assert.rejects(api.request('login', { email, password: fields.password }), error => {
      assert.equal(error.requiresVerification, payload.requiresVerification === true && payload.email === email);
      return true;
    });
  }
});
test('incorrect, expired, locked and duplicate-account server messages/statuses remain actionable', async () => {
  for (const status of [400, 401, 404, 409, 410, 423, 500]) {
    const api = createAuthApi({ fetchImpl: async () => json({ message: `Fixture status ${status}` }, status) });
    await assert.rejects(api.request('verify', { email, code: '012345' }), { kind: 'http', status, message: `Fixture status ${status}` });
  }
});
test('resend 429 respects retryAfterSeconds; success uses cooldownSeconds', async () => {
  const denied = createAuthApi({ fetchImpl: async () => json({ message: 'Wait.', retryAfterSeconds: 17 }, 429) });
  await assert.rejects(denied.request('resend', { email }), { status: 429, retryAfterSeconds: 17 });
  const accepted = createAuthApi({ fetchImpl: async () => json({ message: 'Sent.', cooldownSeconds: 120 }) });
  assert.equal((await accepted.request('resend', { email })).cooldownSeconds, 120);
});
test('malformed JSON/HTML and incomplete successes cannot become authentication success', async () => {
  const bodies = [new Response('<html>404</html>', { status: 404 }), new Response('{', { headers: { 'Content-Type': 'application/json' } }), json(null), json([]), json({ user: { ...user, email: 'other@mail.aub.edu' } }), json({ user: { ...user, is_email_verified: 0 } })];
  for (const response of bodies) await assert.rejects(createAuthApi({ fetchImpl: async () => response }).request('login', { email, password: fields.password }), { kind: 'response' });
  await assert.rejects(createAuthApi({ fetchImpl: async () => json({}) }).request('register', fields), { kind: 'response' });
  await assert.rejects(createAuthApi({ fetchImpl: async () => json({}) }).request('resend', { email }), { kind: 'response' });
});
test('network failures, timeouts and aborts are explicit and never retried automatically', async () => {
  let calls = 0, aborted = false;
  await assert.rejects(createAuthApi({ fetchImpl: async () => { calls++; throw Error('offline'); } }).request('resend', { email }), { kind: 'network' });
  assert.equal(calls, 1);
  const api = createAuthApi({ timeoutMs: 15, fetchImpl: async (_, { signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); }) });
  await assert.rejects(api.request('login', { email, password: fields.password }), { kind: 'timeout' });
  assert.equal(aborted, true);
  const controller = new AbortController();
  const pending = api.request('resend', { email }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { kind: 'canceled' });
});
test('timeout covers stalled JSON response bodies as well as connection delays', async () => {
  const api = createAuthApi({ timeoutMs: 15, fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/json' }), json: () => new Promise(() => {}) }) });
  await assert.rejects(api.request('login', { email, password: fields.password }), { kind: 'timeout' });
});
