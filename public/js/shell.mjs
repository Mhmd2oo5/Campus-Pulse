// Mobile navigation toggle for the pages Member 2 added (same behavior as the homepage).
const toggle = document.querySelector('#menu-toggle');
const nav = document.querySelector('#site-navigation');
function close() { toggle?.setAttribute('aria-expanded', 'false'); nav?.classList.remove('is-open'); }
toggle?.addEventListener('click', () => {
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  toggle.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('is-open', open);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle?.getAttribute('aria-expanded') === 'true') { close(); toggle.focus(); }
});
nav?.addEventListener('click', event => { if (event.target.closest('a')) close(); });

// Show "Sign out" instead of "Sign in" when the user is logged in.
async function setupAccountLink() {
  const account = document.querySelector('.site-navigation .account');
  if (!account) return;
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (!data?.authenticated) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sign-out';
    btn.textContent = 'Sign out';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Signing out…';
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
      } finally {
        location.replace('login.html');
      }
    });
    account.replaceChildren(btn);
  } catch {
    /* Leave the Sign in link if the check fails. */
  }
}
setupAccountLink();