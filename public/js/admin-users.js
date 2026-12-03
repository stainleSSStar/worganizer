import { api, initPage, escapeHtml, toast, ROLE_LABELS } from './common.js';
import { confirmDialog } from './dialogs.js';

const user = await initPage({ adminOnly: true });

if (user) {
  const tbody = document.getElementById('users-tbody');
  const dialog = document.getElementById('user-dialog');
  const addBtn = document.getElementById('add-user-btn');
  let users = [];

  async function load() {
    ({ users } = await api('/api/users'));
    render();
  }

  function render() {
    if (!users.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty">Brak użytkowników</td></tr>';
      return;
    }
    tbody.innerHTML = users.map((u) => {
      const isSelf = u.id === user.id;
      return `
        <tr>
          <td><strong>${escapeHtml(u.name)}</strong>${isSelf ? ' <span class="muted">(Ty)</span>' : ''}</td>
          <td>${escapeHtml(u.login)}</td>
          <td><span class="badge badge-${u.role}">${ROLE_LABELS[u.role] ?? u.role}</span></td>
          <td class="table-actions">
            <button type="button" class="btn btn-sm" data-action="edit" data-id="${u.id}">Edytuj</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${u.id}"
                    ${isSelf ? 'disabled title="Nie możesz usunąć własnego konta"' : ''}>Usuń</button>
          </td>
        </tr>`;
    }).join('');
  }

  function openUserForm(existing = null) {
    const isEdit = Boolean(existing);
    const isSelf = isEdit && existing.id === user.id;
    const roleOptions = Object.entries(ROLE_LABELS).map(([value, label]) => `
      <option value="${value}" ${existing?.role === value ? 'selected' : ''}>${label}</option>
    `).join('');

    dialog.innerHTML = `
      <form id="user-form" novalidate>
        <div class="modal-head">${isEdit ? 'Edycja użytkownika' : 'Nowy użytkownik'}</div>
        <div class="modal-body">
          <label>Login *
            <input name="login" maxlength="32" required value="${escapeHtml(existing?.login || '')}"
                   ${isEdit ? 'readonly' : ''} autocomplete="off">
          </label>
          <label>Nazwa (imię i nazwisko) *
            <input name="name" maxlength="80" required value="${escapeHtml(existing?.name || '')}" autocomplete="off">
          </label>
          <label>Rola *
            <select name="role" ${isSelf ? 'disabled' : ''}>${roleOptions}</select>
          </label>
          ${isSelf ? '<p class="field-hint">Własnej roli administratora nie możesz zmienić.</p>' : ''}
          <label>${isEdit ? 'Nowe hasło (zostaw puste, aby nie zmieniać)' : 'Hasło *'}
            <input type="password" name="password" minlength="8" ${isEdit ? '' : 'required'} autocomplete="new-password">
          </label>
          <p class="field-hint">Hasło: minimum 8 znaków.${isEdit ? ' Zmiana hasła wyloguje użytkownika ze wszystkich sesji.' : ''}</p>
          <p class="form-error" id="user-form-error" hidden></p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-action="cancel">Anuluj</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Zapisz zmiany' : 'Utwórz konto'}</button>
        </div>
      </form>`;

    const form = dialog.querySelector('#user-form');
    const errorEl = dialog.querySelector('#user-form-error');
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.hidden = false;
    };

    dialog.querySelector('[data-action="cancel"]').addEventListener('click', () => dialog.close());

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.hidden = true;

      const fd = new FormData(form);
      const payload = { name: String(fd.get('name') || '').trim() };
      const role = fd.get('role');
      const password = String(fd.get('password') || '');

      if (!payload.name) return showError('Podaj nazwę użytkownika.');
      if (!isEdit) {
        payload.login = String(fd.get('login') || '').trim();
        payload.role = role;
        payload.password = password;
        if (!payload.login) return showError('Podaj login.');
        if (password.length < 8) return showError('Hasło musi mieć co najmniej 8 znaków.');
      } else {
        if (role) payload.role = role;
        if (password) payload.password = password;
      }

      try {
        if (isEdit) {
          await api(`/api/users/${existing.id}`, { method: 'PATCH', body: payload });
          toast('Zapisano zmiany użytkownika.', 'success');
        } else {
          await api('/api/users', { method: 'POST', body: payload });
          toast('Utworzono konto użytkownika.', 'success');
        }
        dialog.close();
        await load();
      } catch (err) {
        showError(err.message);
      }
    });

    dialog.showModal();
    dialog.querySelector(isEdit ? 'input[name="name"]' : 'input[name="login"]').focus();
  }

  addBtn.addEventListener('click', () => openUserForm());

  tbody.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;

    const id = Number(button.dataset.id);
    const target = users.find((u) => u.id === id);
    if (!target) return;

    if (button.dataset.action === 'edit') {
      openUserForm(target);
      return;
    }

    const ok = await confirmDialog({
      title: 'Usunąć użytkownika?',
      message: `Konto „${target.name}” (${target.login}) zostanie usunięte. Wydarzenia utworzone przez tę osobę zostaną w kalendarzu, ale bez właściciela.`,
      confirmLabel: 'Usuń konto',
    });
    if (!ok) return;

    try {
      await api(`/api/users/${id}`, { method: 'DELETE' });
      toast('Usunięto użytkownika.', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  try {
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}
