import { clearLegacyAuth } from './auth-state.mjs';

clearLegacyAuth();

// Hide body until session is verified so unauthenticated content does not flash.
if (document.documentElement) {
  document.documentElement.style.visibility = 'hidden';
}

function revealPage() {
  const notice = document.querySelector('#auth-session-notice');
  if (notice) notice.hidden = true;

  const params = new URLSearchParams(location.search);
  if (params.get('auth') === 'session-required') {
    params.delete('auth');
    const qs = params.toString();
    history.replaceState(null, '', `index.html${qs ? `?${qs}` : ''}${location.hash}`);
  }

  if (document.documentElement) {
    document.documentElement.style.visibility = '';
  }
}

function showAdminButton(anchorEl) {
  if (!anchorEl || document.querySelector('#admin-page-btn')) return;

  const adminBtn = document.createElement('a');
  adminBtn.id = 'admin-page-btn';
  adminBtn.href = 'admin.html';
  adminBtn.textContent = 'Admin';
  adminBtn.className = 'primary-button';

  anchorEl.insertAdjacentElement('afterend', adminBtn);
}

function configureSignOutButton() {
  const accountLink = document.querySelector('#account-link');
  if (!accountLink) return;

  const signOutBtn = document.createElement('button');
  signOutBtn.type = 'button';
  signOutBtn.id = 'account-link';
  signOutBtn.className = 'sign-out';
  signOutBtn.textContent = 'Sign out';

  signOutBtn.addEventListener('click', async () => {
    signOutBtn.disabled = true;
    signOutBtn.textContent = 'Signing out…';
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

  accountLink.replaceWith(signOutBtn);
  return signOutBtn;
}

async function enforceHomeAuth() {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      location.replace('login.html');
      return;
    }

    const data = await res.json();
    if (!data?.authenticated) {
      location.replace('login.html');
      return;
    }

    const signOutBtn = configureSignOutButton();
    if (data.user?.is_admin === true) {
      showAdminButton(signOutBtn);
    }

    revealPage();
  } catch {
    location.replace('login.html');
  }
}

void enforceHomeAuth();