'use strict';

const { db } = require('../db');
const auth = require('../auth');
const { HttpError, parseCookies } = require('../http');
const { requirePassword } = require('../validators');

function publicUser(row) {
  return { id: row.id, login: row.login, name: row.name, role: row.role };
}

module.exports = function registerAuthRoutes(router) {
  router.add('POST', '/api/auth/login', ({ req, res, body }) => {
    const login = typeof body.login === 'string' ? body.login.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!login || !password) throw new HttpError(400, 'Podaj login i hasło');

    const ip = req.socket.remoteAddress || 'unknown';
    auth.assertLoginAllowed(ip, login);

    const row = db.prepare('SELECT id, login, name, role, password_hash FROM users WHERE login = ?').get(login);
    if (!row || !auth.verifyPassword(password, row.password_hash)) {
      auth.noteLoginFailure(ip, login);
      throw new HttpError(401, 'Nieprawidłowy login lub hasło');
    }
    auth.clearLoginFailures(ip, login);
    auth.purgeExpiredSessions();

    const session = auth.createSession(row.id);
    res.setHeader('Set-Cookie', auth.buildSessionCookie(req, session.token, session.expires));
    return { user: publicUser(row) };
  }, { public: true });

  router.add('POST', '/api/auth/logout', ({ req, res }) => {
    auth.destroySession(parseCookies(req)[auth.SESSION_COOKIE]);
    res.setHeader('Set-Cookie', auth.buildClearedSessionCookie(req));
    return { ok: true };
  }, { public: true });

  router.add('GET', '/api/auth/me', ({ user }) => ({ user }));

  // zmiana własnego hasła przez zalogowanego użytkownika
  router.add('POST', '/api/auth/password', ({ req, body, user }) => {
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = requirePassword(body.newPassword);

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!row || !auth.verifyPassword(currentPassword, row.password_hash)) {
      throw new HttpError(400, 'Aktualne hasło jest nieprawidłowe');
    }
    if (auth.verifyPassword(newPassword, row.password_hash)) {
      throw new HttpError(400, 'Nowe hasło musi różnić się od aktualnego');
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(newPassword), user.id);
    auth.destroyOtherSessions(user.id, parseCookies(req)[auth.SESSION_COOKIE]);
    return { ok: true };
  });
};
