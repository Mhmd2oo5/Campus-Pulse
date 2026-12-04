import { clearLegacyAuth } from './auth-state.mjs';

clearLegacyAuth();
document.documentElement.style.visibility = 'hidden';

const isAdminPage = /(?:^|\/)admin\.html$/i.test(location.pathname);

async function checkAuth() {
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

    if (isAdminPage && data.user?.is_admin !== true) {
      location.replace('index.html');
      return;
    }

    document.documentElement.style.visibility = '';
  } catch {
    location.replace('login.html');
  }
}

void checkAuth();