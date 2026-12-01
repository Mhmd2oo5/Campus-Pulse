import { clearLegacyAuth } from './auth-state.mjs';

clearLegacyAuth();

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
  const signOutBtn = document.querySelector('#account-link');
  if (!signOutBtn) return null;

  signOutBtn.classList.add('sign-out');
  signOutBtn.classList.remove('sign-in');
  signOutBtn.textContent = 'Sign out';

  if (!signOutBtn.dataset.bound) {
    signOutBtn.dataset.bound = '1';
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
  }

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