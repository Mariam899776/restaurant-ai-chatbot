import { Router } from 'express';
import { db } from '../db.js';
import { createSession, deleteSession, hashPassword, requireOwner, verifyPassword } from '../auth.js';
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
ownerRouter.post('/login', async (req, res) => {
  const email = readText(req.body?.email, 200).toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!email || !password) return res.status(400).json({ error: 'email_and_password_required' });

  // Ten tries per address and email every fifteen minutes, so the password cannot be
  // guessed and each wrong try cannot keep costing a hash.
  const attemptKey = `${clientIp(req)}|${email}`;
  if (tooManyAttempts(attemptKey)) {
    return res.status(429).json({ error: 'too_many_attempts', message: 'Too many tries. Wait fifteen minutes and try again.' });
  }

  const owner = await db.prepare('SELECT * FROM owners WHERE email = ?').get(email);
  if (!owner || !verifyPassword(password, owner.password_hash)) {
    return res.status(401).json({ error: 'wrong_email_or_password' });
  }
  clearAttempts(attemptKey);

  const restaurant = await getRestaurantById(owner.restaurant_id);
  const token = await createSession(owner.id);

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

// The owner changes their own password here: the current one is verified against the
// stored hash on the server, so a borrowed session alone cannot lock the real owner out.
ownerRouter.post('/change-password', requireOwner, async (req, res) => {
  const current = String(req.body?.current_password ?? '');
  const next = String(req.body?.new_password ?? '');
  if (!current) return res.status(400).json({ error: 'current_password_required' });
  if (next.length < 8 || next.length > 100) {
    return res.status(400).json({ error: 'password_length', message: 'Use at least 8 characters.' });
  }
  const owner = await db.prepare('SELECT * FROM owners WHERE id = ?').get(req.owner.owner_id);
  if (!owner || !verifyPassword(current, owner.password_hash)) {
    return res.status(400).json({ error: 'wrong_password' });
  }
  await db.prepare('UPDATE owners SET password_hash = ? WHERE id = ?').run(hashPassword(next), owner.id);
  // Every other session ends with the old password; this one stays signed in.
  await db.prepare('DELETE FROM sessions WHERE owner_id = ? AND token != ?').run(owner.id, String((req.headers.authorization || '').replace('Bearer ', '').trim()));
  res.json({ ok: true });
});

ownerRouter.post('/logout', requireOwner, async (req, res) => {
  const header = req.headers.authorization || '';
  await deleteSession(header.replace('Bearer ', '').trim());
  res.json({ ok: true });
});

ownerRouter.get('/me', requireOwner, async (req, res) => {
  const restaurant = await getRestaurantById(req.restaurantId);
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

ownerRouter.get('/menu-items', requireOwner, async (req, res) => {
  res.json({ items: await getMenuItems(req.restaurantId) });
});

ownerRouter.post('/menu-items', requireOwner, async (req, res) => {
  const item = readMenuItem(req.body);
  if (item.error) return res.status(400).json({ error: item.error });

  const nextOrder = (
    await db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM menu_items WHERE restaurant_id = ?')
      .get(req.restaurantId)
  ).next;

  const info = await db
    .prepare(
      `INSERT INTO menu_items (restaurant_id, name, description, price, category, available, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(req.restaurantId, item.name, item.description, item.price, item.category, item.available, nextOrder);

  const created = await db.prepare('SELECT * FROM menu_items WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ item: created });
});

ownerRouter.patch('/menu-items/:id', requireOwner, async (req, res) => {
  const existing = await db
    .prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?')
    .get(req.params.id, req.restaurantId);
  if (!existing) return res.status(404).json({ error: 'item_not_found' });

  const item = readMenuItem({ ...existing, ...req.body });
  if (item.error) return res.status(400).json({ error: item.error });

  await db.prepare(
    `UPDATE menu_items SET name = ?, description = ?, price = ?, category = ?, available = ?
      WHERE id = ? AND restaurant_id = ?`,
  ).run(item.name, item.description, item.price, item.category, item.available, existing.id, req.restaurantId);

  res.json({ item: await db.prepare('SELECT * FROM menu_items WHERE id = ?').get(existing.id) });
});

ownerRouter.delete('/menu-items/:id', requireOwner, async (req, res) => {
  const info = await db
    .prepare('DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?')
    .run(req.params.id, req.restaurantId);
  if (!info.changes) return res.status(404).json({ error: 'item_not_found' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- hours

ownerRouter.get('/hours', requireOwner, async (req, res) => {
  res.json({ hours: await getHours(req.restaurantId) });
});

ownerRouter.put('/hours', requireOwner, async (req, res) => {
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

  for (const item of clean) {
    await upsert.run(req.restaurantId, item.weekday, item.opens, item.closes, item.closed);
  }

  res.json({ hours: await getHours(req.restaurantId) });
});

// ---------------------------------------------------------------- FAQ

ownerRouter.get('/faqs', requireOwner, async (req, res) => {
  res.json({ faqs: await getFaqs(req.restaurantId) });
});

ownerRouter.post('/faqs', requireOwner, async (req, res) => {
  const question = readText(req.body?.question, 200);
  const answer = readText(req.body?.answer, 600);
  if (!question || !answer) return res.status(400).json({ error: 'question_and_answer_required' });

  const nextOrder = (
    await db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM faqs WHERE restaurant_id = ?')
      .get(req.restaurantId)
  ).next;

  const info = await db
    .prepare('INSERT INTO faqs (restaurant_id, question, answer, sort_order) VALUES (?, ?, ?, ?)')
    .run(req.restaurantId, question, answer, nextOrder);

  res.status(201).json({ faq: await db.prepare('SELECT * FROM faqs WHERE id = ?').get(info.lastInsertRowid) });
});

ownerRouter.patch('/faqs/:id', requireOwner, async (req, res) => {
  const existing = await db
    .prepare('SELECT * FROM faqs WHERE id = ? AND restaurant_id = ?')
    .get(req.params.id, req.restaurantId);
  if (!existing) return res.status(404).json({ error: 'faq_not_found' });

  const question = readText(req.body?.question ?? existing.question, 200);
  const answer = readText(req.body?.answer ?? existing.answer, 600);
  if (!question || !answer) return res.status(400).json({ error: 'question_and_answer_required' });

  await db.prepare('UPDATE faqs SET question = ?, answer = ? WHERE id = ? AND restaurant_id = ?').run(
    question,
    answer,
    existing.id,
    req.restaurantId,
  );
  res.json({ faq: await db.prepare('SELECT * FROM faqs WHERE id = ?').get(existing.id) });
});

ownerRouter.delete('/faqs/:id', requireOwner, async (req, res) => {
  const info = await db
    .prepare('DELETE FROM faqs WHERE id = ? AND restaurant_id = ?')
    .run(req.params.id, req.restaurantId);
  if (!info.changes) return res.status(404).json({ error: 'faq_not_found' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- insights

/** The questions customers actually asked, grouped after normalisation. */
ownerRouter.get('/questions', requireOwner, async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 50);
  const since = `-${days} days`;

  const questions = await db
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
          AND created_at >= now() - ?::interval
        GROUP BY question_key
        ORDER BY count DESC, last_asked DESC
        LIMIT ?`,
    )
    .all(req.restaurantId, since, limit);

  const asked = (
    await db
      .prepare(
        `SELECT COUNT(*) AS count FROM messages
        WHERE restaurant_id = ? AND role = 'user' AND created_at >= now() - ?::interval`,
      )
      .get(req.restaurantId, since)
  ).count;

  const chats = (
    await db
      .prepare(
        `SELECT COUNT(*) AS count FROM conversations
        WHERE restaurant_id = ? AND started_at >= now() - ?::interval`,
      )
      .get(req.restaurantId, since)
  ).count;

  res.json({ questions, questionsAsked: asked, chats, days });
});

ownerRouter.get('/overview', requireOwner, async (req, res) => {
  const restaurant = await getRestaurantById(req.restaurantId);
  const menu = await getMenuItems(req.restaurantId);
  const faqs = await getFaqs(req.restaurantId);
  const since = '-30 days';

  const chats = (
    await db
      .prepare(
        `SELECT COUNT(*) AS count FROM conversations
        WHERE restaurant_id = ? AND started_at >= now() - ?::interval`,
      )
      .get(req.restaurantId, since)
  ).count;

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
