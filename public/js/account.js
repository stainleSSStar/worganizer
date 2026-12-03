import { api, initPage, escapeHtml, toast, ROLE_LABELS } from './common.js';

const user = await initPage();

if (user) {
  document.getElementById('acc-login').textContent = user.login;
  document.getElementById('acc-name').textContent = user.name;
  document.getElementById('acc-role').textContent = ROLE_LABELS[user.role] ?? user.role;

  const form = document.getElementById('password-form');
  const errorEl = document.getElementById('password-error');

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const fd = new FormData(form);
    const currentPassword = String(fd.get('currentPassword') || '');
    const newPassword = String(fd.get('newPassword') || '');
    const confirmPassword = String(fd.get('confirmPassword') || '');

    if (newPassword.length < 8) return showError('Nowe hasło musi mieć co najmniej 8 znaków.');
    if (newPassword !== confirmPassword) return showError('Nowe hasła nie są identyczne.');

    try {
      await api('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword } });
      form.reset();
      toast('Hasło zostało zmienione. Pozostałe sesje zostały zamknięte.', 'success');
    } catch (err) {
      showError(err.message);
    }
  });
}
