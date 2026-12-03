import { api, escapeHtml, toast, pad2, plural, formatRange, NEUTRAL_COLOR } from './common.js';
import { confirmDialog, choiceDialog } from './dialogs.js';

const CLOCK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

let dictionaries = null;

async function loadDictionaries() {
  if (!dictionaries) {
    const [categoriesRes, usersRes] = await Promise.all([api('/api/categories'), api('/api/users')]);
    dictionaries = { categories: categoriesRes.categories, users: usersRes.users };
  }
  return dictionaries;
}

export function invalidateDictionaries() {
  dictionaries = null;
}

function getDialog(id) {
  let dlg = document.getElementById(id);
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = id;
    document.body.appendChild(dlg);
  }
  return dlg;
}

function defaultStart() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 0, 0);
  return `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}T${pad2(start.getHours())}:00`;
}

export function plusHour(isoDateTime) {
  const [datePart, timePart] = isoDateTime.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh + 1, mm);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

// ---------- data i godzina ----------

// '9:30', '09:30' albo '0930' → { hour, minute }; w innym wypadku null
function parseTime(value) {
  const raw = String(value ?? '').trim();
  const withColon = /^(\d{1,2}):(\d{1,2})$/.exec(raw);
  const compact = withColon ? null : /^(\d{1,2})(\d{2})$/.exec(raw);
  const match = withColon || compact;
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}

function normalizeTime(value) {
  const parsed = parseTime(value);
  return parsed ? `${pad2(parsed.hour)}:${pad2(parsed.minute)}` : null;
}

function composeDateTime(date, time) {
  const normalized = normalizeTime(time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date ?? '')) || !normalized) return null;
  return `${date}T${normalized}`;
}

function splitDateTime(isoDateTime) {
  const [date = '', time = ''] = String(isoDateTime ?? '').split('T');
  return { date, time };
}

// ---------- zegar ----------

function createClock(dlg) {
  let pop = dlg.querySelector('.clock-pop');
  if (!pop) {
    pop = document.createElement('div');
    pop.className = 'clock-pop';
    pop.hidden = true;
    pop.innerHTML = `
      <div class="clock-head">
        <span class="clock-preview">--:--</span>
        <div class="clock-period" role="group" aria-label="Pora dnia">
          <button type="button" data-period="am">0–11</button>
          <button type="button" data-period="pm">12–23</button>
        </div>
        <button type="button" class="clock-close" aria-label="Zamknij zegar">×</button>
      </div>
      <div class="clock-face" data-mode="hours"></div>
      <div class="clock-foot">
        <button type="button" class="btn btn-sm btn-ghost" data-clock-mode="hours">Godziny</button>
        <button type="button" class="btn btn-sm btn-ghost" data-clock-mode="minutes">Minuty</button>
      </div>`;
    dlg.appendChild(pop);
  }

  const face = pop.querySelector('.clock-face');
  const preview = pop.querySelector('.clock-preview');

  let target = null;
  let hour = 9;
  let minute = 0;
  let mode = 'hours';

  const isOpen = () => !pop.hidden;

  function render() {
    preview.textContent = `${pad2(hour)}:${pad2(minute)}`;

    const period = hour >= 12 ? 'pm' : 'am';
    pop.querySelectorAll('[data-period]').forEach((button) => {
      button.classList.toggle('active', button.dataset.period === period);
    });
    pop.querySelectorAll('[data-clock-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.clockMode === mode);
    });

    const values = mode === 'hours'
      ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
      : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
    const selected = mode === 'hours' ? (hour % 12 === 0 ? 12 : hour % 12) : minute;

    face.dataset.mode = mode;
    face.innerHTML = values.map((value, index) => `
      <button type="button" class="clock-num${value === selected ? ' selected' : ''}"
              data-value="${value}" style="--angle:${(index / 12) * 360}deg"
              aria-label="${mode === 'hours' ? 'Godzina' : 'Minuta'} ${value}">${mode === 'hours' ? value : pad2(value)}</button>
    `).join('');
  }

  function position() {
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function open(input) {
    target = input;
    const parsed = parseTime(input.value) || { hour: 9, minute: 0 };
    hour = parsed.hour;
    minute = parsed.minute;
    mode = 'hours';
    render();
    pop.hidden = false;
    position();
  }

  function close() {
    pop.hidden = true;
    target = null;
  }

  function apply() {
    if (!target) return;
    target.value = `${pad2(hour)}:${pad2(minute)}`;
    target.dispatchEvent(new Event('change', { bubbles: true }));
    close();
  }

  pop.addEventListener('click', (event) => {
    if (event.target.closest('.clock-close')) {
      close();
      return;
    }

    const periodButton = event.target.closest('[data-period]');
    if (periodButton) {
      const base = hour % 12;
      hour = periodButton.dataset.period === 'pm' ? base + 12 : base;
      render();
      return;
    }

    const modeButton = event.target.closest('[data-clock-mode]');
    if (modeButton) {
      mode = modeButton.dataset.clockMode;
      render();
      return;
    }

    const numButton = event.target.closest('.clock-num');
    if (!numButton) return;
    const value = Number(numButton.dataset.value);
    if (mode === 'hours') {
      hour = (value % 12) + (hour >= 12 ? 12 : 0);
      mode = 'minutes';
      render();
    } else {
      minute = value;
      apply();
    }
  });

  document.addEventListener('pointerdown', (event) => {
    if (!isOpen()) return;
    if (pop.contains(event.target) || event.target.closest('.clock-btn')) return;
    close();
  });

  return { open, close, isOpen };
}

function getClock(dlg) {
  if (!dlg.clock) dlg.clock = createClock(dlg);
  return dlg.clock;
}

// ---------- formularz tworzenia / edycji ----------

export async function openEventForm({ event = null, defaults = {}, onSaved } = {}) {
  const { categories, users } = await loadDictionaries();
  const dlg = getDialog('event-form-dialog');
  const isEdit = Boolean(event);

  const startValue = event?.startAt || defaults.startAt || defaultStart();
  const endValue = event?.endAt || defaults.endAt || plusHour(startValue);
  const start = splitDateTime(startValue);
  const end = splitDateTime(endValue);
  const selected = new Set(event ? event.participants.map((p) => p.id) : defaults.participantIds || []);

  dlg.innerHTML = `
    <form id="event-form" novalidate>
      <div class="modal-head">${isEdit ? 'Edycja wydarzenia' : 'Nowe wydarzenie'}</div>
      <div class="modal-body">
        ${categories.length
          ? ''
          : '<p class="notice">Brak kategorii. Administrator musi najpierw dodać je w zakładce „Słowniki”.</p>'}
        <label>Nazwa wydarzenia *
          <input name="title" maxlength="200" required value="${escapeHtml(event?.title || '')}">
        </label>
        <label>Kategoria *
          <select name="categoryId" required>
            <option value="">— wybierz kategorię —</option>
            ${categories.map((c) => `
              <option value="${c.id}" ${event?.category?.id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>
            `).join('')}
          </select>
        </label>
        <div class="form-row">
          <div class="field-group">
            <span class="field-label">Początek *</span>
            <div class="datetime-inputs">
              <input type="date" name="startDate" required value="${escapeHtml(start.date)}" aria-label="Data rozpoczęcia">
              <div class="time-field">
                <input type="text" name="startTime" required value="${escapeHtml(start.time)}" inputmode="numeric"
                       maxlength="5" placeholder="GG:MM" aria-label="Godzina rozpoczęcia">
                <button type="button" class="btn btn-icon clock-btn" data-clock-for="startTime"
                        aria-label="Wybierz godzinę rozpoczęcia z zegara">${CLOCK_ICON}</button>
              </div>
            </div>
          </div>
          <div class="field-group">
            <span class="field-label">Koniec *</span>
            <div class="datetime-inputs">
              <input type="date" name="endDate" required value="${escapeHtml(end.date)}" aria-label="Data zakończenia">
              <div class="time-field">
                <input type="text" name="endTime" required value="${escapeHtml(end.time)}" inputmode="numeric"
                       maxlength="5" placeholder="GG:MM" aria-label="Godzina zakończenia">
                <button type="button" class="btn btn-icon clock-btn" data-clock-for="endTime"
                        aria-label="Wybierz godzinę zakończenia z zegara">${CLOCK_ICON}</button>
              </div>
            </div>
          </div>
        </div>
        <p class="field-hint">Datę wybierasz z kalendarza, a godzinę wpisujesz (GG:MM) albo ustawiasz zegarem.</p>
        <label>Opis (opcjonalnie)
          <textarea name="description" rows="3" maxlength="4000">${escapeHtml(event?.description || '')}</textarea>
        </label>
        <fieldset class="participants">
          <legend>Uczestnicy (opcjonalnie)</legend>
          <div class="participant-list" id="participant-list">
            ${users.map((u) => `
              <label class="check">
                <input type="checkbox" name="participantIds" value="${u.id}" ${selected.has(u.id) ? 'checked' : ''}>
                <span>${escapeHtml(u.name)} <small>(${escapeHtml(u.login)})</small></span>
              </label>
            `).join('')}
          </div>
          <p class="conflict-note" id="conflict-note" hidden></p>
        </fieldset>
        <p class="form-error" id="event-form-error" hidden></p>
      </div>
      <div class="modal-foot">
        ${isEdit ? '<button type="button" class="btn btn-danger" id="event-delete">Usuń</button><span class="spacer"></span>' : ''}
        <button type="button" class="btn btn-ghost" id="event-cancel">Anuluj</button>
        <button type="submit" class="btn btn-primary" ${categories.length ? '' : 'disabled'}>
          ${isEdit ? 'Zapisz zmiany' : 'Utwórz wydarzenie'}
        </button>
      </div>
    </form>`;

  const clock = getClock(dlg);
  const form = dlg.querySelector('#event-form');
  const field = (name) => form.elements.namedItem(name);
  const errorEl = dlg.querySelector('#event-form-error');
  const noteEl = dlg.querySelector('#conflict-note');
  const participantList = dlg.querySelector('#participant-list');

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
    errorEl.scrollIntoView({ block: 'nearest' });
  };

  const close = () => {
    clock.close();
    dlg.close();
  };

  if (!dlg.dataset.bound) {
    dlg.dataset.bound = '1';
    dlg.addEventListener('cancel', (cancelEvent) => {
      if (clock.isOpen()) {
        cancelEvent.preventDefault();
        clock.close();
      }
    });
  }

  dlg.querySelector('#event-cancel').addEventListener('click', close);
  dlg.querySelector('.modal-body').addEventListener('scroll', () => clock.close());

  // ---------- godzina: wpisywanie i zegar ----------

  for (const name of ['startTime', 'endTime']) {
    const input = field(name);
    input.addEventListener('blur', () => {
      const normalized = normalizeTime(input.value);
      if (normalized && normalized !== input.value) {
        input.value = normalized;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  dlg.querySelectorAll('.clock-btn').forEach((button) => {
    button.addEventListener('click', () => clock.open(field(button.dataset.clockFor)));
  });

  // ---------- kolizje terminów uczestników ----------

  let conflicts = {};

  const currentRange = () => {
    const startAt = composeDateTime(field('startDate').value, field('startTime').value);
    const endAt = composeDateTime(field('endDate').value, field('endTime').value);
    if (!startAt || !endAt || endAt <= startAt) return null;
    return { startAt, endAt };
  };

  const selectedIds = () => [...participantList.querySelectorAll('input[name="participantIds"]:checked')]
    .map((input) => Number(input.value));

  const describeConflicts = (list) => {
    const first = list[0];
    const rest = list.length - 1;
    const more = rest > 0 ? ` i ${rest} ${plural(rest, 'inne', 'inne', 'innych')}` : '';
    return `„${first.title}” (${formatRange(first.startAt, first.endAt)})${more}`;
  };

  function renderConflictNote() {
    const lines = [];
    for (const id of selectedIds()) {
      const list = conflicts[id];
      if (!list || !list.length) continue;
      const person = users.find((u) => u.id === id);
      lines.push(`${person.name} — ${describeConflicts(list)}`);
    }
    noteEl.hidden = lines.length === 0;
    noteEl.textContent = lines.length ? `⚠ Kolizja terminów: ${lines.join('; ')}.` : '';
  }

  async function refreshConflicts() {
    const range = currentRange();
    if (!range) {
      conflicts = {};
      renderConflictNote();
      return;
    }
    const params = new URLSearchParams({ startAt: range.startAt, endAt: range.endAt });
    if (isEdit) params.set('excludeId', String(event.id));
    try {
      ({ conflicts } = await api(`/api/events/conflicts?${params.toString()}`));
    } catch {
      conflicts = {};
    }
    renderConflictNote();
  }

  participantList.addEventListener('change', async (changeEvent) => {
    const checkbox = changeEvent.target.closest('input[name="participantIds"]');
    if (!checkbox) return;

    if (checkbox.checked) {
      await refreshConflicts();
      const list = conflicts[Number(checkbox.value)];
      if (list && list.length) {
        const person = users.find((u) => u.id === Number(checkbox.value));
        const decision = await choiceDialog({
          variant: 'danger',
          title: 'Kolizja terminów',
          message: `${person.name} ma już w tym czasie inne wydarzenie: ${describeConflicts(list)}. Czy na pewno chcesz przypisać tę osobę do tego wydarzenia?`,
          choices: [
            { id: 'no', label: 'Nie', className: 'btn-primary' },
            { id: 'yes', label: 'Tak, przypisz', className: 'btn-danger' },
          ],
        });
        if (decision !== 'yes') checkbox.checked = false;
      }
    }
    renderConflictNote();
  });

  for (const name of ['startDate', 'startTime', 'endDate', 'endTime']) {
    field(name).addEventListener('change', () => {
      refreshConflicts();
    });
  }

  // ---------- zapis ----------

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    errorEl.hidden = true;

    const fd = new FormData(form);
    const payload = {
      title: String(fd.get('title') || '').trim(),
      categoryId: Number(fd.get('categoryId')),
      startAt: composeDateTime(fd.get('startDate'), fd.get('startTime')),
      endAt: composeDateTime(fd.get('endDate'), fd.get('endTime')),
      description: String(fd.get('description') || '').trim(),
      participantIds: fd.getAll('participantIds').map(Number),
    };

    if (!payload.title) return showError('Podaj nazwę wydarzenia.');
    if (!payload.categoryId) return showError('Wybierz kategorię.');
    if (!payload.startAt) return showError('Podaj poprawną datę i godzinę początku (GG:MM).');
    if (!payload.endAt) return showError('Podaj poprawną datę i godzinę końca (GG:MM).');
    if (payload.endAt <= payload.startAt) return showError('Koniec musi być późniejszy niż początek.');

    try {
      if (isEdit) {
        await api(`/api/events/${event.id}`, { method: 'PATCH', body: payload });
      } else {
        await api('/api/events', { method: 'POST', body: payload });
      }
      close();
      toast(isEdit ? 'Zapisano zmiany wydarzenia.' : 'Utworzono wydarzenie.', 'success');
      if (onSaved) onSaved();
    } catch (err) {
      showError(err.message);
    }
  });

  const deleteBtn = dlg.querySelector('#event-delete');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Usunąć wydarzenie?',
        message: `Wydarzenie „${event.title}” zostanie usunięte razem z listą uczestników.`,
        confirmLabel: 'Usuń',
      });
      if (!ok) return;
      try {
        await api(`/api/events/${event.id}`, { method: 'DELETE' });
        close();
        toast('Usunięto wydarzenie.', 'success');
        if (onSaved) onSaved();
      } catch (err) {
        showError(err.message);
      }
    });
  }

  dlg.showModal();
  dlg.querySelector('input[name="title"]').focus();
  refreshConflicts();
}

// ---------- podgląd wszystkich danych wydarzenia ----------

export function openEventDetails({ event, onChanged }) {
  const dlg = getDialog('event-details-dialog');
  const color = event.category?.color || NEUTRAL_COLOR;
  const participants = event.participants.length
    ? event.participants.map((p) => escapeHtml(p.name)).join(', ')
    : '—';

  dlg.innerHTML = `
    <div class="modal-head" style="border-top: 5px solid ${color}">${escapeHtml(event.title)}</div>
    <div class="modal-body">
      <dl class="details">
        <dt>Kiedy</dt>
        <dd>${escapeHtml(formatRange(event.startAt, event.endAt))}</dd>
        <dt>Kategoria</dt>
        <dd><span class="swatch" style="--c:${color}"></span>${escapeHtml(event.category?.name || 'bez kategorii')}</dd>
        <dt>Utworzył</dt>
        <dd>${escapeHtml(event.owner?.name || 'usunięty użytkownik')}</dd>
        <dt>Uczestnicy</dt>
        <dd>${participants}</dd>
        <dt>Opis</dt>
        <dd class="pre">${event.description ? escapeHtml(event.description) : '—'}</dd>
      </dl>
    </div>
    <div class="modal-foot">
      ${event.canEdit ? '<button type="button" class="btn btn-danger" id="details-delete">Usuń</button><span class="spacer"></span>' : ''}
      ${event.canEdit ? '<button type="button" class="btn btn-primary" id="details-edit">Edytuj</button>' : ''}
      <button type="button" class="btn btn-ghost" id="details-close">Zamknij</button>
    </div>`;

  dlg.querySelector('#details-close').addEventListener('click', () => dlg.close());

  const editBtn = dlg.querySelector('#details-edit');
  if (editBtn) {
    editBtn.addEventListener('click', () => {
      dlg.close();
      openEventForm({ event, onSaved: onChanged });
    });
  }

  const deleteBtn = dlg.querySelector('#details-delete');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Usunąć wydarzenie?',
        message: `Wydarzenie „${event.title}” zostanie usunięte razem z listą uczestników.`,
        confirmLabel: 'Usuń',
      });
      if (!ok) return;
      try {
        await api(`/api/events/${event.id}`, { method: 'DELETE' });
        dlg.close();
        toast('Usunięto wydarzenie.', 'success');
        if (onChanged) onChanged();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  dlg.showModal();
}
