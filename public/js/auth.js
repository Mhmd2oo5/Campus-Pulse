document.addEventListener('DOMContentLoaded', () => {
  const signupForm = document.getElementById('signup-form');
  const loginForm = document.getElementById('login-form');
  const verifyForm = document.getElementById('verify-form');
  const AUB_EMAIL_REGEX = /^[a-z0-9._%+-]+@mail\.aub\.edu$/i;

  function goToVerification(email) {
    if (email) {
      sessionStorage.setItem('cp_pending_email', email);
      window.location.href = `verify-email.html?email=${encodeURIComponent(email)}`;
      return;
    }
    window.location.href = 'verify-email.html';
  }

  // 1. Handle Signup Submission
  if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const firstName = document.getElementById('signup-first-name').value.trim();
      const lastName = document.getElementById('signup-last-name').value.trim();
      const email = document.getElementById('signup-email').value.trim().toLowerCase();
      const password = document.getElementById('signup-password').value;
      const errorEl = document.getElementById('signup-error');

      errorEl.textContent = '';

      if (!firstName) {
        errorEl.textContent = 'First name is required.';
        return;
      }

      if (!lastName) {
        errorEl.textContent = 'Last name is required.';
        return;
      }

      if (!AUB_EMAIL_REGEX.test(email)) {
        errorEl.textContent = 'Email must be in the @mail.aub.edu format.';
        return;
      }

      if (password.length < 6) {
        errorEl.textContent = 'Password must be at least 6 characters.';
        return;
      }

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firstName, lastName, email, password })
        });

        const data = await res.json();

        if (!res.ok) {
          errorEl.textContent = data.message || 'Sign up failed.';
          return;
        }

        goToVerification(data.email || email);
      } catch (err) {
        console.error('Signup error:', err);
        errorEl.textContent = 'Unable to connect to the server.';
      }
    });
  }

  // 2. Handle Login Submission
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim().toLowerCase();
      const password = document.getElementById('login-password').value;
      const errorEl = document.getElementById('login-error');

      errorEl.textContent = '';

      if (!email || !password) {
        errorEl.textContent = 'Please enter both email and password.';
        return;
      }

      if (!AUB_EMAIL_REGEX.test(email)) {
        errorEl.textContent = 'Email must be in the @mail.aub.edu format.';
        return;
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });

        const data = await res.json();

        if (res.status === 403 && data.requiresVerification) {
          goToVerification(data.email || email);
          return;
        }

        if (!res.ok) {
          errorEl.textContent = data.message || 'Invalid email or password.';
          return;
        }

        sessionStorage.setItem('cp_current_user', JSON.stringify(data.user));
        window.location.href = 'main.html';
      } catch (err) {
        console.error('Login error:', err);
        errorEl.textContent = 'Unable to connect to the server.';
      }
    });
  }

  // 3. Handle Verification & Resend Cooldown
  if (verifyForm) {
    const params = new URLSearchParams(window.location.search);
    const pendingEmail = (params.get('email') || sessionStorage.getItem('cp_pending_email') || '').trim().toLowerCase();
    const targetEmailEl = document.getElementById('verify-target-email');
    const codeInput = document.getElementById('verify-code');
    const statusEl = document.getElementById('verify-status');
    const errorEl = document.getElementById('verify-error');
    const resendBtn = document.getElementById('resend-code-btn');

    if (pendingEmail) {
      sessionStorage.setItem('cp_pending_email', pendingEmail);
      targetEmailEl.textContent = `Code sent to ${pendingEmail}`;
    } else {
      targetEmailEl.textContent = 'Enter the 6-digit code sent to your @mail.aub.edu email.';
    }

    let cooldownTimer = null;
    function startCooldown(seconds) {
      if (!resendBtn) return;
      clearInterval(cooldownTimer);
      let remaining = Math.max(0, Number(seconds) || 0);

      const updateBtn = () => {
        if (remaining > 0) {
          resendBtn.disabled = true;
          resendBtn.textContent = `Resend Code (${remaining}s)`;
        } else {
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend Code';
          clearInterval(cooldownTimer);
        }
      };

      updateBtn();
      cooldownTimer = setInterval(() => {
        remaining -= 1;
        updateBtn();
      }, 1000);
    }

    // Start initial 2-minute cooldown right after registration sends the first code
    startCooldown(120);

    verifyForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.textContent = '';
      statusEl.textContent = '';

      const code = codeInput.value.trim();
      if (!pendingEmail || !AUB_EMAIL_REGEX.test(pendingEmail)) {
        errorEl.textContent = 'Missing @mail.aub.edu email. Please register or log in again.';
        return;
      }

      if (!/^\d{6}$/.test(code)) {
        errorEl.textContent = 'Please enter a valid 6-digit code.';
        return;
      }

      try {
        const res = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: pendingEmail, code })
        });

        const data = await res.json();
        if (!res.ok) {
          errorEl.textContent = data.message || 'Verification failed.';
          return;
        }

        sessionStorage.removeItem('cp_pending_email');
        sessionStorage.setItem('cp_current_user', JSON.stringify(data.user));
        window.location.href = 'main.html';
      } catch (err) {
        console.error('Verify error:', err);
        errorEl.textContent = 'Unable to connect to the server.';
      }
    });

    if (resendBtn) {
      resendBtn.addEventListener('click', async () => {
        errorEl.textContent = '';
        statusEl.textContent = '';

        if (!pendingEmail || !AUB_EMAIL_REGEX.test(pendingEmail)) {
          errorEl.textContent = 'Missing @mail.aub.edu email.';
          return;
        }

        try {
          const res = await fetch('/api/auth/resend-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: pendingEmail })
          });

          const data = await res.json();
          if (res.status === 429 && data.retryAfterSeconds) {
            startCooldown(data.retryAfterSeconds);
            errorEl.textContent = data.message;
            return;
          }

          if (!res.ok) {
            errorEl.textContent = data.message || 'Could not resend code.';
            return;
          }

          statusEl.textContent = data.message || 'New code sent.';
          startCooldown(data.cooldownSeconds || 120);
        } catch (err) {
          console.error('Resend error:', err);
          errorEl.textContent = 'Unable to connect to the server.';
        }
      });
    }
  }
});