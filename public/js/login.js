import { api } from './common.js';

const form = document.getElementById('login-form');
const errorEl = document.getElementById('login-error');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.hidden = true;

  const fd = new FormData(form);
  try {
    await api('/api/auth/login', {
      method: 'POST',
      body: { login: String(fd.get('login') || ''), password: String(fd.get('password') || '') },
      redirectOn401: false,
    });
    window.location.replace('/');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  }
});
