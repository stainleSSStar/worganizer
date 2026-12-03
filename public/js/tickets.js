import { api, initPage, escapeHtml, toast, TICKET_STATUSES, formatTimestamp, refreshTicketBadge } from './common.js';
import { confirmDialog } from './dialogs.js';

const user = await initPage();

if (user) {
  const isAdmin = user.role === 'admin';
  const tbody = document.getElementById('tickets-tbody');
  const dialog = document.getElementById('ticket-dialog');
  const filters = document.getElementById('ticket-filters');
  const scopeSelect = document.getElementById('scope-select');
  const statusSelect = document.getElementById('status-select');
  const newBtn = document.getElementById('new-ticket-btn');
  const authorHeader = document.getElementById('th-author');
  const columns = isAdmin ? 5 : 4;

  let tickets = [];

  statusSelect.innerHTML = `<option value="">Wszystkie statusy</option>${
    Object.entries(TICKET_STATUSES)
      .map(([value, label]) => `<option value="${value}">${label}</option>`)
      .join('')}`;

  if (isAdmin) {
    filters.hidden = false;
    authorHeader.hidden = false;
  }

  const statusBadge = (status) =>
    `<span class="status status-${escapeHtml(status)}">${escapeHtml(TICKET_STATUSES[status] ?? status)}</span>`;

  const statusOptions = (selected) => Object.entries(TICKET_STATUSES)
    .map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`)
    .join('');

  function render() {
    if (!tickets.length) {
      tbody.innerHTML = `<tr><td colspan="${columns}" class="empty">Brak zgłoszeń.</td></tr>`;
      return;
    }

    tbody.innerHTML = tickets.map((ticket) => `
      <tr>
        <td>
          <strong>${escapeHtml(ticket.title)}</strong>
          <div class="ticket-preview">${escapeHtml(ticket.description)}</div>
        </td>
        ${isAdmin ? `<td class="nowrap">${escapeHtml(ticket.author.name)}<div class="muted">${escapeHtml(ticket.author.login)}</div></td>` : ''}
        <td>${statusBadge(ticket.status)}</td>
        <td class="nowrap">${escapeHtml(formatTimestamp(ticket.createdAt))}</td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm" data-action="details" data-id="${ticket.id}">Szczegóły</button>
          ${ticket.canWithdraw ? `<button type="button" class="btn btn-sm" data-action="withdraw" data-id="${ticket.id}">Wycofaj</button>` : ''}
          ${ticket.canEdit ? `<button type="button" class="btn btn-sm" data-action="edit" data-id="${ticket.id}">Edytuj</button>` : ''}
          ${ticket.canEdit ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${ticket.id}">Usuń</button>` : ''}
        </td>
      </tr>`).join('');
  }

  async function load() {
    const params = new URLSearchParams();
    if (isAdmin && scopeSelect.value === 'mine') params.set('mine', '1');
    if (statusSelect.value) params.set('status', statusSelect.value);
    const query = params.toString();
    ({ tickets } = await api(`/api/tickets${query ? `?${query}` : ''}`));
    render();
    // licznik przy „Zgłoszeniach” w nawigacji ma pokazywać aktualną liczbę spraw do obsłużenia
    if (isAdmin) refreshTicketBadge();
  }

  async function refresh() {
    try {
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ---------- formularz: nowe zgłoszenie / edycja przez administratora ----------

  function openTicketForm(existing = null) {
    const isEdit = Boolean(existing);

    dialog.innerHTML = `
      <form id="ticket-form" novalidate>
        <div class="modal-head">${isEdit ? 'Edycja zgłoszenia' : 'Nowe zgłoszenie'}</div>
        <div class="modal-body">
          <label>Tytuł *
            <input name="title" maxlength="200" required value="${escapeHtml(existing?.title || '')}">
          </label>
          <label>Opis *
            <textarea name="description" rows="5" maxlength="4000" required>${escapeHtml(existing?.description || '')}</textarea>
          </label>
          ${isEdit ? `
            <label>Status *
              <select name="status">${statusOptions(existing.status)}</select>
            </label>
            <label>Notatka administratora (opcjonalnie)
              <textarea name="adminNote" rows="3" maxlength="4000">${escapeHtml(existing.adminNote || '')}</textarea>
            </label>
          ` : ''}
          <p class="form-error" id="ticket-form-error" hidden></p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-action="cancel">Anuluj</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Zapisz zmiany' : 'Wyślij zgłoszenie'}</button>
        </div>
      </form>`;

    const form = dialog.querySelector('#ticket-form');
    const errorEl = dialog.querySelector('#ticket-form-error');
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.hidden = false;
    };

    dialog.querySelector('[data-action="cancel"]').addEventListener('click', () => dialog.close());

    form.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      errorEl.hidden = true;

      const fd = new FormData(form);
      const payload = {
        title: String(fd.get('title') || '').trim(),
        description: String(fd.get('description') || '').trim(),
      };
      if (isEdit) {
        payload.status = String(fd.get('status') || '');
        payload.adminNote = String(fd.get('adminNote') || '').trim();
      }

      if (!payload.title) return showError('Podaj tytuł zgłoszenia.');
      if (!payload.description) return showError('Opisz, o co chodzi.');

      try {
        if (isEdit) {
          await api(`/api/tickets/${existing.id}`, { method: 'PATCH', body: payload });
          toast('Zapisano zmiany zgłoszenia.', 'success');
        } else {
          await api('/api/tickets', { method: 'POST', body: payload });
          toast('Wysłano zgłoszenie do administratora.', 'success');
        }
        dialog.close();
        await refresh();
      } catch (err) {
        showError(err.message);
      }
    });

    dialog.showModal();
    dialog.querySelector('input[name="title"]').focus();
  }

  // ---------- szczegóły ----------

  function openDetails(ticket) {
    dialog.innerHTML = `
      <div class="modal-head">${escapeHtml(ticket.title)}</div>
      <div class="modal-body">
        <dl class="details">
          <dt>Status</dt><dd>${statusBadge(ticket.status)}</dd>
          <dt>Zgłaszający</dt><dd>${escapeHtml(ticket.author.name)} (${escapeHtml(ticket.author.login)})</dd>
          <dt>Utworzono</dt><dd>${escapeHtml(formatTimestamp(ticket.createdAt))}</dd>
          <dt>Ostatnia zmiana</dt><dd>${escapeHtml(formatTimestamp(ticket.updatedAt))}</dd>
          <dt>Opis</dt><dd class="pre">${escapeHtml(ticket.description)}</dd>
          <dt>Notatka administratora</dt><dd class="pre">${ticket.adminNote ? escapeHtml(ticket.adminNote) : '—'}</dd>
        </dl>
      </div>
      <div class="modal-foot">
        ${ticket.canWithdraw ? '<button type="button" class="btn" data-action="withdraw">Wycofaj zgłoszenie</button><span class="spacer"></span>' : ''}
        <button type="button" class="btn btn-ghost" data-action="close">Zamknij</button>
      </div>`;

    dialog.querySelector('[data-action="close"]').addEventListener('click', () => dialog.close());
    const withdrawBtn = dialog.querySelector('[data-action="withdraw"]');
    if (withdrawBtn) {
      withdrawBtn.addEventListener('click', () => {
        dialog.close();
        withdraw(ticket);
      });
    }

    dialog.showModal();
  }

  // ---------- akcje ----------

  async function withdraw(ticket) {
    const ok = await confirmDialog({
      title: 'Wycofać zgłoszenie?',
      message: `Zgłoszenie „${ticket.title}” zostanie oznaczone jako wycofane. Administrator nadal je zobaczy.`,
      confirmLabel: 'Wycofaj',
    });
    if (!ok) return;
    try {
      await api(`/api/tickets/${ticket.id}/withdraw`, { method: 'POST', body: {} });
      toast('Wycofano zgłoszenie.', 'success');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function remove(ticket) {
    const ok = await confirmDialog({
      title: 'Usunąć zgłoszenie?',
      message: `Zgłoszenie „${ticket.title}” zostanie trwale usunięte.`,
      confirmLabel: 'Usuń',
    });
    if (!ok) return;
    try {
      await api(`/api/tickets/${ticket.id}`, { method: 'DELETE' });
      toast('Usunięto zgłoszenie.', 'success');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  newBtn.addEventListener('click', () => openTicketForm());

  tbody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;

    const ticket = tickets.find((item) => item.id === Number(button.dataset.id));
    if (!ticket) return;

    switch (button.dataset.action) {
      case 'details':
        openDetails(ticket);
        break;
      case 'withdraw':
        withdraw(ticket);
        break;
      case 'edit':
        openTicketForm(ticket);
        break;
      case 'delete':
        remove(ticket);
        break;
      default:
        break;
    }
  });

  scopeSelect.addEventListener('change', refresh);
  statusSelect.addEventListener('change', refresh);

  await refresh();
}
