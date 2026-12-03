'use strict';

const { db } = require('../db');
const { HttpError } = require('../http');
const { toId, requireText, requireColor } = require('../validators');

const SELECT_CATEGORIES = `
  SELECT c.id, c.name, c.color,
         (SELECT COUNT(*) FROM events e WHERE e.category_id = c.id) AS eventCount
  FROM categories c
  ORDER BY c.name COLLATE NOCASE
`;

module.exports = function registerCategoryRoutes(router) {
  router.add('GET', '/api/categories', () => ({
    categories: db.prepare(SELECT_CATEGORIES).all(),
  }));

  router.add('POST', '/api/categories', ({ body }) => {
    const name = requireText(body.name, 'nazwa kategorii', { max: 60 });
    const color = requireColor(body.color);

    if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(name)) {
      throw new HttpError(409, 'Kategoria o takiej nazwie już istnieje');
    }

    const info = db.prepare('INSERT INTO categories (name, color) VALUES (?, ?)').run(name, color);
    return { category: { id: Number(info.lastInsertRowid), name, color, eventCount: 0 } };
  }, { admin: true });

  // usunięcie kategorii; z deleteEvents=1 kasowane są również wydarzenia tej kategorii,
  // bez tego wydarzenia zostają w kalendarzu bez kategorii
  router.add('DELETE', '/api/categories/:id', ({ params, query }) => {
    const id = toId(params.id, 'kategoria');
    const category = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(id);
    if (!category) throw new HttpError(404, 'Nie znaleziono kategorii');

    const flag = query.get('deleteEvents');
    const deleteEvents = flag === '1' || flag === 'true';

    let deletedEvents = 0;
    db.exec('BEGIN');
    try {
      if (deleteEvents) {
        deletedEvents = Number(db.prepare('DELETE FROM events WHERE category_id = ?').run(id).changes);
      }
      db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return { ok: true, name: category.name, deletedEvents };
  }, { admin: true });
};
