import { clearLegacyAuth } from './auth-state.mjs';
clearLegacyAuth();

// This URL flag shows a static limitation notice, never a signed-in identity.
// A user object or role in browser storage cannot establish authentication.
if (new URLSearchParams(location.search).get('auth') === 'session-required') {
  document.querySelector('#auth-session-notice').hidden = false;
}
