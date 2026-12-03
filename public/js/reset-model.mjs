// Validation for the forgot-password flow. Rules match backend/routes/passwordReset.cjs
// (and the 6-character minimum used at signup).
import { universityEmail, validEmail } from './auth-model.mjs';

export const MIN_PASSWORD = 6;
export const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything longer
export const DEFAULT_COOLDOWN_SECONDS = 120;

const bytes = value => new TextEncoder().encode(value).length;

export function validateRequest(input = {}) {
  const fields = { email: universityEmail(input.email) };
  const errors = {};
  if (!validEmail(fields.email)) errors.email = 'Enter your university email ending in @mail.aub.edu.';
  return { fields, errors, valid: Object.keys(errors).length === 0 };
}

export function validateReset(input = {}) {
  const fields = {
    email: universityEmail(input.email),
    code: typeof input.code === 'string' ? input.code.trim() : '',
    newPassword: typeof input.newPassword === 'string' ? input.newPassword : '',
    confirmPassword: typeof input.confirmPassword === 'string' ? input.confirmPassword : '',
  };
  const errors = {};
  if (!validEmail(fields.email)) errors.email = 'Enter your university email ending in @mail.aub.edu.';
  if (!/^\d{6}$/.test(fields.code)) errors.code = 'Enter the 6-digit code from your email.';
  if (!fields.newPassword) errors.newPassword = 'Enter a new password.';
  else if (fields.newPassword.length < MIN_PASSWORD) errors.newPassword = `Use at least ${MIN_PASSWORD} characters for your password.`;
  else if (bytes(fields.newPassword) > MAX_PASSWORD_BYTES) errors.newPassword = `Use at most ${MAX_PASSWORD_BYTES} characters for your password.`;
  if (!errors.newPassword && fields.confirmPassword !== fields.newPassword) errors.confirmPassword = 'The two passwords do not match.';
  else if (!fields.confirmPassword) errors.confirmPassword = 'Type the new password again to confirm it.';
  return { fields, errors, valid: Object.keys(errors).length === 0 };
}

export const digitsOnly = value => String(value ?? '').replace(/\D/g, '').slice(0, 6);
