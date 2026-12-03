'use strict';

const crypto = require('node:crypto');
const { db } = require('./db');
const auth = require('./auth');

// Przy pierwszym uruchomieniu zakłada konto administratora.
// Hasło: ze zmiennej WO_ADMIN_PASSWORD albo losowe (wypisywane w logu).
function ensureAdmin() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return null;

  const login = process.env.WO_ADMIN_LOGIN || 'admin';
  const password = process.env.WO_ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');

  db.prepare('INSERT INTO users (login, name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(login, 'Administrator', auth.hashPassword(password), 'admin');

  return { login, password };
}

module.exports = { ensureAdmin };
