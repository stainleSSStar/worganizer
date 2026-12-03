import {
  api,
  initPage,
  toast,
  plural,
  escapeHtml,
  formatDateLong,
  addDays,
  toISODate,
  parseISODate,
  isValidISODate,
} from './common.js';
import { confirmDialog } from './dialogs.js';

const user = await initPage({ adminOnly: true });

if (user) {
  const today = toISODate(new Date());

  // poprzedni miesiąc kalendarzowy jako domyślny zakres
  function previousMonth(iso) {
    const now = parseISODate(iso);
    const lastOfPrevious = addDays(toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), -1);
    return [`${lastOfPrevious.slice(0, 8)}01`, lastOfPrevious];
  }

  // Jeden panel kasowania: formularz z datami, podgląd i przycisk usunięcia.
  // Podgląd jest przypisany do konkretnych dat — po ich zmianie usuwanie jest
  // zablokowane do czasu ponownego sprawdzenia zakresu.
  function createPanel({
    form,
    inputs,
    previewBox,
    deleteBtn,
    errorEl,
    previewUrl,
    purgeUrl,
    purgeBody,
    validate,
    describeRange,
    confirmMessage,
  }) {
    let previewCount = 0;
    let previewedKey = null;

    const keyOf = (values) => values.join('|');

    function showError(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }

    function clearError() {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    function invalidatePreview() {
      previewCount = 0;
      previewedKey = null;
      deleteBtn.disabled = true;
      previewBox.hidden = true;
      previewBox.innerHTML = '';
      previewBox.classList.remove('danger');
    }

    function renderPreview(data) {
      const count = Number(data.count) || 0;
      const remaining = Number(data.remaining) || 0;
      const wipesAll = count > 0 && remaining === 0;

      previewBox.innerHTML = `
        <p><strong>${count}</strong> ${plural(count, 'wydarzenie zostanie usunięte', 'wydarzenia zostaną usunięte', 'wydarzeń zostanie usuniętych')}</p>
        ${describeRange(data)}
        <p class="muted">W bazie zostanie ${remaining} ${plural(remaining, 'wydarzenie', 'wydarzenia', 'wydarzeń')}.</p>
        ${wipesAll ? '<p class="conflict-note">Uwaga: zostaną usunięte wszystkie wydarzenia w bazie.</p>' : ''}`;
      previewBox.classList.toggle('danger', wipesAll);
      previewBox.hidden = false;
    }

    async function runPreview() {
      clearError();
      const requested = inputs.map((input) => input.value);
      const problem = validate(requested);
      if (problem) {
        invalidatePreview();
        showError(problem);
        return;
      }

      try {
        const data = await api(previewUrl(requested));
        // daty mogły się zmienić w trakcie zapytania — taki podgląd jest już nieaktualny
        if (keyOf(inputs.map((input) => input.value)) !== keyOf(requested)) return;
        renderPreview(data);
        previewCount = Number(data.count) || 0;
        previewedKey = keyOf(requested);
        deleteBtn.disabled = previewCount === 0;
      } catch (err) {
        invalidatePreview();
        showError(err.message);
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      runPreview();
    });

    for (const input of inputs) {
      input.addEventListener('change', () => {
        if (keyOf(inputs.map((el) => el.value)) !== previewedKey) invalidatePreview();
      });
    }

    deleteBtn.addEventListener('click', async () => {
      const current = inputs.map((input) => input.value);
      if (!previewCount || keyOf(current) !== previewedKey) return;

      const ok = await confirmDialog({
        title: 'Usunąć wydarzenia?',
        message: confirmMessage(previewCount, current),
        confirmLabel: 'Usuń bezpowrotnie',
      });
      if (!ok) return;

      deleteBtn.disabled = true;
      try {
        const result = await api(purgeUrl, { method: 'POST', body: purgeBody(current) });
        const deleted = Number(result.deletedEvents) || 0;
        toast(`Usunięto ${deleted} ${plural(deleted, 'wydarzenie', 'wydarzenia', 'wydarzeń')}.`, 'success');
        await runPreview();
      } catch (err) {
        toast(err.message, 'error');
        deleteBtn.disabled = false;
      }
    });

    return { runPreview };
  }

  const beforePanel = createPanel({
    form: document.getElementById('purge-form'),
    inputs: [document.getElementById('purge-date')],
    previewBox: document.getElementById('purge-preview'),
    deleteBtn: document.getElementById('purge-delete-btn'),
    errorEl: document.getElementById('purge-error'),
    previewUrl: ([before]) => `/api/events/purge-preview?before=${encodeURIComponent(before)}`,
    purgeUrl: '/api/events/purge',
    purgeBody: ([before]) => ({ before }),
    validate: ([before]) => (isValidISODate(before) ? null : 'Podaj prawidłową datę.'),
    describeRange: (data) => (Number(data.count) > 0
      ? `<p class="muted">Zakończone między ${escapeHtml(formatDateLong(data.oldestEnd.slice(0, 10)))} a ${escapeHtml(formatDateLong(data.newestEnd.slice(0, 10)))}.</p>`
      : ''),
    confirmMessage: (count, [before]) => `Z bazy zniknie ${count} ${plural(count, 'wydarzenie', 'wydarzenia', 'wydarzeń')} zakończonych przed ${formatDateLong(before)}. Tej operacji nie da się cofnąć.`,
  });

  const rangePanel = createPanel({
    form: document.getElementById('range-form'),
    inputs: [document.getElementById('range-from'), document.getElementById('range-to')],
    previewBox: document.getElementById('range-preview'),
    deleteBtn: document.getElementById('range-delete-btn'),
    errorEl: document.getElementById('range-error'),
    previewUrl: ([from, to]) => `/api/events/purge-range-preview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    purgeUrl: '/api/events/purge-range',
    purgeBody: ([from, to]) => ({ from, to }),
    validate: ([from, to]) => {
      if (!isValidISODate(from) || !isValidISODate(to)) return 'Podaj prawidłowe daty początku i końca zakresu.';
      if (to < from) return 'Koniec zakresu nie może być wcześniejszy niż początek.';
      return null;
    },
    describeRange: (data) => (Number(data.count) > 0
      ? `<p class="muted">Najwcześniejszy początek: ${escapeHtml(formatDateLong(data.oldestStart.slice(0, 10)))}, najpóźniejszy koniec: ${escapeHtml(formatDateLong(data.newestEnd.slice(0, 10)))}.</p>`
      : ''),
    confirmMessage: (count, [from, to]) => `Z bazy zniknie ${count} ${plural(count, 'wydarzenie', 'wydarzenia', 'wydarzeń')} nachodzących na okres od ${formatDateLong(from)} do ${formatDateLong(to)}. Tej operacji nie da się cofnąć.`,
  });

  const purgeDate = document.getElementById('purge-date');
  document.getElementById('purge-presets').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-days]');
    if (!button) return;
    purgeDate.value = addDays(today, -Number(button.dataset.days));
    beforePanel.runPreview();
  });

  // wartości domyślne: 90 dni wstecz oraz poprzedni miesiąc
  purgeDate.value = addDays(today, -90);
  const [monthStart, monthEnd] = previousMonth(today);
  document.getElementById('range-from').value = monthStart;
  document.getElementById('range-to').value = monthEnd;

  await beforePanel.runPreview();
  await rangePanel.runPreview();
}
