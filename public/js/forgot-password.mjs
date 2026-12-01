import { universityEmail, validEmail } from './auth-model.mjs';

const email = document.querySelector('#reset-email');
const error = document.querySelector('#reset-email-error');
let touched = false;

function validateEmail() {
  touched = true;
  const valid = validEmail(universityEmail(email.value));
  if (valid) email.removeAttribute('aria-invalid');
  else email.setAttribute('aria-invalid', 'true');
  error.textContent = valid ? '' : 'Enter your university email ending in @mail.aub.edu.';
}

email.addEventListener('blur', validateEmail);
email.addEventListener('input', () => { if (touched) validateEmail(); });
email.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); validateEmail(); }
});
// Validation never enables submission. There are no API or storage operations.
