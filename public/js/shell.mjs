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
