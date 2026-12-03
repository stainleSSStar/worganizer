import {
  api, initPage, toISODate, addDays, isValidISODate, escapeHtml, formatTime, formatDateLong,
  plural, NEUTRAL_COLOR, toast,
} from './common.js';
import { openEventDetails } from './event-modal.js';

const user = await initPage();

if (user) {
  const titleEl = document.getElementById('day-title');
  const countEl = document.getElementById('day-count');
  const listEl = document.getElementById('tasks');
  const pickerWrap = document.getElementById('user-picker-wrap');
  const picker = document.getElementById('user-picker');

  const today = toISODate(new Date());
  const requested = new URLSearchParams(window.location.search).get('date');
  let date = isValidISODate(requested) ? requested : today;
  let targetUserId = user.id;
  let eventsById = new Map();

  // administrator może podejrzeć zadania dowolnego użytkownika
  if (user.role === 'admin') {
    const { users } = await api('/api/users');
    picker.innerHTML = users.map((u) => `
      <option value="${u.id}" ${u.id === user.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.login)})</option>
    `).join('');
    pickerWrap.hidden = false;
    picker.addEventListener('change', () => {
      targetUserId = Number(picker.value);
      refresh();
    });
  }

  function taskHtml(event) {
    const color = event.category?.color || NEUTRAL_COLOR;
    const isOwner = event.owner?.id === targetUserId;

    const notes = [];
    if (event.startAt.slice(0, 10) !== date) notes.push('od poprzedniego dnia');
    if (event.endAt.slice(0, 10) !== date) notes.push('do następnego dnia');

    const others = event.participants.filter((p) => p.id !== targetUserId).map((p) => p.name);

    return `
      <article class="task-card" data-event-id="${event.id}" style="--c:${color}" role="button" tabindex="0">
        <div class="task-time">
          <span class="task-hours">${formatTime(event.startAt)}–${formatTime(event.endAt)}</span>
          ${notes.length ? `<span class="task-note">${notes.join(', ')}</span>` : ''}
        </div>
        <div class="task-main">
          <div class="task-title">${escapeHtml(event.title)}</div>
          <div class="task-meta">
            <span><span class="swatch" style="--c:${color}"></span>${escapeHtml(event.category?.name || 'bez kategorii')}</span>
            <span>${isOwner ? 'organizator' : 'uczestnik'}</span>
            <span>utworzył: ${escapeHtml(event.owner?.name || 'usunięty użytkownik')}</span>
          </div>
          <div class="task-meta">pozostali uczestnicy: ${others.length ? escapeHtml(others.join(', ')) : '—'}</div>
          ${event.description ? `<div class="task-desc">${escapeHtml(event.description)}</div>` : ''}
        </div>
      </article>`;
  }

  async function load() {
    const { events } = await api(`/api/events?from=${date}&to=${date}`);
    const mine = events
      .filter((event) => event.owner?.id === targetUserId
        || event.participants.some((participant) => participant.id === targetUserId))
      .sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id - b.id);

    eventsById = new Map(mine.map((event) => [event.id, event]));
    titleEl.textContent = formatDateLong(date);
    countEl.textContent = `W tym dniu: ${mine.length} ${plural(mine.length, 'wydarzenie', 'wydarzenia', 'wydarzeń')}.`;

    if (!mine.length) {
      const who = targetUserId === user.id ? 'Nie bierzesz udziału' : 'Ta osoba nie bierze udziału';
      listEl.innerHTML = `<p class="empty card">${who} w żadnym wydarzeniu w tym dniu.</p>`;
    } else {
      listEl.innerHTML = mine.map(taskHtml).join('');
    }

    window.history.replaceState(null, '', `/my-events.html?date=${date}`);
  }

  async function refresh() {
    try {
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function setDate(nextDate) {
    date = nextDate;
    refresh();
  }

  document.getElementById('prev-day').addEventListener('click', () => setDate(addDays(date, -1)));
  document.getElementById('next-day').addEventListener('click', () => setDate(addDays(date, 1)));
  document.getElementById('today-btn').addEventListener('click', () => setDate(today));

  const openTask = (event) => {
    const card = event.target.closest('.task-card');
    if (!card) return;
    const item = eventsById.get(Number(card.dataset.eventId));
    if (item) openEventDetails({ event: item, onChanged: refresh });
  };

  listEl.addEventListener('click', openTask);
  listEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openTask(event);
  });

  await refresh();
}
