import { Router } from 'express';
import { db } from '../db.js';
import { createSession, deleteSession, requireOwner, verifyPassword } from '../auth.js';
import { getFaqs, getHours, getMenuItems, getRestaurantById } from '../store.js';
import { clearAttempts, clientIp, tooManyAttempts } from '../rate-limit.js';

export const ownerRouter = Router();

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function readText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function readPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > 100000) return null;
  return Math.round(price * 100) / 100;
}

function readBoolean(value, fallback = true) {
  if (value === undefined || value === null) return fallback;
  return value === true || value === 1 || value === '1' || value === 'true';
}

/** Validates one menu item body. Returns { error } or the clean values. */
function readMenuItem(body) {
  const name = readText(body?.name, 120);
  if (!name) return { error: 'name_required' };

  const price = readPrice(body?.price);
  if (price === null) return { error: 'price_invalid' };

  return {
    name,
    description: readText(body?.description, 400),
    price,
    category: readText(body?.category, 60) || 'Menu',
    available: readBoolean(body?.available, true) ? 1 : 0,
  };
}

// ---------------------------------------------------------------- auth

// Owner sign in. The password is checked against a scrypt hash and the answer is a
// session token the client sends back on every owner request.
ownerRouter.post('/login', (req, res) => {
  const email = readText(req.body?.email, 200).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!email || !password) return res.status(400).json({ error: 'email_and_password_required' });

  // Ten tries per address and email every fifteen minutes, so the password cannot be
  // guessed and each wrong try cannot keep costing a hash.
  const attemptKey = `${clientIp(req)}|${email}`;
  if (tooManyAttempts(attemptKey)) {
    return res.status(429).json({ error: 'too_many_attempts', message: 'Too many tries. Wait fifteen minutes and try again.' });
  }

  const owner = db.prepare('SELECT * FROM owners WHERE email = ?').get(email);
  if (!owner || !verifyPassword(password, owner.password_hash)) {
    return res.status(401).json({ error: 'wrong_email_or_password' });
  }
  clearAttempts(attemptKey);

  const restaurant = getRestaurantById(owner.restaurant_id);
  const token = createSession(owner.id);

  res.json({
    token,
    owner: { email: owner.email },
    restaurant: {
      slug: restaurant.slug,
      name: restaurant.name,
      currency: restaurant.currency,
    },
  });
});

ownerRouter.post('/logout', requireOwner, (req, res) => {
  const header = req.headers.authorization || '';
  deleteSession(header.replace('Bearer ', '').trim());
  res.json({ ok: true });
});

ownerRouter.get('/me', requireOwner, (req, res) => {
  const restaurant = getRestaurantById(req.restaurantId);
  res.json({
    owner: { email: req.owner.email },
    restaurant: {
      slug: restaurant.slug,
      name: restaurant.name,
      currency: restaurant.currency,
      address: restaurant.address,
      phone: restaurant.phone,
    },
  });
});

// ---------------------------------------------------------------- menu

ownerRouter.get('/menu-items', requireOwner, (req, res) => {
  res.json({ items: getMenuItems(req.restaurantId) });
});

ownerRouter.post('/menu-items', requireOwner, (req, res) => {
  const item = readMenuItem(req.body);
  if (item.error) return res.status(400).json({ error: item.error });

  const nextOrder =
    db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM menu_items WHERE restaurant_id = ?')
      .get(req.restaurantId).next;

  const info = db
    .prepare(
      `INSERT INTO menu_items (restaurant_id, name, description, price, category, available, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(req.restaurantId, item.name, item.description, item.price, item.category, item.available, nextOrder);

  const created = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ item: created });
});

ownerRouter.patch('/menu-items/:id', requireOwner, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?')
    .get(req.params.id, req.restaurantId);
  if (!existing) return res.status(404).json({ error: 'item_not_found' });

  const item = readMenuItem({ ...existing, ...req.body });
  if (item.error) return res.status(400).json({ error: item.error });

  db.prepare(
    `UPDATE menu_items SET name = ?, description = ?, price = ?, category = ?, available = ?
      WHERE id = ? AND restaurant_id = ?`,
  ).run(item.name, item.description, item.price, item.category, item.available, existing.id, req.restaurantId);

  res.json({ item: db.prepare('SELECT * FROM menu_items WHERE id = ?').get(existing.id) });
});

ownerRouter.delete('/menu-items/:id', requireOwner, (req, res) => {
  const info = db
    .prepare('DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?')
    .run(req.params.id, req.restaurantId);
  if (!info.changes) return res.status(404).json({ error: 'item_not_found' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- hours

ownerRouter.get('/hours', requireOwner, (req, res) => {
  res.json({ hours: getHours(req.restaurantId) });
});

ownerRouter.put('/hours', requireOwner, (req, res) => {
  const rows = Array.isArray(req.body?.hours) ? req.body.hours : null;
  if (!rows) return res.status(400).json({ error: 'hours_required' });

  const clean = [];
  for (const row of rows) {
    const weekday = Number(row?.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      return res.status(400).json({ error: 'weekday_invalid' });
    }
    const closed = readBoolean(row?.closed, false) ? 1 : 0;
    const opens = readText(row?.opens, 5);
    const closes = readText(row?.closes, 5);
    if (!closed && (!TIME_PATTERN.test(opens) || !TIME_PATTERN.test(closes))) {
      return res.status(400).json({ error: 'time_invalid' });
    }
    clean.push({
      weekday,
      opens: TIME_PATTERN.test(opens) ? opens : '09:00',
      closes: TIME_PATTERN.test(closes) ? closes : '22:00',
      closed,
    });
  }

  const upsert = db.prepare(
    `INSERT INTO opening_hours (restaurant_id, weekday, opens, closes, closed)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (restaurant_id, weekday)
     DO UPDATE SET opens = excluded.opens, closes = excluded.closes, closed = excluded.closed`,
  );

  const saveAll = db.transaction((items) => {
    for (const item of items) {
      upsert.run(req.restaurantId, item.weekday, item.opens, item.closes, item.closed);
    }
  });
  saveAll(clean);

  res.json({ hours: getHours(req.restaurantId) });
});

// ---------------------------------------------------------------- FAQ

ownerRouter.get('/faqs', requireOwner, (req, res) => {
  res.json({ faqs: getFaqs(req.restaurantId) });
});

ownerRouter.post('/faqs', requireOwner, (req, res) => {
  const question = readText(req.body?.question, 200);
  const answer = readText(req.body?.answer, 600);
  if (!question || !answer) return res.status(400).json({ error: 'question_and_answer_required' });

  const nextOrder =
    db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM faqs WHERE restaurant_id = ?')
      .get(req.restaurantId).next;

  const info = db
    .prepare('INSERT INTO faqs (restaurant_id, question, answer, sort_order) VALUES (?, ?, ?, ?)')
    .run(req.restaurantId, question, answer, nextOrder);

  res.status(201).json({ faq: db.prepare('SELECT * FROM faqs WHERE id = ?').get(info.lastInsertRowid) });
});

ownerRouter.patch('/faqs/:id', requireOwner, (req, res) => {
  const existing = db
    .prepare('SELECT * FROM faqs WHERE id = ? AND restaurant_id = ?')
    .get(req.params.id, req.restaurantId);
  if (!existing) return res.status(404).json({ error: 'faq_not_found' });

  const question = readText(req.body?.question ?? existing.question, 200);
  const answer = readText(req.body?.answer ?? existing.answer, 600);
  if (!question || !answer) return res.status(400).json({ error: 'question_and_answer_required' });

  db.prepare('UPDATE faqs SET question = ?, answer = ? WHERE id = ? AND restaurant_id = ?').run(
    question,
    answer,
    existing.id,
    req.restaurantId,
  );
  res.json({ faq: db.prepare('SELECT * FROM faqs WHERE id = ?').get(existing.id) });
});

ownerRouter.delete('/faqs/:id', requireOwner, (req, res) => {
  const info = db
    .prepare('DELETE FROM faqs WHERE id = ? AND restaurant_id = ?')
    .run(req.params.id, req.restaurantId);
  if (!info.changes) return res.status(404).json({ error: 'faq_not_found' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- insights

/** The questions customers actually asked, grouped after normalisation. */
ownerRouter.get('/questions', requireOwner, (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 50);
  const since = `-${days} days`;

  const questions = db
    .prepare(
      `SELECT question_key AS question,
              COUNT(*) AS count,
              MAX(created_at) AS last_asked,
              (SELECT content FROM messages m2
                WHERE m2.restaurant_id = messages.restaurant_id
                  AND m2.question_key = messages.question_key
                  AND m2.role = 'user'
                ORDER BY m2.id DESC LIMIT 1) AS example
         FROM messages
        WHERE restaurant_id = ? AND role = 'user' AND question_key IS NOT NULL
          AND created_at >= datetime('now', ?)
        GROUP BY question_key
        ORDER BY count DESC, last_asked DESC
        LIMIT ?`,
    )
    .all(req.restaurantId, since, limit);

  const asked = db
    .prepare(
      `SELECT COUNT(*) AS count FROM messages
        WHERE restaurant_id = ? AND role = 'user' AND created_at >= datetime('now', ?)`,
    )
    .get(req.restaurantId, since).count;

  const chats = db
    .prepare(
      `SELECT COUNT(*) AS count FROM conversations
        WHERE restaurant_id = ? AND started_at >= datetime('now', ?)`,
    )
    .get(req.restaurantId, since).count;

  res.json({ questions, questionsAsked: asked, chats, days });
});

ownerRouter.get('/overview', requireOwner, (req, res) => {
  const restaurant = getRestaurantById(req.restaurantId);
  const menu = getMenuItems(req.restaurantId);
  const faqs = getFaqs(req.restaurantId);
  const since = '-30 days';

  const chats = db
    .prepare(
      `SELECT COUNT(*) AS count FROM conversations
        WHERE restaurant_id = ? AND started_at >= datetime('now', ?)`,
    )
    .get(req.restaurantId, since).count;

  res.json({
    restaurant: {
      slug: restaurant.slug,
      name: restaurant.name,
      address: restaurant.address,
      phone: restaurant.phone,
      currency: restaurant.currency,
    },
    counts: {
      menuItems: menu.length,
      availableItems: menu.filter((item) => item.available).length,
      faqs: faqs.length,
      chats30Days: chats,
    },
  });
});
