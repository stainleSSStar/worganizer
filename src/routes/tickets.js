'use strict';

const { db } = require('../db');
const { HttpError } = require('../http');
const { toId, requireText, optionalText } = require('../validators');

const STATUSES = ['open', 'accepted', 'started', 'in_progress', 'done', 'withdrawn'];
const NEEDS_ATTENTION = ['open', 'accepted', 'started', 'in_progress'];

const SELECT_TICKET = `
  SELECT t.id, t.title, t.description, t.status, t.admin_note, t.created_at, t.updated_at,
         u.id AS author_id, u.name AS author_name, u.login AS author_login
  FROM tickets t
  JOIN users u ON u.id = t.user_id
`;

function serialize(row, user) {
  const isAdmin = user.role === 'admin';
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    adminNote: row.admin_note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: { id: row.author_id, name: row.author_name, login: row.author_login },
    canEdit: isAdmin,
    canWithdraw: (isAdmin || row.author_id === user.id) && row.status !== 'withdrawn',
  };
}

function getTicket(id) {
  return db.prepare(`${SELECT_TICKET} WHERE t.id = ?`).get(id);
}

function requireStatus(value) {
  if (!STATUSES.includes(value)) {
    throw new HttpError(400, `Status musi być jednym z: ${STATUSES.join(', ')}`);
  }
  return value;
}

module.exports = function registerTicketRoutes(router) {
  // administrator widzi wszystkie zgłoszenia (z filtrem statusu i widoku „moje"),
  // pozostali użytkownicy wyłącznie własne
  router.add('GET', '/api/tickets', ({ query, user }) => {
    const isAdmin = user.role === 'admin';
    const status = query.get('status');
    const mine = query.get('mine') === '1';

    const where = [];
    const values = [];
    if (!isAdmin || mine) {
      where.push('t.user_id = ?');
      values.push(user.id);
    }
    if (status) {
      where.push('t.status = ?');
      values.push(requireStatus(status));
    }

    const sql = `${SELECT_TICKET} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.created_at DESC, t.id DESC`;
    return { tickets: db.prepare(sql).all(...values).map((row) => serialize(row, user)) };
  });

  // liczba zgłoszeń czekających na obsłużenie (do plakietki w nawigacji administratora)
  router.add('GET', '/api/tickets/count', () => ({
    count: db.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE status IN (${NEEDS_ATTENTION.map(() => '?').join(', ')})`)
      .get(...NEEDS_ATTENTION).n,
  }), { admin: true });

  router.add('POST', '/api/tickets', ({ body, user }) => {
    const title = requireText(body.title, 'tytuł zgłoszenia', { max: 200 });
    const description = requireText(body.description, 'opis zgłoszenia', { max: 4000 });
    const now = new Date().toISOString();

    const info = db.prepare(`
      INSERT INTO tickets (user_id, title, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(user.id, title, description, now, now);

    return { ticket: serialize(getTicket(Number(info.lastInsertRowid)), user) };
  });

  router.add('PATCH', '/api/tickets/:id', ({ params, body, user }) => {
    const id = toId(params.id, 'zgłoszenie');
    if (!getTicket(id)) throw new HttpError(404, 'Nie znaleziono zgłoszenia');

    const updates = [];
    const values = [];

    if (body.title !== undefined) {
      updates.push('title = ?');
      values.push(requireText(body.title, 'tytuł zgłoszenia', { max: 200 }));
    }
    if (body.description !== undefined) {
      updates.push('description = ?');
      values.push(requireText(body.description, 'opis zgłoszenia', { max: 4000 }));
    }
    if (body.status !== undefined) {
      updates.push('status = ?');
      values.push(requireStatus(body.status));
    }
    if (body.adminNote !== undefined) {
      updates.push('admin_note = ?');
      values.push(optionalText(body.adminNote, 'notatka administratora', { max: 4000 }) || null);
    }
    if (!updates.length) throw new HttpError(400, 'Brak danych do zapisania');

    updates.push('updated_at = ?');
    values.push(new Date().toISOString(), id);

    db.prepare(`UPDATE tickets SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    return { ticket: serialize(getTicket(id), user) };
  }, { admin: true });

  // wycofanie zgłoszenia przez autora (albo przez administratora)
  router.add('POST', '/api/tickets/:id/withdraw', ({ params, user }) => {
    const id = toId(params.id, 'zgłoszenie');
    const existing = getTicket(id);
    if (!existing) throw new HttpError(404, 'Nie znaleziono zgłoszenia');
    if (user.role !== 'admin' && existing.author_id !== user.id) {
      throw new HttpError(403, 'Możesz wycofać tylko własne zgłoszenie');
    }
    if (existing.status === 'withdrawn') {
      throw new HttpError(400, 'To zgłoszenie zostało już wycofane');
    }

    db.prepare("UPDATE tickets SET status = 'withdrawn', updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return { ticket: serialize(getTicket(id), user) };
  });

  router.add('DELETE', '/api/tickets/:id', ({ params }) => {
    const id = toId(params.id, 'zgłoszenie');
    const existing = getTicket(id);
    if (!existing) throw new HttpError(404, 'Nie znaleziono zgłoszenia');

    db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
    return { ok: true, title: existing.title };
  }, { admin: true });
};
