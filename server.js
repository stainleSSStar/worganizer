'use strict';

const http = require('node:http');
const { handleRequest } = require('./src/app');
const { ensureAdmin } = require('./src/seed');
const { DB_PATH } = require('./src/db');

const PORT = Number(process.env.PORT || 3010);
const HOST = process.env.HOST || '127.0.0.1';

const seeded = ensureAdmin();
if (seeded) {
  console.log('------------------------------------------------------------');
  console.log('Utworzono pierwsze konto administratora:');
  console.log(`  login: ${seeded.login}`);
  console.log(`  hasło: ${seeded.password}`);
  console.log('Zmień je po pierwszym logowaniu w zakładce „Konto”.');
  console.log('------------------------------------------------------------');
}

const server = http.createServer((req, res) => {
  handleRequest(req, res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} jest zajęty. Ustaw inny: PORT=3020 node server.js`);
  } else {
    console.error('Błąd serwera:', err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`WOrganizer działa pod adresem http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Baza danych: ${DB_PATH}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
