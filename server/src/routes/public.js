import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db.js';
import { answerQuestion } from '../assistant/index.js';
import { questionKey } from '../text.js';
import { todaySummary } from '../time.js';
import {
  getDefaultRestaurant,
  getFaqs,
  getHours,
  getMenuItems,
  getRecentMessages,
  getRestaurantBySlug,
} from '../store.js';

export const publicRouter = Router();

/** Everything the public chat page needs, in one request. */
async function publicPayload(restaurant) {
  const hours = await getHours(restaurant.id);
  const menu = await getMenuItems(restaurant.id, { onlyAvailable: true });
  const faqs = await getFaqs(restaurant.id);

  return {
    restaurant: {
      slug: restaurant.slug,
      name: restaurant.name,
      tagline: restaurant.tagline,
      address: restaurant.address,
      phone: restaurant.phone,
      currency: restaurant.currency,
    },
    hours: hours.map((row) => ({
      weekday: row.weekday,
      opens: row.opens,
      closes: row.closes,
      closed: Boolean(row.closed),
    })),
    today: todaySummary(hours),
    menu: menu.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      price: item.price,
      category: item.category,
    })),
    faqs: faqs.map((faq) => ({ id: faq.id, question: faq.question, answer: faq.answer })),
  };
}

publicRouter.get('/restaurant', async (req, res, next) => {
  try {
    const restaurant = await getDefaultRestaurant();
    if (!restaurant) return res.status(404).json({ error: 'no_restaurant_yet' });
    res.json(await publicPayload(restaurant));
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/restaurant/:slug', async (req, res, next) => {
  try {
    const restaurant = await getRestaurantBySlug(req.params.slug);
    if (!restaurant) return res.status(404).json({ error: 'restaurant_not_found' });
    res.json(await publicPayload(restaurant));
  } catch (error) {
    next(error);
  }
});

publicRouter.post('/restaurant/:slug/chat', async (req, res, next) => {
  try {
    const restaurant = await getRestaurantBySlug(req.params.slug);
    if (!restaurant) return res.status(404).json({ error: 'restaurant_not_found' });

    const message = String(req.body?.message ?? '').trim();
    if (!message) return res.status(400).json({ error: 'message_required' });
    if (message.length > 500) return res.status(400).json({ error: 'message_too_long' });

    const sessionId = String(req.body?.sessionId ?? '').trim() || crypto.randomUUID();

    // One conversation row per browser session, so the dashboard can count chats.
    await db
      .prepare(
        'INSERT INTO conversations (restaurant_id, session_id) VALUES (?, ?) ON CONFLICT (restaurant_id, session_id) DO NOTHING',
      )
      .run(restaurant.id, sessionId);
    const conversation = await db
      .prepare('SELECT * FROM conversations WHERE restaurant_id = ? AND session_id = ?')
      .get(restaurant.id, sessionId);

    const menu = await getMenuItems(restaurant.id); // includes unavailable items on purpose
    const hours = await getHours(restaurant.id);
    const faqs = await getFaqs(restaurant.id);
    const history = await getRecentMessages(conversation.id, 8);

    const answer = await answerQuestion({
      restaurant,
      menu,
      hours,
      faqs,
      history,
      message,
    });

    const insertMessage = db.prepare(
      `INSERT INTO messages (conversation_id, restaurant_id, role, content, question_key, source)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    await insertMessage.run(conversation.id, restaurant.id, 'user', message, questionKey(message), null);
    await insertMessage.run(conversation.id, restaurant.id, 'assistant', answer.text, null, answer.source);

    res.json({ reply: answer.text, source: answer.source, sessionId });
  } catch (error) {
    next(error);
  }
});
