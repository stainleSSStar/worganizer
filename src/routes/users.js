'use strict';

const { db } = require('../db');
const auth = require('../auth');
const { HttpError, parseCookies } = require('../http');
const { toId, requireText, requireLogin, requireRole, requirePassword } = require('../validators');

const USER_COLUMNS = 'id, login, name, role';

function countAdmins() {
  return db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n;
}

function getUser(id) {
  return db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id);
}

module.exports = function registerUserRoutes(router) {
  // lista kont — potrzebna każdemu, kto dodaje uczestników do wydarzenia
  router.add('GET', '/api/users', () => ({
    users: db.prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY name COLLATE NOCASE, login`).all(),
  }));

  router.add('POST', '/api/users', ({ body }) => {
    const login = requireLogin(body.login);
    const name = requireText(body.name, 'nazwa użytkownika', { max: 80 });
    const role = requireRole(body.role);
    const password = requirePassword(body.password);

    if (db.prepare('SELECT 1 FROM users WHERE login = ?').get(login)) {
      throw new HttpError(409, 'Użytkownik o takim loginie już istnieje');
    }

    const info = db.prepare('INSERT INTO users (login, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(login, name, auth.hashPassword(password), role);
    return { user: getUser(Number(info.lastInsertRowid)) };
  }, { admin: true });

  router.add('PATCH', '/api/users/:id', ({ req, params, body, user }) => {
    const id = toId(params.id, 'użytkownik');
    const target = getUser(id);
    if (!target) throw new HttpError(404, 'Nie znaleziono użytkownika');

    const updates = [];
    const values = [];

    if (body.name !== undefined) {
      updates.push('name = ?');
      values.push(requireText(body.name, 'nazwa użytkownika', { max: 80 }));
    }

    if (body.role !== undefined) {
      const role = requireRole(body.role);
      if (target.id === user.id && role !== 'admin') {
        throw new HttpError(400, 'Nie możesz odebrać sobie uprawnień administratora');
      }
      if (target.role === 'admin' && role !== 'admin' && countAdmins() <= 1) {
        throw new HttpError(400, 'To jedyne konto administratora — nie można zmienić jego roli');
      }
      updates.push('role = ?');
      values.push(role);
    }

    if (body.password !== undefined && body.password !== '') {
      updates.push('password_hash = ?');
      values.push(auth.hashPassword(requirePassword(body.password)));
      // po zmianie hasła przez administratora unieważniamy sesje użytkownika
      if (target.id === user.id) {
        auth.destroyOtherSessions(id, parseCookies(req)[auth.SESSION_COOKIE]);
      } else {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
    }

    if (!updates.length) throw new HttpError(400, 'Brak danych do zapisania');

    values.push(id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    return { user: getUser(id) };
  }, { admin: true });

  router.add('DELETE', '/api/users/:id', ({ params, user }) => {
    const id = toId(params.id, 'użytkownik');
    if (id === user.id) throw new HttpError(400, 'Nie możesz usunąć własnego konta');

    const target = getUser(id);
    if (!target) throw new HttpError(404, 'Nie znaleziono użytkownika');

    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true, login: target.login };
  }, { admin: true });
};
