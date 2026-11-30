import { universityEmail, validEmail } from './auth-model.mjs';

export const PENDING_KEY = 'cp_auth_pending';
function browserStorage(name) {
  try { return globalThis[name]; } catch { return null; }
}
export function clearLegacyAuth(local = browserStorage('localStorage'), session = browserStorage('sessionStorage')) {
  // Remove only obsolete auth keys, including old plaintext demo credentials.
  // Saved campus places and unrelated browser data are preserved.
  for (const storage of [local, session]) {
    for (const key of ['cp_users', 'cp_current_user', 'cp_pending_email']) {
      try { storage?.removeItem(key); } catch { /* Browsing works without storage. */ }
    }
  }
}
export function readPending(storage = browserStorage('sessionStorage')) {
  try {
    const data = JSON.parse(storage?.getItem(PENDING_KEY) || 'null');
    const email = universityEmail(data?.email);
    if (!validEmail(email)) return null;
    return { email, resendAt: typeof data.resendAt === 'number' && Number.isFinite(data.resendAt) && data.resendAt >= 0 ? data.resendAt : 0 };
  } catch { return null; }
}
export function savePending(data, storage = browserStorage('sessionStorage')) {
  const email = universityEmail(data?.email);
  if (!validEmail(email)) return false;
  const resendAt = typeof data.resendAt === 'number' && Number.isFinite(data.resendAt) && data.resendAt >= 0 ? data.resendAt : 0;
  try {
    // Whitelist only routing/cooldown metadata. Never persist a user, role,
    // password, verification code, token, or a claim that someone is signed in.
    storage?.setItem(PENDING_KEY, JSON.stringify({ email, resendAt }));
    return !!storage;
  } catch { return false; }
}
export function clearPending(storage = browserStorage('sessionStorage')) {
  try { storage?.removeItem(PENDING_KEY); } catch { /* Optional convenience only. */ }
}
