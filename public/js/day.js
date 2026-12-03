import {
  api, initPage, toISODate, addDays, isValidISODate, escapeHtml, formatTime, formatDateLong,
  pad2, NEUTRAL_COLOR, toast,
} from './common.js';
import { openEventForm, openEventDetails } from './event-modal.js';

const HOUR_PX = 96;
const PX_PER_MIN = HOUR_PX / 60;
const DAY_MINUTES = 24 * 60;
const MIN_BLOCK_PX = 26;

const user = await initPage();

if (user) {
  const titleEl = document.getElementById('day-title');
  const countEl = document.getElementById('day-count');
  const scrollEl = document.getElementById('day-scroll');
  const gridEl = document.getElementById('day-grid');
  const labelsEl = document.getElementById('day-labels');
  const newEventBtn = document.getElementById('new-event-btn');

  const today = toISODate(new Date());
  const requested = new URLSearchParams(window.location.search).get('date');
  let date = isValidISODate(requested) ? requested : today;
  let eventsById = new Map();
  let firstRender = true;
  let scrollOnLoad = false;

  labelsEl.innerHTML = Array.from({ length: 24 }, (_, hour) =>
    `<div class="day-label">${pad2(hour)}:00</div>`).join('');
  if (user.role !== 'readonly') newEventBtn.hidden = false;

  // kreska aktualnej godziny: linia w siatce dnia + etykieta z godziną w kolumnie godzin
  const nowLineEl = document.createElement('div');
  nowLineEl.className = 'now-line';
  nowLineEl.hidden = true;
  const nowLabelEl = document.createElement('div');
  nowLabelEl.className = 'now-label';
  nowLabelEl.hidden = true;
  labelsEl.appendChild(nowLabelEl);
  const hourLabelEls = Array.from(labelsEl.querySelectorAll('.day-label'));

  function updateNowLine() {
    const now = new Date();
    const visible = toISODate(now) === date;
    nowLineEl.hidden = !visible;
    nowLabelEl.hidden = !visible;

    const top = (now.getHours() * 60 + now.getMinutes()) * PX_PER_MIN;
    // pigułka zakrywa etykietę godziny, na którą akurat nachodzi
    hourLabelEls.forEach((el, hour) => {
      const labelTop = hour * HOUR_PX;
      el.classList.toggle('now-covered', visible && top > labelTop - 6 && top < labelTop + 18);
    });
    if (!visible) return;

    const text = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    nowLineEl.style.top = `${top}px`;
    nowLabelEl.style.top = `${top}px`;
    nowLabelEl.textContent = text;
  }

  // przewinięcie do aktualnej godziny (z zapasem półtorej godziny nad kreską)
  function nowScrollTop() {
    const now = new Date();
    return Math.max(0, (now.getHours() * 60 + now.getMinutes()) * PX_PER_MIN - HOUR_PX * 1.5);
  }

  // przewinięcie do najwcześniejszego wydarzenia, najwyżej do godz. 8:00
  function eventsScrollTop(items) {
    const earliest = items.length ? Math.min(...items.map((item) => item.startMin)) : 8 * 60;
    const hour = Math.max(0, Math.min(Math.floor(earliest / 60) - 1, 8));
    return hour * HOUR_PX;
  }

  // minuty od początku wyświetlanego dnia, z ucięciem do granic dnia
  function toMinutes(isoDateTime, dayStart, dayEnd) {
    if (isoDateTime <= dayStart) return 0;
    if (isoDateTime >= dayEnd) return DAY_MINUTES;
    const [h, m] = isoDateTime.slice(11, 16).split(':').map(Number);
    return h * 60 + m;
  }

  // nakładające się wydarzenia dostają kolumny obok siebie
  function layout(items) {
    const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
    const clusters = [];
    let cluster = [];
    let clusterEnd = -1;

    for (const item of sorted) {
      if (cluster.length && item.startMin >= clusterEnd) {
        clusters.push(cluster);
        cluster = [];
        clusterEnd = -1;
      }
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMin);
    }
    if (cluster.length) clusters.push(cluster);

    for (const group of clusters) {
      const columnEnds = [];
      for (const item of group) {
        let column = columnEnds.findIndex((end) => end <= item.startMin);
        if (column === -1) {
          column = columnEnds.length;
          columnEnds.push(item.endMin);
        } else {
          columnEnds[column] = item.endMin;
        }
        item.column = column;
      }
      for (const item of group) item.columns = columnEnds.length;
    }

    return sorted;
  }

  function blockHtml(item) {
    const { event } = item;
    const color = event.category?.color || NEUTRAL_COLOR;
    const duration = item.endMin - item.startMin;
    const compact = duration < 50;
    const top = item.startMin * PX_PER_MIN;
    const height = Math.max(duration * PX_PER_MIN - 2, MIN_BLOCK_PX);
    const left = (item.column / item.columns) * 100;
    const width = 100 / item.columns;

    const notes = [];
    if (event.startAt.slice(0, 10) !== date) notes.push('od poprzedniego dnia');
    if (event.endAt.slice(0, 10) !== date) notes.push('do następnego dnia');

    const participants = event.participants.length
      ? escapeHtml(event.participants.map((p) => p.name).join(', '))
      : '—';

    return `
      <div class="event-block${compact ? ' compact' : ''}" data-event-id="${event.id}"
           style="top:${top}px; height:${height}px; left:calc(${left}% + 2px); width:calc(${width}% - 4px); --c:${color}">
        <div class="ev-title" title="${escapeHtml(event.title)}">${escapeHtml(event.title)}</div>
        <div class="ev-time">${formatTime(event.startAt)}–${formatTime(event.endAt)}${notes.length ? ` · ${notes.join(', ')}` : ''}</div>
        <div class="ev-meta ev-hide-compact">
          <span><span class="swatch" style="--c:${color}"></span>${escapeHtml(event.category?.name || 'bez kategorii')}</span>
          <span>utworzył: ${escapeHtml(event.owner?.name || 'usunięty użytkownik')}</span>
        </div>
        <div class="ev-participants ev-hide-compact">uczestnicy: ${participants}</div>
        ${event.description ? `<div class="ev-desc ev-hide-compact">${escapeHtml(event.description)}</div>` : ''}
      </div>`;
  }

  async function load() {
    const dayStart = `${date}T00:00`;
    const dayEnd = `${addDays(date, 1)}T00:00`;

    const { events } = await api(`/api/events?from=${date}&to=${date}`);
    eventsById = new Map(events.map((event) => [event.id, event]));

    const items = layout(events.map((event) => ({
      event,
      startMin: toMinutes(event.startAt, dayStart, dayEnd),
      endMin: toMinutes(event.endAt, dayStart, dayEnd),
    })));

    titleEl.textContent = formatDateLong(date);
    countEl.textContent = `Wydarzeń: ${events.length}`;
    gridEl.innerHTML = items.map(blockHtml).join('');
    gridEl.appendChild(nowLineEl);
    updateNowLine();
    window.history.replaceState(null, '', `/day.html?date=${date}`);

    if (firstRender || scrollOnLoad) {
      firstRender = false;
      scrollOnLoad = false;
      scrollEl.scrollTop = date === toISODate(new Date())
        ? nowScrollTop()
        : eventsScrollTop(items);
    }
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
  document.getElementById('today-btn').addEventListener('click', () => {
    scrollOnLoad = true;
    setDate(toISODate(new Date()));
  });

  // kreska jedzie w dół razem z zegarem; po powrocie do karty odświeżamy od razu
  setInterval(updateNowLine, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateNowLine();
  });

  newEventBtn.addEventListener('click', () => {
    openEventForm({
      defaults: { startAt: `${date}T09:00`, endAt: `${date}T10:00` },
      onSaved: refresh,
    });
  });

  gridEl.addEventListener('click', (event) => {
    const block = event.target.closest('.event-block');
    if (block) {
      const item = eventsById.get(Number(block.dataset.eventId));
      if (item) openEventDetails({ event: item, onChanged: refresh });
      return;
    }

    if (user.role === 'readonly') {
      toast('Twoje konto ma dostęp tylko do odczytu — nie możesz tworzyć wydarzeń.');
      return;
    }

    const rect = gridEl.getBoundingClientRect();
    const minutes = Math.max(0, Math.min(DAY_MINUTES - 30, Math.floor(((event.clientY - rect.top) / PX_PER_MIN) / 30) * 30));
    const endMinutes = Math.min(minutes + 60, DAY_MINUTES - 1);
    openEventForm({
      defaults: {
        startAt: `${date}T${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`,
        endAt: `${date}T${pad2(Math.floor(endMinutes / 60))}:${pad2(endMinutes % 60)}`,
      },
      onSaved: refresh,
    });
  });

  await refresh();
}
