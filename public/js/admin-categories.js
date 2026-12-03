import { api, initPage, escapeHtml, toast, plural } from './common.js';
import { confirmDialog, choiceDialog } from './dialogs.js';
import { invalidateDictionaries } from './event-modal.js';

const PRESET_COLORS = [
  '#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444',
  '#ec4899', '#8b5cf6', '#14b8a6', '#64748b',
];

const user = await initPage({ adminOnly: true });

if (user) {
  const tbody = document.getElementById('categories-tbody');
  const form = document.getElementById('category-form');
  const colorInput = form.querySelector('input[name="color"]');
  const picker = document.getElementById('swatch-picker');
  const errorEl = document.getElementById('category-error');
  let categories = [];

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function renderPicker() {
    picker.innerHTML = PRESET_COLORS.map((color) => `
      <button type="button" class="swatch-btn${color === colorInput.value.toLowerCase() ? ' selected' : ''}"
              style="--c:${color}" data-color="${color}" aria-label="Kolor ${color}"></button>
    `).join('');
  }

  async function load() {
    ({ categories } = await api('/api/categories'));
    invalidateDictionaries();
    render();
  }

  function render() {
    if (!categories.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="empty">Brak kategorii — dodaj pierwszą powyżej.</td></tr>';
      return;
    }
    tbody.innerHTML = categories.map((category) => `
      <tr>
        <td><span class="swatch" style="--c:${category.color}"></span>${escapeHtml(category.name)}</td>
        <td>${category.eventCount}</td>
        <td class="table-actions">
          <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${category.id}">Usuń</button>
        </td>
      </tr>`).join('');
  }

  picker.addEventListener('click', (event) => {
    const button = event.target.closest('.swatch-btn');
    if (!button) return;
    colorInput.value = button.dataset.color;
    renderPicker();
  });

  colorInput.addEventListener('input', renderPicker);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const color = String(fd.get('color') || '');
    if (!name) return showError('Podaj nazwę kategorii.');

    try {
      await api('/api/categories', { method: 'POST', body: { name, color } });
      form.reset();
      colorInput.value = PRESET_COLORS[0];
      renderPicker();
      toast('Dodano kategorię.', 'success');
      await load();
    } catch (err) {
      showError(err.message);
    }
  });

  tbody.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action="delete"]');
    if (!button) return;

    const category = categories.find((c) => c.id === Number(button.dataset.id));
    if (!category) return;

    let deleteEvents = false;

    if (category.eventCount > 0) {
      const count = category.eventCount;
      const choice = await choiceDialog({
        title: 'Usunąć kategorię?',
        message: `Kategoria „${category.name}” jest używana przez ${count} ${plural(count, 'wydarzenie', 'wydarzenia', 'wydarzeń')}. Czy usunąć razem z nią te wydarzenia?`,
        wide: true,
        choices: [
          { id: 'keep', label: 'Nie — zostaw wydarzenia', className: 'btn-primary' },
          { id: 'delete', label: 'Tak — usuń z wydarzeniami', className: 'btn-danger' },
        ],
      });
      if (!choice) return;
      deleteEvents = choice === 'delete';
    } else {
      const ok = await confirmDialog({
        title: 'Usunąć kategorię?',
        message: `Kategoria „${category.name}” nie jest używana przez żadne wydarzenie.`,
        confirmLabel: 'Usuń kategorię',
      });
      if (!ok) return;
    }

    try {
      const result = await api(`/api/categories/${category.id}?deleteEvents=${deleteEvents ? '1' : '0'}`, { method: 'DELETE' });
      const deleted = Number(result.deletedEvents) || 0;
      toast(
        deleted > 0
          ? `Usunięto kategorię i ${deleted} ${plural(deleted, 'wydarzenie', 'wydarzenia', 'wydarzeń')}.`
          : 'Usunięto kategorię.',
        'success',
      );
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  renderPicker();
  try {
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}
