'use strict';

// Wypełnia osobną bazę testową danymi do sprawdzenia masowego usuwania wydarzeń
// (widok „Konserwacja” w panelu administratora).
//
//   WO_DATA_DIR=./data-test node scripts/seed-test-data.js
//
// Skrypt czyści tabele, więc odmawia pracy, gdy ścieżka bazy nie zawiera „test”.

const { db, DB_PATH } = require('../src/db');
const auth = require('../src/auth');

if (!/test/i.test(DB_PATH)) {
  console.error(`Odmowa: skrypt czyści bazę, a „${DB_PATH}” nie wygląda na bazę testową.`);
  console.error('Uruchom go z osobnym katalogiem danych, np. WO_DATA_DIR=./data-test');
  process.exit(1);
}

const PASSWORD = process.env.WO_TEST_PASSWORD || 'test1234';
const KEEP_DAYS = 90;

const USERS = [
  { login: 'admin', name: 'Administrator', role: 'admin' },
  { login: 'anna', name: 'Anna Kowalska', role: 'user' },
  { login: 'piotr', name: 'Piotr Nowak', role: 'user' },
  { login: 'gosia', name: 'Małgorzata Lis', role: 'readonly' },
];

const CATEGORIES = [
  { name: 'Spotkania', color: '#4f46e5' },
  { name: 'Zadania', color: '#0ea5e9' },
  { name: 'Urlopy', color: '#10b981' },
  { name: 'Szkolenia', color: '#f59e0b' },
  { name: 'Utrzymanie', color: '#ef4444' },
];

const TITLES = [
  'Spotkanie zespołu',
  'Przegląd tygodnia',
  'Rozmowa z klientem',
  'Planowanie sprintu',
  'Przegląd kodu',
  'Wdrożenie aktualizacji',
  'Kopia zapasowa',
  'Szkolenie BHP',
  'Dyżur',
  'Porządki w dokumentacji',
  'Testy regresyjne',
  'Analiza logów',
  'Spotkanie z dostawcą',
  'Prezentacja wyników',
  'Warsztaty',
  'Rozliczenie miesiąca',
  'Przegląd sprzętu',
  'Ustalenia z zarządem',
];

const MULTI_DAY_TITLES = [
  'Wyjazd służbowy',
  'Szkolenie wyjazdowe',
  'Inwentaryzacja',
  'Modernizacja serwerowni',
];

const DESCRIPTIONS = [
  '',
  '',
  '',
  'Przygotować materiały wcześniej.',
  'Zaprosić zespół.',
  'Sprawdzić dostępność sali.',
  'Notatka z poprzedniego spotkania w załączniku.',
];

// deterministyczny generator — każde uruchomienie daje te same dane
function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261203);

function pick(list) {
  return list[Math.floor(random() * list.length)];
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toLocalDateTime(date) {
  return `${toISODate(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function addDays(date, days) {
  const out = new Date(date.getTime());
  out.setDate(out.getDate() + days);
  return out;
}

function atTime(date, hours, minutes) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0, 0);
}

const today = atTime(new Date(), 0, 0);
const cutoffDay = addDays(today, -KEEP_DAYS);

db.exec('BEGIN');
try {
  db.exec('DELETE FROM event_participants');
  db.exec('DELETE FROM events');
  db.exec('DELETE FROM sessions');
  db.exec('DELETE FROM categories');
  db.exec('DELETE FROM users');

  const passwordHash = auth.hashPassword(PASSWORD);
  const insertUser = db.prepare('INSERT INTO users (login, name, password_hash, role) VALUES (?, ?, ?, ?)');
  const userIds = {};
  for (const person of USERS) {
    const info = insertUser.run(person.login, person.name, passwordHash, person.role);
    userIds[person.login] = Number(info.lastInsertRowid);
  }

  const insertCategory = db.prepare('INSERT INTO categories (name, color) VALUES (?, ?)');
  const categoryIds = [];
  for (const category of CATEGORIES) {
    const info = insertCategory.run(category.name, category.color);
    categoryIds.push(Number(info.lastInsertRowid));
  }

  const insertEvent = db.prepare(`
    INSERT INTO events (title, category_id, owner_id, start_at, end_at, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertParticipant = db.prepare(
    'INSERT OR IGNORE INTO event_participants (event_id, user_id) VALUES (?, ?)'
  );

  const owners = ['admin', 'anna', 'piotr'];
  const participantPool = ['anna', 'piotr', 'gosia'];

  function addEvent(title, startAt, endAt, ownerLogin, participants = [], description = '') {
    const info = insertEvent.run(
      title,
      pick(categoryIds),
      userIds[ownerLogin],
      toLocalDateTime(startAt),
      toLocalDateTime(endAt),
      description
    );
    const eventId = Number(info.lastInsertRowid);
    for (const login of participants) insertParticipant.run(eventId, userIds[login]);
  }

  // codzienne wydarzenia: w tygodniu 1–3, w weekend 0–1
  const firstDay = addDays(today, -400);
  const lastDay = addDays(today, 45);
  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    const weekday = day.getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const count = isWeekend ? Math.floor(random() * 2) : 1 + Math.floor(random() * 3);

    for (let i = 0; i < count; i += 1) {
      const startAt = atTime(day, 7 + Math.floor(random() * 12), pick([0, 15, 30, 45]));
      const durationMinutes = pick([30, 45, 60, 90, 120, 180]);
      const endAt = new Date(startAt.getTime() + durationMinutes * 60000);
      const ownerLogin = pick(owners);
      const participants = participantPool.filter((login) => login !== ownerLogin && random() < 0.5);
      addEvent(pick(TITLES), startAt, endAt, ownerLogin, participants, pick(DESCRIPTIONS));
    }
  }

  // kilka wydarzeń wielodniowych
  for (let day = firstDay; day <= lastDay; day = addDays(day, 40)) {
    const ownerLogin = pick(owners);
    addEvent(
      pick(MULTI_DAY_TITLES),
      atTime(day, 8, 0),
      atTime(addDays(day, 2), 16, 0),
      ownerLogin,
      participantPool.filter((login) => login !== ownerLogin && random() < 0.6),
      'Wydarzenie wielodniowe.'
    );
  }

  // trzy przypadki graniczne wokół dnia „zostaw 90 dni”
  addEvent(
    'Granica: koniec o północy dnia granicznego (zostaje)',
    atTime(addDays(cutoffDay, -1), 22, 0),
    atTime(cutoffDay, 0, 0),
    'admin',
    ['anna'],
    'Kończy się dokładnie o północy — nie jest „przed” granicą, więc zostaje.'
  );
  addEvent(
    'Granica: koniec minutę przed dniem granicznym (zostaje usunięte)',
    atTime(addDays(cutoffDay, -1), 21, 0),
    atTime(addDays(cutoffDay, -1), 23, 59),
    'admin',
    ['piotr'],
    'Kończy się 23:59 dnia poprzedzającego granicę — zostaje usunięte.'
  );
  addEvent(
    'Granica: wyjazd przechodzący przez dzień graniczny (zostaje)',
    atTime(addDays(cutoffDay, -3), 9, 0),
    atTime(addDays(cutoffDay, 2), 15, 0),
    'anna',
    ['piotr'],
    'Zaczyna się przed granicą, ale kończy po niej — zostaje.'
  );

  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}

const total = db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
const participants = db.prepare('SELECT COUNT(*) AS n FROM event_participants').get().n;
const cutoff = `${toISODate(cutoffDay)}T00:00`;
const toDelete = db.prepare('SELECT COUNT(*) AS n FROM events WHERE end_at < ?').get(cutoff).n;
const range = db.prepare('SELECT MIN(start_at) AS first, MAX(end_at) AS last FROM events').get();

console.log(`Baza testowa: ${DB_PATH}`);
console.log(`Konta (wspólne hasło: ${PASSWORD}):`);
for (const person of USERS) console.log(`  ${person.login.padEnd(6)} ${person.role}`);
console.log(`Wydarzeń: ${total} (od ${range.first} do ${range.last}), powiązań uczestników: ${participants}`);
console.log(`Zakończone przed ${cutoff} (czyli „zostaw ${KEEP_DAYS} dni”): ${toDelete}`);
console.log(`Zostanie po usunięciu: ${total - toDelete}`);
