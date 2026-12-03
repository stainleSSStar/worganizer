import {
  api, initPage, toISODate, addDays, escapeHtml, formatTime, formatDateLong,
  MONTHS, WEEKDAYS_SHORT, NEUTRAL_COLOR, toast,
} from './common.js';
import { openEventForm } from './event-modal.js';

const MAX_CHIPS_PER_DAY = 4;

const user = await initPage();

if (user) {
  const titleEl = document.getElementById('calendar-title');
  const gridEl = document.getElementById('calendar-grid');
  const weekdaysEl = document.getElementById('weekdays');
  const newEventBtn = document.getElementById('new-event-btn');
  const today = toISODate(new Date());

  let view = new Date();
  view.setDate(1);
  view.setHours(0, 0, 0, 0);

  weekdaysEl.innerHTML = WEEKDAYS_SHORT.map((day) => `<div>${day}</div>`).join('');
  if (user.role !== 'readonly') newEventBtn.hidden = false;

  function monthRange() {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const last = new Date(view.getFullYear(), view.getMonth() + 1, 0);
    const lead = (first.getDay() + 6) % 7; // poniedziałek = 0
    const trail = 6 - ((last.getDay() + 6) % 7);
    const start = new Date(first);
    start.setDate(first.getDate() - lead);
    const end = new Date(last);
    end.setDate(last.getDate() + trail);
    return { start, end };
  }

  function groupByDay(events) {
    const map = new Map();
    for (const event of events) {
      const startDay = event.startAt.slice(0, 10);
      let lastDay = event.endAt.slice(0, 10);
      // wydarzenie kończące się o północy nie należy już do kolejnego dnia
      if (lastDay > startDay && event.endAt.slice(11, 16) === '00:00') {
        lastDay = addDays(lastDay, -1);
      }
      for (let day = startDay; day <= lastDay; day = addDays(day, 1)) {
        if (!map.has(day)) map.set(day, []);
        map.get(day).push({ event, continues: day !== startDay });
      }
    }
    // kolejność w dniu zawsze po godzinie rozpoczęcia, niezależnie od kolejności z API
    for (const items of map.values()) {
      items.sort((a, b) => a.event.startAt.localeCompare(b.event.startAt) || a.event.id - b.event.id);
    }
    return map;
  }

  function chipHtml(event, continues) {
    const color = event.category?.color || NEUTRAL_COLOR;
    const time = continues ? '↳' : formatTime(event.startAt);
    return `
      <div class="chip" style="--c:${color}" title="${escapeHtml(event.title)}">
        <span class="chip-time">${time}</span>
        <span class="chip-title">${escapeHtml(event.title)}</span>
      </div>`;
  }

  async function load() {
    const { start, end } = monthRange();
    const { events } = await api(`/api/events?from=${toISODate(start)}&to=${toISODate(end)}`);
    const byDay = groupByDay(events);

    titleEl.textContent = `${MONTHS[view.getMonth()]} ${view.getFullYear()}`;

    const cells = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const iso = toISODate(d);
      const items = byDay.get(iso) || [];
      const visible = items.slice(0, MAX_CHIPS_PER_DAY);
      const classes = ['day-cell'];
      if (d.getMonth() !== view.getMonth()) classes.push('outside');
      if (iso === today) classes.push('today');

      cells.push(`
        <div class="${classes.join(' ')}" data-date="${iso}" role="button" tabindex="0"
             aria-label="${escapeHtml(formatDateLong(iso))}">
          <span class="day-num">${d.getDate()}</span>
          ${visible.map((item) => chipHtml(item.event, item.continues)).join('')}
          ${items.length > visible.length
            ? `<span class="day-more">+${items.length - visible.length} więcej</span>`
            : ''}
        </div>`);
    }
    gridEl.innerHTML = cells.join('');
  }

  async function refresh() {
    try {
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openDay(isoDate) {
    window.location.href = `/day.html?date=${isoDate}`;
  }

  gridEl.addEventListener('click', (event) => {
    const cell = event.target.closest('.day-cell');
    if (cell) openDay(cell.dataset.date);
  });

  gridEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const cell = event.target.closest('.day-cell');
    if (!cell) return;
    event.preventDefault();
    openDay(cell.dataset.date);
  });

  document.getElementById('prev-month').addEventListener('click', () => {
    view.setMonth(view.getMonth() - 1);
    refresh();
  });

  document.getElementById('next-month').addEventListener('click', () => {
    view.setMonth(view.getMonth() + 1);
    refresh();
  });

  document.getElementById('today-btn').addEventListener('click', () => {
    view = new Date();
    view.setDate(1);
    view.setHours(0, 0, 0, 0);
    refresh();
  });

  newEventBtn.addEventListener('click', () => {
    const now = new Date();
    const isCurrentMonth = view.getFullYear() === now.getFullYear() && view.getMonth() === now.getMonth();
    const base = isCurrentMonth ? today : toISODate(new Date(view.getFullYear(), view.getMonth(), 1));
    openEventForm({
      defaults: { startAt: `${base}T09:00`, endAt: `${base}T10:00` },
      onSaved: refresh,
    });
  });

  await refresh();
}
