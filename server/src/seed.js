import crypto from 'node:crypto';
import './env.js';
import { db, ready } from './db.js';
import { hashPassword } from './auth.js';
import { questionKey } from './text.js';

/**
 * Demo data for Café Noor.
 * Running `npm run seed` again wipes this restaurant and rebuilds it.
 */

const SLUG = 'cafe-noor';
const OWNER_EMAIL = process.env.OWNER_EMAIL || 'owner@cafenoor.test';
// A fresh deployment gets a password nobody else knows: OWNER_PASSWORD if it is set,
// otherwise a random one printed once to the server log. Nothing is baked into the code.
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || crypto.randomBytes(12).toString('base64url');

const MENU = [
  { name: 'Flat White', price: 55, category: 'Coffee', description: 'Double espresso with steamed milk.' },
  { name: 'Spanish Latte', price: 65, category: 'Coffee', description: 'Espresso, milk and sweetened condensed milk.' },
  { name: 'Turkish Coffee', price: 35, category: 'Coffee', description: 'Ground coffee brewed in a copper pot, served with water.' },
  { name: 'Iced Americano', price: 45, category: 'Cold Drinks', description: 'Espresso poured over ice and cold water.' },
  { name: 'Mango Smoothie', price: 60, category: 'Cold Drinks', description: 'Fresh mango blended with yoghurt and ice. Seasonal.' },
  { name: 'Shakshuka', price: 95, category: 'Breakfast', description: 'Eggs poached in spiced tomato and pepper sauce, served with baladi bread.' },
  { name: 'Feteer Meshaltet with Honey', price: 80, category: 'Breakfast', description: 'Layered pastry with honey and old cheese on the side. Vegetarian.' },
  { name: 'Halloumi Sandwich', price: 70, category: 'Breakfast', description: 'Grilled halloumi, tomato and zaatar in a toasted bun. Vegetarian.' },
  { name: 'Basbousa Cheesecake', price: 75, category: 'Sweets', description: 'Baked cheesecake with semolina and coconut, soaked in syrup. Vegetarian.' },
  { name: 'Om Ali', price: 70, category: 'Sweets', description: 'Warm pastry pudding with milk, nuts and raisins. Vegetarian.' },
  { name: 'Butter Croissant', price: 40, category: 'Sweets', description: 'Baked in-house every morning. Vegetarian.' },
];

// 0 = Sunday ... 6 = Saturday. The café opens late on Friday.
const HOURS = [
  { weekday: 0, opens: '08:00', closes: '23:00', closed: 0 },
  { weekday: 1, opens: '08:00', closes: '23:00', closed: 0 },
  { weekday: 2, opens: '08:00', closes: '23:00', closed: 0 },
  { weekday: 3, opens: '08:00', closes: '23:00', closed: 0 },
  { weekday: 4, opens: '08:00', closes: '23:00', closed: 0 },
  { weekday: 5, opens: '13:00', closes: '23:00', closed: 0 },
  { weekday: 6, opens: '08:00', closes: '23:00', closed: 0 },
];

const FAQS = [
  { question: 'Do you have Wi-Fi?', answer: 'Yes, free Wi-Fi for customers. Ask the team for the password.' },
  { question: 'فيه واي فاي؟', answer: 'أيوه، فيه واي فاي مجاني للعملاء. اطلب الباسورد من الفريق.' },
  { question: 'Do you deliver?', answer: 'Yes, we deliver inside Zagazig with our own drivers. Call us to place an order.' },
  { question: 'بتوصلوا؟', answer: 'أيوه بنوصل جوه الزقازيق بالدليفري بتاعنا. كلمنا تعمل طلب.' },
  { question: 'Can I work from the café?', answer: 'Yes. There are plug points along the back wall and the Wi-Fi is free. We only ask that laptops go away on Friday evenings.' },
  { question: 'Do you have vegetarian options?', answer: 'Yes. The Halloumi Sandwich, the Feteer with honey and all three desserts are vegetarian.' },
  { question: 'عندكم أكل نباتي؟', answer: 'أيوه، ساندوتش الحلومي والفطير بالعسل والحلويات كلها نباتي.' },
  { question: 'Do you take reservations?', answer: 'We hold tables by phone for groups of four or more. Call us at least a day ahead.' },
  { question: 'Is there parking nearby?', answer: 'There is street parking on Ahmed Orabi Street and a paid garage two minutes away.' },
  { question: 'Do you have kids seats?', answer: 'Yes, we have two high chairs. Ask when you arrive and we will set one up.' },
];

const SAMPLE_CHATS = [
  { hoursAgo: 26, question: 'are you open now', reply: "Yes, we're open now. Today's hours are 08:00 to 23:00." },
  { hoursAgo: 22, question: 'how much is the flat white', reply: 'Flat White is 55 EGP. Double espresso with steamed milk.' },
  { hoursAgo: 20, question: 'do you have vegetarian options', reply: 'Yes, these fit: Halloumi Sandwich (70 EGP), Feteer Meshaltet with Honey (80 EGP), Basbousa Cheesecake (75 EGP), Om Ali (70 EGP), Butter Croissant (40 EGP).' },
  { hoursAgo: 8, question: 'are you open now', reply: "Yes, we're open now. Today's hours are 08:00 to 23:00." },
  { hoursAgo: 6, question: 'do you have wifi', reply: 'Yes, free Wi-Fi for customers. Ask the team for the password.' },
  { hoursAgo: 5, question: 'where are you', reply: "We're at 12 Ahmed Orabi Street, Zagazig." },
  { hoursAgo: 3, question: 'بتوصلوا؟', reply: 'أيوه بنوصل جوه الزقازيق بالدليفري بتاعنا. كلمنا تعمل طلب.' },
  { hoursAgo: 2, question: 'what is on the menu', reply: 'Coffee: Flat White (55 EGP), Spanish Latte (65 EGP), Turkish Coffee (35 EGP)' },
];

function timestamp(hoursAgo) {
  const date = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

async function seed() {
  await ready();
  // Deleting the restaurant cascades to its owners, menu, hours, FAQ,
  // conversations and messages, so this is a clean reset every time.
  await db.prepare('DELETE FROM restaurants WHERE slug = ?').run(SLUG);

  const restaurantId = (
    await db
      .prepare(
        `INSERT INTO restaurants (slug, name, tagline, address, phone, currency)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .run(
        SLUG,
        'Café Noor',
        'Specialty coffee, slow breakfasts and homemade basbousa in the heart of Zagazig.',
        '12 Ahmed Orabi Street, Zagazig',
        '+20 100 123 4567',
        'EGP',
      )
  ).lastInsertRowid;

  await db.prepare('INSERT INTO owners (restaurant_id, email, password_hash) VALUES (?, ?, ?)').run(
    restaurantId,
    OWNER_EMAIL,
    hashPassword(OWNER_PASSWORD),
  );

  const insertItem = db.prepare(
    `INSERT INTO menu_items (restaurant_id, name, description, price, category, available, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const [index, item] of MENU.entries()) {
    await insertItem.run(restaurantId, item.name, item.description, item.price, item.category, 1, index + 1);
  }

  const insertHours = db.prepare(
    `INSERT INTO opening_hours (restaurant_id, weekday, opens, closes, closed) VALUES (?, ?, ?, ?, ?)`,
  );
  for (const row of HOURS) {
    await insertHours.run(restaurantId, row.weekday, row.opens, row.closes, row.closed);
  }

  const insertFaq = db.prepare(
    'INSERT INTO faqs (restaurant_id, question, answer, sort_order) VALUES (?, ?, ?, ?)',
  );
  for (const [index, faq] of FAQS.entries()) {
    await insertFaq.run(restaurantId, faq.question, faq.answer, index + 1);
  }

  // A handful of past conversations, so the dashboard's "top questions"
  // view has something to show before the first real visitor arrives.
  const insertConversation = db.prepare(
    'INSERT INTO conversations (restaurant_id, session_id, started_at) VALUES (?, ?, ?) RETURNING id',
  );
  const insertMessage = db.prepare(
    `INSERT INTO messages (conversation_id, restaurant_id, role, content, question_key, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const [index, chat] of SAMPLE_CHATS.entries()) {
    const startedAt = timestamp(chat.hoursAgo);
    const conversationId = (
      await insertConversation.run(restaurantId, `demo-session-${index + 1}`, startedAt)
    ).lastInsertRowid;

    await insertMessage.run(conversationId, restaurantId, 'user', chat.question, questionKey(chat.question), null, startedAt);
    await insertMessage.run(conversationId, restaurantId, 'assistant', chat.reply, null, 'fallback', startedAt);
  }

  console.log('Seeded Café Noor (restaurant id %d).', restaurantId);
  if (process.env.OWNER_PASSWORD) {
    console.log(`  Owner login:  ${OWNER_EMAIL} (password from OWNER_PASSWORD)`);
  } else {
    console.log(`  Owner login:  ${OWNER_EMAIL} / ${OWNER_PASSWORD}`);
    console.log('  This password is printed once and stored only as a hash. Change it after signing in.');
  }
  console.log(`  Menu items:   ${MENU.length}`);
  console.log(`  FAQ entries:  ${FAQS.length}`);
  console.log(`  Sample chats: ${SAMPLE_CHATS.length}`);
  return restaurantId;
}

export { seed };

seed().then(() => process.exit(0)).catch((error) => {
  console.error('[seed]', error.message);
  process.exit(1);
});
