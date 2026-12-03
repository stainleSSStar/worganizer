'use strict';

const crypto = require('node:crypto');
const { db } = require('./db');
const { HttpError } = require('./http');

const SESSION_COOKIE = 'wo_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const SCRYPT_KEYLEN = 64;

// ---------- hasła ----------

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  return [
    'scrypt',
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$');
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = crypto.scryptSync(password, salt, expected.length, { N: n, r, p });
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

// ---------- sesje ----------

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now.toISOString(), expires.toISOString());
  return { token, expires };
}

function getUserBySession(token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT s.expires_at, u.id, u.login, u.name, u.role
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  if (row.expires_at <= new Date().toISOString()) {
    destroySession(token);
    return null;
  }
  return { id: row.id, login: row.login, name: row.name, role: row.role };
}

function destroySession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function destroyOtherSessions(userId, keepToken) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(userId, keepToken || '');
}

function purgeExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

// ---------- ciasteczka ----------

function isSecureRequest(req) {
  return req.socket.encrypted === true || req.headers['x-forwarded-proto'] === 'https';
}

function buildSessionCookie(req, token, expires) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expires.toUTCString()}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function buildClearedSessionCookie(req) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

// ---------- ograniczenie prób logowania ----------

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const loginFailures = new Map();

function failureKey(ip, login) {
  return `${ip}|${String(login).toLowerCase()}`;
}

function purgeFailures() {
  const now = Date.now();
  for (const [key, entry] of loginFailures) {
    if (entry.resetAt <= now) loginFailures.delete(key);
  }
}

function assertLoginAllowed(ip, login) {
  const key = failureKey(ip, login);
  const entry = loginFailures.get(key);
  if (!entry) return;
  if (entry.resetAt <= Date.now()) {
    loginFailures.delete(key);
    return;
  }
  if (entry.count >= LOGIN_MAX_FAILURES) {
    throw new HttpError(429, 'Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za kilka minut.');
  }
}

function noteLoginFailure(ip, login) {
  if (loginFailures.size > 500) purgeFailures();
  const key = failureKey(ip, login);
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= Date.now()) {
    loginFailures.set(key, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(ip, login) {
  loginFailures.delete(failureKey(ip, login));
}

module.exports = {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  createSession,
  getUserBySession,
  destroySession,
  destroyOtherSessions,
  purgeExpiredSessions,
  buildSessionCookie,
  buildClearedSessionCookie,
  assertLoginAllowed,
  noteLoginFailure,
  clearLoginFailures,
};
