'use strict';

// Awaryjne ustawienie hasła z linii poleceń (np. gdy administrator je zgubi).
// Użycie: node scripts/reset-password.js <login> <nowe-hasło>

const { db } = require('../src/db');
const auth = require('../src/auth');
const { requireLogin, requirePassword } = require('../src/validators');

const [loginArg, passwordArg] = process.argv.slice(2);

if (!loginArg || !passwordArg) {
  console.error('Użycie: node scripts/reset-password.js <login> <nowe-hasło>');
  process.exit(1);
}

try {
  const login = requireLogin(loginArg);
  const password = requirePassword(passwordArg);

  const user = db.prepare('SELECT id, login FROM users WHERE login = ?').get(login);
  if (!user) {
    console.error(`Nie znaleziono użytkownika o loginie „${login}”.`);
    process.exit(1);
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(password), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);

  console.log(`Hasło użytkownika „${user.login}” zostało zmienione. Aktywne sesje zostały zamknięte.`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
