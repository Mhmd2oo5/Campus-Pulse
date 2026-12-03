// Forgot password: (1) request a code by email, (2) enter the code and a new password.
// Codes and passwords are only held in the form fields; nothing is saved in browser storage.
import { validateRequest, validateReset, digitsOnly, DEFAULT_COOLDOWN_SECONDS } from './reset-model.mjs';

const $ = selector => document.querySelector(selector);
const requestForm = $('#request-form'), resetForm = $('#reset-form'), success = $('#reset-success');
const requestError = $('#request-error'), resetError = $('#reset-error');
const requestStatus = $('#request-status'), resetStatus = $('#reset-status');
const sendBtn = $('#send-code-btn'), resetBtn = $('#reset-btn'), resendBtn = $('#resend-btn');
const resendHelp = $('#resend-help'), intro = $('#reset-intro');
const REQUEST_TIMEOUT_MS = 15000;

let email = '', resendAt = 0, busy = false, timer = null;

async function post(path, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(body), signal: controller.signal,
    });
  } catch (error) {
    throw Object.assign(new Error(error.name === 'AbortError'
      ? 'The server did not respond in time. Please try again.'
      : 'Unable to connect to the server. Check your connection and try again.'), { kind: 'network' });
  } finally { clearTimeout(timeout); }
  let data = null;
  try { data = await response.json(); } catch { /* not JSON */ }
  if (!response.ok) {
    throw Object.assign(new Error(typeof data?.message === 'string' && data.message ? data.message : 'Something went wrong. Please try again.'), { kind: 'http', status: response.status });
  }
  return data || {};
}

function clearErrors(form, box) {
  box.hidden = true; box.replaceChildren();
  for (const input of form.querySelectorAll('input')) {
    input.removeAttribute('aria-invalid');
    const slot = $(`#error-${input.id}`);
    if (slot) slot.textContent = '';
  }
}
function showError(box, message) { box.textContent = message; box.hidden = false; box.focus(); }
function showFieldErrors(form, box, errors, idFor) {
  const heading = document.createElement('p');
  heading.textContent = 'Check these fields before continuing:';
  const list = document.createElement('ul');
  for (const [name, message] of Object.entries(errors)) {
    const input = $(`#${idFor[name]}`);
    input.setAttribute('aria-invalid', 'true');
    const slot = $(`#error-${input.id}`);
    if (slot) slot.textContent = message;
    const item = document.createElement('li'), link = document.createElement('a');
    link.href = `#${input.id}`; link.textContent = message;
    link.addEventListener('click', event => { event.preventDefault(); input.focus(); });
    item.append(link); list.append(item);
  }
  box.replaceChildren(heading, list); box.hidden = false; box.focus();
}

function setBusy(value) {
  busy = value;
  requestForm.setAttribute('aria-busy', String(value)); resetForm.setAttribute('aria-busy', String(value));
  sendBtn.disabled = value;
  resetBtn.disabled = value;
  for (const input of [...requestForm.querySelectorAll('input'), ...resetForm.querySelectorAll('input')]) input.disabled = value;
  updateResend();
}

function updateResend() {
  const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
  resendBtn.disabled = busy || remaining > 0;
  resendBtn.textContent = remaining > 0 ? `Send a new code (${remaining}s)` : 'Send a new code';
  resendHelp.textContent = remaining > 0
    ? `You can ask for another code in ${remaining} second${remaining === 1 ? '' : 's'}.`
    : 'Did not get it? Check spam, then request a new code.';
}

function startCooldown(seconds) {
  resendAt = Date.now() + (Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_COOLDOWN_SECONDS) * 1000;
  clearInterval(timer);
  timer = setInterval(updateResend, 1000);
  updateResend();
}

function showResetStep(message) {
  requestForm.hidden = true; resetForm.hidden = false;
  intro.textContent = `${message} Enter it below with your new password.`;
  intro.focus();
}

async function sendCode(address, { fromResend = false } = {}) {
  const checked = validateRequest({ email: address });
  if (!checked.valid) return showFieldErrors(requestForm, requestError, checked.errors, { email: 'reset-email' });
  setBusy(true);
  const status = fromResend ? resetStatus : requestStatus;
  status.textContent = 'Sending the code…';
  try {
    const result = await post('/api/auth/forgot-password', checked.fields);
    email = checked.fields.email;
    startCooldown(result.cooldownSeconds);
    status.textContent = '';
    if (fromResend) {
      resetStatus.textContent = 'If the email is registered, a new code is on its way.';
      $('#reset-code').value = '';
    } else {
      showResetStep(result.message || 'A reset code has been sent if the email is registered.');
    }
  } catch (error) {
    status.textContent = '';
    showError(fromResend ? resetError : requestError, error.message);
  } finally { setBusy(false); if (!resetForm.hidden) $('#reset-code').focus(); }
}

requestForm.addEventListener('submit', event => {
  event.preventDefault();
  if (busy) return;
  clearErrors(requestForm, requestError);
  sendCode($('#reset-email').value);
});

resendBtn.addEventListener('click', () => {
  if (busy || resendBtn.disabled) return;
  clearErrors(resetForm, resetError);
  resetStatus.textContent = '';
  sendCode(email, { fromResend: true });
});

$('#change-email-btn').addEventListener('click', () => {
  if (busy) return;
  clearErrors(resetForm, resetError);
  resetForm.reset(); resetStatus.textContent = '';
  resetForm.hidden = true; requestForm.hidden = false;
  $('#reset-email').focus();
});

$('#reset-code').addEventListener('input', event => { event.target.value = digitsOnly(event.target.value); });

resetForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  clearErrors(resetForm, resetError);
  const checked = validateReset({
    email, code: $('#reset-code').value,
    newPassword: $('#reset-new-password').value, confirmPassword: $('#reset-confirm-password').value,
  });
  if (!checked.valid) {
    return showFieldErrors(resetForm, resetError, checked.errors, {
      email: 'reset-code', code: 'reset-code', newPassword: 'reset-new-password', confirmPassword: 'reset-confirm-password',
    });
  }
  setBusy(true);
  resetStatus.textContent = 'Updating your password…';
  try {
    await post('/api/auth/reset-password', { email: checked.fields.email, code: checked.fields.code, newPassword: checked.fields.newPassword });
    clearInterval(timer);
    resetForm.reset(); resetForm.hidden = true; requestForm.hidden = true;
    success.hidden = false; success.focus();
  } catch (error) {
    resetStatus.textContent = '';
    showError(resetError, error.message);
    if (error.status === 423) $('#reset-code').value = '';
  } finally { setBusy(false); }
});
