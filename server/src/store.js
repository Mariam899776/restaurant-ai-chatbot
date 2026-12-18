import { db } from './db.js';

/** The demo restaurant shown on the public page. */
export async function getDefaultRestaurant() {
  return (await db.prepare('SELECT * FROM restaurants ORDER BY id LIMIT 1').get()) || null;
}

export async function getRestaurantBySlug(slug) {
  return (await db.prepare('SELECT * FROM restaurants WHERE slug = ?').get(String(slug || ''))) || null;
}

export async function getRestaurantById(id) {
  return (await db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id)) || null;
}

export async function getMenuItems(restaurantId, { onlyAvailable = false } = {}) {
  const sql = onlyAvailable
    ? 'SELECT * FROM menu_items WHERE restaurant_id = ? AND available = 1 ORDER BY sort_order, id'
    : 'SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY sort_order, id';
  return db.prepare(sql).all(restaurantId);
}

export async function getHours(restaurantId) {
  return db.prepare('SELECT * FROM opening_hours WHERE restaurant_id = ? ORDER BY weekday').all(restaurantId);
}

export async function getFaqs(restaurantId) {
  return db.prepare('SELECT * FROM faqs WHERE restaurant_id = ? ORDER BY sort_order, id').all(restaurantId);
}

/** Last few turns of a chat session, oldest first, for LLM context. */
export async function getRecentMessages(conversationId, limit = 8) {
  const rows = await db
    .prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?')
    .all(conversationId, limit);
  return rows.reverse();
}
