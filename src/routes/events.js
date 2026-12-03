'use strict';

const { db } = require('../db');
const { HttpError } = require('../http');
const {
  toId,
  normalizeLocalDateTime,
  requireDate,
  nextDay,
  daysBetween,
  requireText,
  optionalText,
} = require('../validators');

const MAX_RANGE_DAYS = 366;
const MAX_EVENT_DAYS = 31;
const MAX_PARTICIPANTS = 200;

const SELECT_EVENT = `
  SELECT e.id, e.title, e.description, e.start_at, e.end_at, e.category_id, e.owner_id,
         c.name AS category_name, c.color AS category_color,
         u.name AS owner_name, u.login AS owner_login
  FROM events e
  LEFT JOIN categories c ON c.id = e.category_id
  LEFT JOIN users u ON u.id = e.owner_id
`;

function loadParticipants(eventIds) {
  const map = new Map();
  if (!eventIds.length) return map;
  const placeholders = eventIds.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT ep.event_id, u.id, u.name, u.login
    FROM event_participants ep
    JOIN users u ON u.id = ep.user_id
    WHERE ep.event_id IN (${placeholders})
    ORDER BY u.name COLLATE NOCASE
  `).all(...eventIds);
  for (const row of rows) {
    if (!map.has(row.event_id)) map.set(row.event_id, []);
    map.get(row.event_id).push({ id: row.id, name: row.name, login: row.login });
  }
  return map;
}

function canModify(row, user) {
  if (user.role === 'admin') return true;
  return user.role === 'user' && row.owner_id === user.id;
}

function serialize(row, participants, user) {
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    startAt: row.start_at,
    endAt: row.end_at,
    category: row.category_id
      ? { id: row.category_id, name: row.category_name, color: row.category_color }
      : null,
    owner: row.owner_id ? { id: row.owner_id, name: row.owner_name, login: row.owner_login } : null,
    participants,
    canEdit: canModify(row, user),
  };
}

function loadEvent(id, user) {
  const row = db.prepare(`${SELECT_EVENT} WHERE e.id = ?`).get(id);
  if (!row) return null;
  return serialize(row, loadParticipants([id]).get(id) || [], user);
}

function validatePayload(body) {
  const title = requireText(body.title, 'nazwa', { max: 200 });
  const categoryId = toId(body.categoryId, 'kategoria');
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId)) {
    throw new HttpError(400, 'Wybrana kategoria nie istnieje');
  }

  const startAt = normalizeLocalDateTime(body.startAt, 'początek');
  const endAt = normalizeLocalDateTime(body.endAt, 'koniec');
  if (endAt <= startAt) {
    throw new HttpError(400, 'Koniec wydarzenia musi być późniejszy niż początek');
  }
  if (daysBetween(startAt.slice(0, 10), endAt.slice(0, 10)) > MAX_EVENT_DAYS) {
    throw new HttpError(400, `Wydarzenie nie może trwać dłużej niż ${MAX_EVENT_DAYS} dni`);
  }

  const description = optionalText(body.description, 'opis');

  let participantIds = [];
  if (body.participantIds !== undefined && body.participantIds !== null) {
    if (!Array.isArray(body.participantIds)) {
      throw new HttpError(400, 'Lista uczestników ma nieprawidłowy format');
    }
    if (body.participantIds.length > MAX_PARTICIPANTS) {
      throw new HttpError(400, 'Wybrano zbyt wielu uczestników');
    }
    participantIds = [...new Set(body.participantIds.map((value) => toId(value, 'uczestnik')))];
    if (participantIds.length) {
      const placeholders = participantIds.map(() => '?').join(',');
      const found = db.prepare(`SELECT id FROM users WHERE id IN (${placeholders})`).all(...participantIds);
      if (found.length !== participantIds.length) {
        throw new HttpError(400, 'Jeden z wybranych uczestników nie istnieje');
      }
    }
  }

  return { title, categoryId, startAt, endAt, description, participantIds };
}

function replaceParticipants(eventId, participantIds) {
  db.prepare('DELETE FROM event_participants WHERE event_id = ?').run(eventId);
  const insert = db.prepare('INSERT INTO event_participants (event_id, user_id) VALUES (?, ?)');
  for (const userId of participantIds) insert.run(eventId, userId);
}

function countEvents() {
  return db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
}

// Masowe sprzątanie: liczy wydarzenia, które zakończyły się przed początkiem podanego dnia.
// Wydarzenia trwające w tym dniu albo kończące się później zostają w bazie.
function purgeStats(before) {
  const cutoff = `${before}T00:00`;
  const row = db.prepare(`
    SELECT COUNT(*) AS n, MIN(end_at) AS oldestEnd, MAX(end_at) AS newestEnd
    FROM events
    WHERE end_at < ?
  `).get(cutoff);

  const total = countEvents();
  const count = Number(row.n) || 0;
  return {
    before,
    cutoff,
    count,
    total,
    remaining: total - count,
    oldestEnd: row.oldestEnd || null,
    newestEnd: row.newestEnd || null,
  };
}

// Masowe sprzątanie z zakresu dat: liczy wydarzenia nachodzące na okres [od, do]
// (tak samo, jak kalendarz pokazuje wydarzenia w wybranym miesiącu).
function rangePurgeStats(from, to) {
  const start = `${from}T00:00`;
  const end = `${nextDay(to)}T00:00`;
  const row = db.prepare(`
    SELECT COUNT(*) AS n, MIN(start_at) AS oldestStart, MAX(end_at) AS newestEnd
    FROM events
    WHERE start_at < ? AND end_at > ?
  `).get(end, start);

  const total = countEvents();
  const count = Number(row.n) || 0;
  return {
    from,
    to,
    start,
    end,
    count,
    total,
    remaining: total - count,
    oldestStart: row.oldestStart || null,
    newestEnd: row.newestEnd || null,
  };
}

module.exports = function registerEventRoutes(router) {
  // wydarzenia nachodzące na podany zakres dat (od–do, włącznie)
  router.add('GET', '/api/events', ({ query, user }) => {
    const from = requireDate(query.get('from'), 'from');
    const to = requireDate(query.get('to'), 'to');
    if (to < from) throw new HttpError(400, 'Zakres dat jest nieprawidłowy');
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new HttpError(400, 'Zakres dat jest zbyt szeroki');

    const rows = db.prepare(`
      ${SELECT_EVENT}
      WHERE e.start_at < ? AND e.end_at > ?
      ORDER BY e.start_at, e.id
    `).all(`${nextDay(to)}T00:00`, `${from}T00:00`);

    const participants = loadParticipants(rows.map((row) => row.id));
    return { events: rows.map((row) => serialize(row, participants.get(row.id) || [], user)) };
  });

  // kolizje terminów: wydarzenia nachodzące na podany zakres, w których użytkownik bierze udział
  // (jako uczestnik albo jako twórca); excludeId pomija edytowane wydarzenie
  router.add('GET', '/api/events/conflicts', ({ query }) => {
    const startAt = normalizeLocalDateTime(query.get('startAt'), 'początek');
    const endAt = normalizeLocalDateTime(query.get('endAt'), 'koniec');
    if (endAt <= startAt) {
      throw new HttpError(400, 'Koniec wydarzenia musi być późniejszy niż początek');
    }
    const excludeId = query.get('excludeId') ? toId(query.get('excludeId'), 'wydarzenie') : null;

    const rows = db.prepare(`
      SELECT e.id, e.title, e.start_at, e.end_at, e.owner_id, ep.user_id AS participant_id
      FROM events e
      LEFT JOIN event_participants ep ON ep.event_id = e.id
      WHERE e.start_at < ? AND e.end_at > ?
        AND (? IS NULL OR e.id <> ?)
      ORDER BY e.start_at, e.id
    `).all(endAt, startAt, excludeId, excludeId);

    const conflicts = {};
    const add = (userId, row, role) => {
      if (!userId) return;
      if (!conflicts[userId]) conflicts[userId] = [];
      // jedna osoba jest w wydarzeniu co najwyżej raz — nawet gdy jest jednocześnie właścicielem i uczestnikiem
      if (conflicts[userId].some((item) => item.id === row.id)) return;
      conflicts[userId].push({ id: row.id, title: row.title, startAt: row.start_at, endAt: row.end_at, role });
    };
    for (const row of rows) {
      add(row.owner_id, row, 'owner');
      add(row.participant_id, row, 'participant');
    }

    return { conflicts };
  });

  router.add('POST', '/api/events', ({ body, user }) => {
    const data = validatePayload(body);

    db.exec('BEGIN');
    try {
      const info = db.prepare(`
        INSERT INTO events (title, category_id, owner_id, start_at, end_at, description)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(data.title, data.categoryId, user.id, data.startAt, data.endAt, data.description);
      const eventId = Number(info.lastInsertRowid);
      replaceParticipants(eventId, data.participantIds);
      db.exec('COMMIT');
      return { event: loadEvent(eventId, user) };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }, { write: true });

  router.add('PATCH', '/api/events/:id', ({ params, body, user }) => {
    const id = toId(params.id, 'wydarzenie');
    const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Nie znaleziono wydarzenia');
    if (!canModify(existing, user)) throw new HttpError(403, 'Nie możesz edytować tego wydarzenia');

    const currentParticipants = db.prepare('SELECT user_id FROM event_participants WHERE event_id = ?')
      .all(id)
      .map((row) => row.user_id);

    const merged = {
      title: body.title !== undefined ? body.title : existing.title,
      categoryId: body.categoryId !== undefined ? body.categoryId : existing.category_id,
      startAt: body.startAt !== undefined ? body.startAt : existing.start_at,
      endAt: body.endAt !== undefined ? body.endAt : existing.end_at,
      description: body.description !== undefined ? body.description : existing.description,
      participantIds: body.participantIds !== undefined ? body.participantIds : currentParticipants,
    };
    const data = validatePayload(merged);

    db.exec('BEGIN');
    try {
      db.prepare(`
        UPDATE events
        SET title = ?, category_id = ?, start_at = ?, end_at = ?, description = ?
        WHERE id = ?
      `).run(data.title, data.categoryId, data.startAt, data.endAt, data.description, id);
      replaceParticipants(id, data.participantIds);
      db.exec('COMMIT');
      return { event: loadEvent(id, user) };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }, { write: true });

  router.add('DELETE', '/api/events/:id', ({ params, user }) => {
    const id = toId(params.id, 'wydarzenie');
    const existing = db.prepare('SELECT id, title, owner_id FROM events WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Nie znaleziono wydarzenia');
    if (!canModify(existing, user)) throw new HttpError(403, 'Nie możesz usunąć tego wydarzenia');

    db.prepare('DELETE FROM events WHERE id = ?').run(id);
    return { ok: true, title: existing.title };
  }, { write: true });

  // podgląd masowego sprzątania: ile wydarzeń zakończyło się przed wybranym dniem
  router.add('GET', '/api/events/purge-preview', ({ query }) => {
    return purgeStats(requireDate(query.get('before'), 'before'));
  }, { admin: true });

  // masowe usunięcie wydarzeń zakończonych przed wybranym dniem;
  // powiązani uczestnicy znikają kaskadowo (ON DELETE CASCADE)
  router.add('POST', '/api/events/purge', ({ body }) => {
    const before = requireDate(body.before, 'before');
    const cutoff = `${before}T00:00`;

    let deletedEvents = 0;
    db.exec('BEGIN');
    try {
      deletedEvents = Number(db.prepare('DELETE FROM events WHERE end_at < ?').run(cutoff).changes);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return { ok: true, before, deletedEvents, remaining: countEvents() };
  }, { admin: true });

  // podgląd masowego usuwania z zakresu dat — wydarzenia nachodzące na okres [od, do]
  router.add('GET', '/api/events/purge-range-preview', ({ query }) => {
    const from = requireDate(query.get('from'), 'from');
    const to = requireDate(query.get('to'), 'to');
    if (to < from) throw new HttpError(400, 'Zakres dat jest nieprawidłowy');
    return rangePurgeStats(from, to);
  }, { admin: true });

  // masowe usunięcie wydarzeń nachodzących na okres [od, do];
  // powiązani uczestnicy znikają kaskadowo (ON DELETE CASCADE)
  router.add('POST', '/api/events/purge-range', ({ body }) => {
    const from = requireDate(body.from, 'from');
    const to = requireDate(body.to, 'to');
    if (to < from) throw new HttpError(400, 'Zakres dat jest nieprawidłowy');

    let deletedEvents = 0;
    db.exec('BEGIN');
    try {
      deletedEvents = Number(db.prepare('DELETE FROM events WHERE start_at < ? AND end_at > ?')
        .run(`${nextDay(to)}T00:00`, `${from}T00:00`).changes);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return { ok: true, from, to, deletedEvents, remaining: countEvents() };
  }, { admin: true });
};
