const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let model;
before(async () => { model = await import('../../public/js/reset-model.mjs'); });

test('request validation requires a university email and normalizes it', () => {
  assert.equal(model.validateRequest({ email: ' Student@MAIL.AUB.EDU ' }).fields.email, 'student@mail.aub.edu');
  assert.equal(model.validateRequest({ email: 'student@mail.aub.edu' }).valid, true);
  for (const bad of ['', 'a@gmail.com', 'a@mail.aub.edu.evil.com', undefined, 42]) {
    assert.equal(model.validateRequest({ email: bad }).valid, false, String(bad));
  }
});

test('reset validation checks code, password length, byte limit and confirmation', () => {
  const ok = { email: 'student@mail.aub.edu', code: '123456', newPassword: 'secret1', confirmPassword: 'secret1' };
  assert.equal(model.validateReset(ok).valid, true);
  assert.ok(model.validateReset({ ...ok, code: '12345' }).errors.code);
  assert.ok(model.validateReset({ ...ok, code: '12345a' }).errors.code);
  assert.ok(model.validateReset({ ...ok, newPassword: '12345', confirmPassword: '12345' }).errors.newPassword);
  assert.ok(model.validateReset({ ...ok, newPassword: 'x'.repeat(73), confirmPassword: 'x'.repeat(73) }).errors.newPassword);
  assert.ok(model.validateReset({ ...ok, newPassword: 'é'.repeat(37), confirmPassword: 'é'.repeat(37) }).errors.newPassword, '37 two-byte characters exceed 72 bytes');
  assert.equal(model.validateReset({ ...ok, newPassword: 'x'.repeat(72), confirmPassword: 'x'.repeat(72) }).valid, true);
  assert.ok(model.validateReset({ ...ok, confirmPassword: 'different' }).errors.confirmPassword);
  assert.ok(model.validateReset({ ...ok, confirmPassword: '' }).errors.confirmPassword);
});

test('digitsOnly keeps at most six digits', () => {
  assert.equal(model.digitsOnly('12 34-56789'), '123456');
  assert.equal(model.digitsOnly(null), '');
});

test('the page has its fields, labels and no browser storage use', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../public/forgot-password.html'), 'utf8');
  for (const id of ['reset-email', 'reset-code', 'reset-new-password', 'reset-confirm-password']) {
    assert.match(html, new RegExp(`<label for="${id}"`), `${id} has a label`);
  }
  const script = fs.readFileSync(path.join(__dirname, '../../public/js/forgot-password.mjs'), 'utf8');
  assert.doesNotMatch(script, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(script, /innerHTML/);
});
