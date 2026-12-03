import { escapeHtml } from './common.js';

// Okno z dowolną liczbą przycisków wyboru. Zwraca id wybranej opcji albo null (Anuluj / Escape).
// variant: 'danger' → całe ostrzeżenie w kolorze czerwonym.
// wide: szersze okno na długie etykiety przycisków.
export function choiceDialog({
  title = 'Wybierz',
  message,
  choices = [],
  variant = 'default',
  cancelLabel = 'Anuluj',
  wide = false,
}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    if (variant === 'danger') dlg.classList.add('dialog-danger');
    if (wide) dlg.classList.add('dialog-wide');

    dlg.innerHTML = `
      <div class="modal-head">${variant === 'danger' ? '<span class="warn-icon" aria-hidden="true">⚠</span> ' : ''}${escapeHtml(title)}</div>
      <div class="modal-body"><p class="dialog-message">${escapeHtml(message)}</p></div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-choice="cancel">${escapeHtml(cancelLabel)}</button>
        ${choices.map((choice) => `
          <button type="button" class="btn ${choice.className || 'btn-primary'}" data-choice="${escapeHtml(choice.id)}">${escapeHtml(choice.label)}</button>
        `).join('')}
      </div>`;
    document.body.appendChild(dlg);

    const finish = (value) => {
      dlg.close();
      dlg.remove();
      resolve(value);
    };

    dlg.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-choice]');
      if (!button) return;
      finish(button.dataset.choice === 'cancel' ? null : button.dataset.choice);
    });

    dlg.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(null);
    });

    dlg.showModal();
    // domyślnie podświetlamy bezpieczną opcję (nie czerwoną), żeby Enter nie robił czegoś nieodwracalnego
    const safeButton = dlg.querySelector('button[data-choice]:not(.btn-danger)') || dlg.querySelector('button[data-choice]');
    if (safeButton) safeButton.focus();
  });
}

export function confirmDialog({
  title = 'Potwierdź',
  message,
  confirmLabel = 'Potwierdź',
  danger = true,
}) {
  return choiceDialog({
    title,
    message,
    choices: [{ id: 'confirm', label: confirmLabel, className: danger ? 'btn-danger' : 'btn-primary' }],
  }).then((choice) => choice === 'confirm');
}
