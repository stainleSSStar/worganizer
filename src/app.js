'use strict';

const path = require('node:path');
const { HttpError, sendJson, redirect, parseCookies, readJsonBody, serveStaticFile } = require('./http');
const auth = require('./auth');
const registerAuthRoutes = require('./routes/auth');
const registerUserRoutes = require('./routes/users');
const registerCategoryRoutes = require('./routes/categories');
const registerEventRoutes = require('./routes/events');
const registerTicketRoutes = require('./routes/tickets');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PUBLIC_PAGES = new Set(['/login.html']);
const ADMIN_PAGES = new Set(['/admin-users.html', '/admin-categories.html', '/admin-maintenance.html']);
const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT']);
const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function createRouter() {
  const routes = [];
  return {
    routes,
    add(method, pattern, handler, options = {}) {
      const keys = [];
      const source = pattern.replace(/:([A-Za-z0-9_]+)/g, (_, key) => {
        keys.push(key);
        return '([^/]+)';
      });
      routes.push({ method, regex: new RegExp(`^${source}$`), keys, handler, ...options });
    },
  };
}

const router = createRouter();
registerAuthRoutes(router);
registerUserRoutes(router);
registerCategoryRoutes(router);
registerEventRoutes(router);
registerTicketRoutes(router);

function currentUser(req) {
  return auth.getUserBySession(parseCookies(req)[auth.SESSION_COOKIE]);
}

function assertSameOrigin(req) {
  if (!MUTATING_METHODS.has(req.method)) return;
  const origin = req.headers.origin;
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, 'Nieprawidłowe źródło żądania');
  }
  if (originHost !== req.headers.host) {
    throw new HttpError(403, 'Nieprawidłowe źródło żądania');
  }
}

async function handleApi(req, res, url) {
  assertSameOrigin(req);

  const route = router.routes.find((r) => r.method === req.method && r.regex.test(url.pathname));
  if (!route) throw new HttpError(404, 'Nie znaleziono zasobu');

  const matched = url.pathname.match(route.regex);
  const params = {};
  route.keys.forEach((key, index) => {
    params[key] = decodeURIComponent(matched[index + 1]);
  });

  let user = null;
  if (!route.public) {
    user = currentUser(req);
    if (!user) throw new HttpError(401, 'Wymagane logowanie');
    if (route.write && user.role === 'readonly') {
      throw new HttpError(403, 'Twoje konto ma dostęp tylko do odczytu');
    }
    if (route.admin && user.role !== 'admin') {
      throw new HttpError(403, 'Wymagane uprawnienia administratora');
    }
  }

  const body = BODY_METHODS.has(req.method) ? await readJsonBody(req) : {};
  const payload = await route.handler({ req, res, params, query: url.searchParams, body, user });
  if (!res.writableEnded) {
    sendJson(res, 200, payload === undefined ? { ok: true } : payload);
  }
}

function handlePage(req, res, url) {
  const user = currentUser(req);

  let rel = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!path.extname(rel)) rel += '.html';

  if (rel.endsWith('.html')) {
    if (user && PUBLIC_PAGES.has(rel)) return redirect(res, '/');
    if (!user && !PUBLIC_PAGES.has(rel)) return redirect(res, '/login.html');
    if (user && ADMIN_PAGES.has(rel) && user.role !== 'admin') return redirect(res, '/');
  }

  if (!serveStaticFile(req, res, PUBLIC_DIR, rel)) {
    sendJson(res, 404, { error: 'Nie znaleziono strony' });
  }
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      handlePage(req, res, url);
    }
  } catch (err) {
    if (err instanceof HttpError) {
      if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      else res.end();
      return;
    }
    console.error('[worganizer] błąd obsługi żądania:', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Wewnętrzny błąd serwera' });
    else res.end();
  }
}

module.exports = { handleRequest };
