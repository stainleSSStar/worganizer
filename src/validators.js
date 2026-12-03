'use strict';

const { HttpError } = require('./http');

const ROLES = ['readonly', 'user', 'admin'];
const LOCAL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function toId(value, field = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `Nieprawidłowy identyfikator: ${field}`);
  }
  return id;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isRealDate(year, month, day) {
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

// 'RRRR-MM-DDGG:MM' (opcjonalnie z sekundami) -> znormalizowane 'RRRR-MM-DDGG:MM'
function normalizeLocalDateTime(value, field) {
  if (typeof value !== 'string' || !LOCAL_DATETIME_RE.test(value)) {
    throw new HttpError(400, `Pole „${field}” musi mieć format RRRR-MM-DDGG:MM`);
  }
  const normalized = value.slice(0, 16);
  const [datePart, timePart] = normalized.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  if (!isRealDate(y, m, d) || hh > 23 || mm > 59) {
    throw new HttpError(400, `Pole „${field}” zawiera nieprawidłową datę lub godzinę`);
  }
  return normalized;
}

function requireDate(value, field) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new HttpError(400, `Pole „${field}” musi mieć format RRRR-MM-DD`);
  }
  const [y, m, d] = value.split('-').map(Number);
  if (!isRealDate(y, m, d)) {
    throw new HttpError(400, `Pole „${field}” zawiera nieprawidłową datę`);
  }
  return value;
}

function nextDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function daysBetween(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

function requireText(value, field, { max = 200 } = {}) {
  if (typeof value !== 'string') throw new HttpError(400, `Pole „${field}” jest wymagane`);
  const trimmed = value.trim();
  if (!trimmed) throw new HttpError(400, `Pole „${field}” jest wymagane`);
  if (trimmed.length > max) throw new HttpError(400, `Pole „${field}” może mieć maksymalnie ${max} znaków`);
  return trimmed;
}

function optionalText(value, field, { max = 4000 } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `Pole „${field}” ma nieprawidłowy format`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `Pole „${field}” może mieć maksymalnie ${max} znaków`);
  return trimmed;
}

function requireLogin(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{2,32}$/.test(value.trim())) {
    throw new HttpError(400, 'Login musi mieć 2–32 znaki: litery, cyfry, kropka, podkreślenie lub myślnik');
  }
  return value.trim();
}

function requireRole(value) {
  if (!ROLES.includes(value)) {
    throw new HttpError(400, 'Rola musi być jedną z: readonly, user, admin');
  }
  return value;
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków');
  }
  if (value.length > 200) throw new HttpError(400, 'Hasło jest zbyt długie');
  return value;
}

function requireColor(value) {
  if (typeof value !== 'string' || !COLOR_RE.test(value)) {
    throw new HttpError(400, 'Kolor musi mieć format #RRGGBB');
  }
  return value.toLowerCase();
}

module.exports = {
  ROLES,
  toId,
  pad2,
  normalizeLocalDateTime,
  requireDate,
  nextDay,
  daysBetween,
  requireText,
  optionalText,
  requireLogin,
  requireRole,
  requirePassword,
  requireColor,
};
