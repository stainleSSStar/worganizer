export const MONTHS = [
  'styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec',
  'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień',
];

export const MONTHS_GENITIVE = [
  'stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca',
  'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia',
];

export const WEEKDAYS_SHORT = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz'];
export const WEEKDAYS_LONG = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
export const ROLE_LABELS = { readonly: 'Tylko odczyt', user: 'Użytkownik', admin: 'Administrator' };
export const NEUTRAL_COLOR = '#9ca3af';
export const TICKET_STATUSES = {
  open: 'Otwarte',
  accepted: 'Przyjęte',
  started: 'Rozpoczęte',
  in_progress: 'W trakcie',
  done: 'Zakończone',
  withdrawn: 'Wycofane',
};

// polska odmiana liczebników: 1 wydarzenie, 2–4 wydarzenia, 5+ wydarzeń
export function plural(count, one, few, many) {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs === 1) return one;
  if (last >= 2 && last <= 4 && (abs < 12 || abs > 14)) return few;
  return many;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export async function api(path, { method = 'GET', body, redirectOn401 = true } = {}) {
  const init = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const res = await fetch(path, init);
  if (res.status === 401 && redirectOn401) {
    window.location.replace('/login.html');
    throw new Error('Wymagane logowanie');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new Error((data && data.error) || `Błąd ${res.status}`);
  return data ?? {};
}

export function toast(message, type = 'info') {
  let host = document.querySelector('.toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toast-host';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

// ---------- daty (czas lokalny, format 'RRRR-MM-DD' / 'RRRR-MM-DDGG:MM') ----------

export function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isValidISODate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return toISODate(parseISODate(iso)) === iso;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toISODate(dt);
}

export function formatTime(isoDateTime) {
  return isoDateTime.slice(11, 16);
}

export function formatDateLong(isoDate) {
  const d = parseISODate(isoDate);
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatRange(startAt, endAt) {
  const startDay = startAt.slice(0, 10);
  const endDay = endAt.slice(0, 10);
  if (startDay === endDay) {
    return `${formatDateLong(startDay)}, ${formatTime(startAt)}–${formatTime(endAt)}`;
  }
  return `${formatDateLong(startDay)}, ${formatTime(startAt)} – ${formatDateLong(endDay)}, ${formatTime(endAt)}`;
}

export function formatTimestamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  return `${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]} ${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ---------- nawigacja i sesja ----------

let ticketsLinkEl = null;

function renderNav(user, ticketCount = 0) {
  const nav = document.getElementById('app-nav');
  if (!nav) return;

  const here = window.location.pathname === '/' ? '/index.html' : window.location.pathname;
  const link = (href, label) =>
    `<a href="${href}" class="${here === href ? 'active' : ''}">${label}</a>`;

  const adminLinks = user.role === 'admin'
    ? `${link('/admin-users.html', 'Użytkownicy')}${link('/admin-categories.html', 'Słowniki')}${link('/admin-maintenance.html', 'Konserwacja')}`
    : '';
  const badge = user.role === 'admin' && ticketCount > 0
    ? `<span class="nav-badge" title="Zgłoszenia do obsłużenia">${ticketCount}</span>`
    : '';
  const ticketsLink = `<a href="/tickets.html" class="${here === '/tickets.html' ? 'active' : ''}">Zgłoszenia${badge}</a>`;

  nav.innerHTML = `
    <div class="nav-inner">
      <a class="brand" href="/" aria-label="Strona główna"><img class="nav-logo" src="/img/logo-w.png" alt="W"></a>
      <nav class="nav-links">
        ${link('/index.html', 'Kalendarz')}
        ${link('/my-events.html', 'Moje zadania')}
        ${ticketsLink}
        ${adminLinks}
        ${link('/account.html', 'Konto')}
      </nav>
      <div class="nav-user">
        <span class="user-name">${escapeHtml(user.name)}</span>
        <span class="badge badge-${user.role}">${ROLE_LABELS[user.role] ?? user.role}</span>
        <button type="button" id="logout-btn" class="btn btn-ghost btn-sm">Wyloguj</button>
      </div>
    </div>`;

  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } finally {
      window.location.replace('/login.html');
    }
  });

  ticketsLinkEl = nav.querySelector('a[href="/tickets.html"]');
}

// Odświeża plakietkę z liczbą zgłoszeń czekających na obsłużenie (np. po zmianie statusu
// albo po wysłaniu nowego zgłoszenia na stronie „Zgłoszenia”).
export async function refreshTicketBadge() {
  if (!ticketsLinkEl) return;
  try {
    const { count } = await api('/api/tickets/count');
    const badge = ticketsLinkEl.querySelector('.nav-badge');
    if (count > 0) {
      if (badge) {
        badge.textContent = String(count);
      } else {
        ticketsLinkEl.insertAdjacentHTML(
          'beforeend',
          `<span class="nav-badge" title="Zgłoszenia do obsłużenia">${count}</span>`,
        );
      }
    } else if (badge) {
      badge.remove();
    }
  } catch {
    // licznik jest dodatkiem — jego brak nie może zablokować strony
  }
}

// Zwraca zalogowanego użytkownika albo null (gdy sesja wygasła — przekierowanie na login).
export async function initPage({ adminOnly = false } = {}) {
  let user;
  try {
    ({ user } = await api('/api/auth/me'));
  } catch {
    return null;
  }
  if (adminOnly && user.role !== 'admin') {
    window.location.replace('/');
    return null;
  }

  let ticketCount = 0;
  if (user.role === 'admin') {
    try {
      ({ count: ticketCount } = await api('/api/tickets/count'));
    } catch {
      // licznik zgłoszeń jest dodatkiem — jego brak nie może zablokować strony
    }
  }

  renderNav(user, ticketCount);
  return user;
}
