// Match backend/routes/auth.cjs; these checks never establish authentication.
export const RESEND_COOLDOWN_SECONDS = 120;
export const universityEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
export const validEmail = value => typeof value === 'string' && value.length <= 255 && /^[a-z0-9._%+-]+@mail\.aub\.edu$/i.test(value);
export const verifiedFlag = value => [true, 1, '1'].includes(value);

export function validateAuth(action, input = {}) {
  const fields = { email: universityEmail(input.email) }, errors = {};
  if (!validEmail(fields.email)) errors.email = 'Enter your university email ending in @mail.aub.edu.';
  if (action === 'register') {
    for (const [key, label] of [['firstName', 'First name'], ['lastName', 'Last name']]) {
      fields[key] = typeof input[key] === 'string' ? input[key].trim() : '';
      if (!fields[key]) errors[key] = `${label} is required.`;
      else if (fields[key].length > 100) errors[key] = `${label} must be 100 characters or fewer.`;
    }
  }
  if (action === 'register' || action === 'login') {
    fields.password = typeof input.password === 'string' ? input.password : '';
    if (!fields.password) errors.password = 'Enter your password.';
    else if (action === 'register' && fields.password.length < 6) errors.password = 'Use at least 6 characters for your password.';
  }
  if (action === 'verify') {
    fields.code = typeof input.code === 'string' ? input.code.trim() : '';
    if (!/^\d{6}$/.test(fields.code)) errors.code = 'Enter the 6-digit code from your email.';
  }
  return { fields, errors, valid: Object.keys(errors).length === 0 };
}

export function cooldownSeconds(value, fallback = RESEND_COOLDOWN_SECONDS) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.ceil(value) : fallback;
}
export function remainingCooldown(deadline, now = Date.now()) {
  return Number.isFinite(deadline) ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}
