import { createAuthApi } from './auth-api.mjs';
import { validateAuth, universityEmail, validEmail, remainingCooldown, RESEND_COOLDOWN_SECONDS } from './auth-model.mjs';
import { clearLegacyAuth, readPending, savePending, clearPending } from './auth-state.mjs';

clearLegacyAuth();
const api = createAuthApi();
const $ = selector => document.querySelector(selector);
const form = document.querySelector('form[data-auth-action]');
const action = form.dataset.authAction;
const prefix = form.dataset.prefix;
const errorBox = $(`#${prefix}-error`), status = $(`#${prefix}-status`), submit = form.querySelector('[type="submit"]');
let busy = false, busyOperation = null, completed = false, blockedEmail = null, resendAt = 0;

function clearFeedback() {
  errorBox.hidden = true;
  errorBox.replaceChildren();
  status.textContent = '';
  for (const input of form.querySelectorAll('input')) {
    input.removeAttribute('aria-invalid');
    const error = $(`#error-${input.id}`);
    if (error) error.textContent = '';
  }
}
function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  errorBox.focus();
}
function showValidation(errors) {
  clearFeedback();
  const heading = document.createElement('p');
  heading.textContent = 'Check these fields before continuing:';
  const list = document.createElement('ul');
  for (const [name, message] of Object.entries(errors)) {
    const input = form.elements.namedItem(name);
    input.setAttribute('aria-invalid', 'true');
    $(`#error-${input.id}`).textContent = message;
    const item = document.createElement('li'), link = document.createElement('a');
    link.href = `#${input.id}`;
    link.textContent = message;
    link.addEventListener('click', event => { event.preventDefault(); input.focus(); });
    item.append(link); list.append(item);
  }
  errorBox.replaceChildren(heading, list);
  errorBox.hidden = false;
  errorBox.focus();
}
function updateControls() {
  submit.disabled = busy || completed || blockedEmail === universityEmail(form.elements.email.value);
  if (action === 'verify') {
    const remaining = remainingCooldown(resendAt);
    $('#resend-code-btn').disabled = busy || completed || !!remaining || blockedEmail === universityEmail(form.elements.email.value);
    $('#resend-code-btn').textContent = busyOperation === 'resend' ? 'Sending code…' : remaining ? `Resend Code (${remaining}s)` : 'Resend Code';
    $('#resend-help').textContent = completed ? 'Your email has been verified. Continue to Log in to check your credentials.' : remaining ? `Another code can be requested in ${remaining} second${remaining === 1 ? '' : 's'}.` : 'Request another code if the previous one has expired or did not arrive. Check spam first.';
  }
}
function setBusy(value, operation = action) {
  busy = value;
  busyOperation = value ? operation : null;
  form.setAttribute('aria-busy', String(value));
  for (const input of form.querySelectorAll('input')) input.disabled = value || completed;
  updateControls();
}
function rememberEmail(email, deadline = resendAt) {
  savePending({ email, resendAt: deadline });
}
function verificationRedirect(email) {
  // Pending email/deadline are convenience data, never authentication state.
  const stored = savePending({ email, resendAt: Date.now() + RESEND_COOLDOWN_SECONDS * 1000 });
  location.assign(stored ? 'verify-email.html' : 'verify-email.html?email-required=1');
}
function onError(error, operation) {
  if (error.kind === 'validation') return showValidation(error.errors);
  if (error.status === 429 && action === 'verify') {
    resendAt = Date.now() + error.retryAfterSeconds * 1000;
    rememberEmail(universityEmail(form.elements.email.value));
  }
  if (action === 'verify' && [410, 423].includes(error.status)) blockedEmail = universityEmail(form.elements.email.value);
  const unconfirmed = ['network', 'timeout', 'canceled', 'response'].includes(error.kind);
  if (operation === 'resend' && unconfirmed) {
    // A lost response might still have sent an email. Do not encourage repeats.
    resendAt = Date.now() + RESEND_COOLDOWN_SECONDS * 1000;
    rememberEmail(universityEmail(form.elements.email.value));
  }
  const guidance = unconfirmed && operation === 'register' ? ' Check your inbox and use Verify email before trying to register again.' :
    unconfirmed && operation === 'resend' ? ' Check your inbox and wait before requesting another code.' : '';
  showError(`${error.message || 'The request could not be completed.'}${guidance}`);
}

if (action === 'verify') {
  // Support existing verification links, then remove email from URL/history.
  const params = new URLSearchParams(location.search);
  const manualEntry = params.get('email-required') === '1';
  if (manualEntry) clearPending();
  const pending = manualEntry ? null : readPending();
  const linkedEmail = universityEmail(params.get('email'));
  const email = manualEntry ? '' : validEmail(linkedEmail) ? linkedEmail : pending?.email || '';
  form.elements.email.value = email;
  resendAt = manualEntry ? Date.now() + RESEND_COOLDOWN_SECONDS * 1000 : pending?.resendAt || 0;
  if (email) rememberEmail(email);
  if (location.search) history.replaceState(null, '', 'verify-email.html' + location.hash);
  let timer;
  const startTimer = () => { clearInterval(timer); timer = setInterval(updateControls, 1000); };
  startTimer();
  window.addEventListener('pagehide', () => clearInterval(timer));
  // A restored back/forward page must not keep an old code in the form.
  window.addEventListener('pageshow', () => {
    form.elements.code.value = '';
    const pending = readPending();
    if (pending?.email === universityEmail(form.elements.email.value)) resendAt = Math.max(resendAt, pending.resendAt);
    startTimer();
    updateControls();
  });
  form.elements.email.addEventListener('input', () => {
    form.elements.code.value = '';
    const email = universityEmail(form.elements.email.value);
    if (validEmail(email)) rememberEmail(email);
    updateControls();
  });
  $('#resend-code-btn').addEventListener('click', async () => {
    if (busy || completed || remainingCooldown(resendAt) || blockedEmail === universityEmail(form.elements.email.value)) return;
    clearFeedback();
    const checked = validateAuth('resend', { email: form.elements.email.value });
    if (!checked.valid) return showValidation(checked.errors);
    form.elements.email.value = checked.fields.email;
    form.elements.code.value = '';
    setBusy(true, 'resend');
    $('#resend-code-btn').textContent = 'Sending code…';
    status.textContent = 'Requesting a new verification code…';
    try {
      const result = await api.request('resend', checked.fields);
      resendAt = Date.now() + result.cooldownSeconds * 1000;
      rememberEmail(checked.fields.email);
      status.textContent = result.message;
    } catch (error) { status.textContent = ''; onError(error, 'resend'); }
    finally { setBusy(false); }
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || completed || blockedEmail === universityEmail(form.elements.email.value)) return;
  clearFeedback();
  const checked = validateAuth(action, Object.fromEntries(new FormData(form)));
  if (!checked.valid) return showValidation(checked.errors);
  form.elements.email.value = checked.fields.email;
  const label = submit.textContent;
  // Clear submitted secrets from the DOM; they exist only in this request.
  if (form.elements.password) form.elements.password.value = '';
  if (form.elements.code) form.elements.code.value = '';
  if (action === 'verify') rememberEmail(checked.fields.email);
  setBusy(true);
  submit.textContent = action === 'register' ? 'Creating account…' : action === 'verify' ? 'Verifying…' : 'Checking credentials…';
  status.textContent = action === 'register' ? 'Creating your account and requesting a verification email…' : action === 'verify' ? 'Checking your verification code…' : 'Checking your email and password…';
  try {
    const result = await api.request(action, checked.fields);
    if (action === 'register') {
      status.textContent = result.message;
      verificationRedirect(result.email);
    } else if (action === 'verify') {
      clearPending();
      completed = true;
      status.textContent = result.message;
      $('#verify-success').hidden = false;
      $('#verify-success').focus();
    } else {
      clearPending();
      status.textContent = 'Your credentials were accepted. Opening campus browsing…';
      // No server session is established by the current route. The homepage
      // remains signed out and explains the limitation, even for admin users.
      location.assign('index.html?auth=session-required');
    }
  } catch (error) {
    status.textContent = '';
    if (action === 'login' && error.requiresVerification) verificationRedirect(error.email);
    else onError(error, action);
  } finally {
    checked.fields.password = undefined;
    checked.fields.code = undefined;
    submit.textContent = label;
    setBusy(false);
  }
});

// Clear browser-restored secret fields and stale loading state on history use.
window.addEventListener('pageshow', event => {
  if (form.elements.password) form.elements.password.value = '';
  if (event.persisted && !completed) setBusy(false);
});
updateControls();
