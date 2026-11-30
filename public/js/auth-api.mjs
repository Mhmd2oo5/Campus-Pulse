import { validateAuth, universityEmail, validEmail, verifiedFlag, cooldownSeconds } from './auth-model.mjs';

const paths = Object.freeze({ register: '/api/auth/register', verify: '/api/auth/verify-email', resend: '/api/auth/resend-code', login: '/api/auth/login' });
const fallbackMessages = { register: 'Unable to register right now.', verify: 'Unable to verify this code.', resend: 'Unable to send another code.', login: 'Unable to log in right now.' };
const successMessages = { register: 'Account created. Check your email for a verification code.', verify: 'Email verified successfully.', resend: 'A new verification code was requested.', login: 'Your credentials were accepted.' };
export class AuthError extends Error {
  constructor(message, details = {}) { super(message); Object.assign(this, details); }
}

export function createAuthApi({ fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  async function request(action, input, { signal } = {}) {
    if (!Object.hasOwn(paths, action)) throw new TypeError('Unknown authentication action.');
    const checked = validateAuth(action, input);
    if (!checked.valid) throw new AuthError('Check the highlighted fields.', { kind: 'validation', errors: checked.errors });
    const controller = new AbortController();
    let timer, cancel;
    const interrupted = new Promise((_, reject) => {
      cancel = () => { controller.abort(); reject(new AuthError('The request was canceled. Its result could not be confirmed.', { kind: 'canceled' })); };
      if (signal?.aborted) cancel();
      else signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => { controller.abort(); reject(new AuthError('The server did not respond in time. The result could not be confirmed.', { kind: 'timeout' })); }, timeoutMs);
    });
    try {
      if (signal?.aborted) return await interrupted;
      return await Promise.race([(async () => {
        let response;
        try {
          response = await fetchImpl(paths[action], {
            method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            credentials: 'same-origin', cache: 'no-store', redirect: 'error',
            body: JSON.stringify(checked.fields), signal: controller.signal,
          });
        } catch {
          throw new AuthError('Unable to connect to the server. The result could not be confirmed.', { kind: 'network' });
        }
        let data;
        try {
          if (!response.headers.get('content-type')?.includes('application/json')) throw new TypeError('Not JSON');
          data = await response.json();
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid response');
        } catch {
          throw new AuthError('The server returned an unexpected response. The result could not be confirmed.', { kind: 'response', status: response.status });
        }
        const message = typeof data.message === 'string' && data.message.trim() ? data.message.trim().slice(0, 500) : fallbackMessages[action];
        if (!response.ok) {
          const email = universityEmail(data.email);
          throw new AuthError(message, {
            kind: 'http', status: response.status,
            requiresVerification: action === 'login' && response.status === 403 && data.requiresVerification === true && email === checked.fields.email,
            email: validEmail(email) ? email : null,
            retryAfterSeconds: response.status === 429 ? cooldownSeconds(data.retryAfterSeconds) : null,
          });
        }
        const email = universityEmail(data.email || data.user?.email);
        if (action === 'register' && (data.requiresVerification !== true || email !== checked.fields.email)) throw new AuthError('The registration response could not be confirmed. Check your email before signing up again.', { kind: 'response' });
        if ((action === 'login' || action === 'verify') && (email !== checked.fields.email || !verifiedFlag(data.user?.is_email_verified))) throw new AuthError('The server response did not confirm this account. Please try again later.', { kind: 'response' });
        if (action === 'resend' && (typeof data.message !== 'string' || !data.message.trim() || typeof data.cooldownSeconds !== 'number' || !Number.isFinite(data.cooldownSeconds) || data.cooldownSeconds < 0)) throw new AuthError('The resend response could not be confirmed. Check your inbox before requesting another code.', { kind: 'response' });
        // The current login route checks credentials but creates no session.
        // Discard user/role fields rather than turn a JSON record into a login.
        return { message: typeof data.message === 'string' && data.message.trim() ? message : successMessages[action], email: checked.fields.email, cooldownSeconds: action === 'resend' ? cooldownSeconds(data.cooldownSeconds) : null };
      })(), interrupted]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }
  return { request };
}
