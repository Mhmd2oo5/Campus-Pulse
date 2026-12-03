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

// Account area: Sign out and Admin buttons, same behavior as the homepage.
const account = document.querySelector('.site-navigation .account');

async function setupAccount() {
  if (!account) return;
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return;
    const data = await res.json();
    if (!data?.authenticated) return;

    const signOut = document.createElement('button');
    signOut.type = 'button';
    signOut.className = 'sign-out';
    signOut.textContent = 'Sign out';
    signOut.addEventListener('click', async () => {
      signOut.disabled = true;
      signOut.textContent = 'Signing out...';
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

    const items = [signOut];
    if (data.user?.is_admin === true) {
      const admin = document.createElement('a');
      admin.href = 'admin.html';
      admin.className = 'primary-button';
      admin.textContent = 'Admin';
      items.push(admin);
    }
    account.replaceChildren(...items);
  } catch {
    /* Leave the Sign in link if the check fails. */
  } finally {
    account.removeAttribute('data-auth');
  }
}
setupAccount();