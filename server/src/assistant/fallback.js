import { formatPrice, hasArabic, normalize } from '../text.js';
import { hoursForDay, todaySummary, WEEKDAYS, WEEKDAYS_AR } from '../time.js';

/**
 * The keyword engine.
 *
 * It answers from the same menu, hours and FAQ rows the LLM would see, using
 * simple word matching. It runs when no API key is configured, and as a safety
 * net when the LLM call fails, so the chat always answers something sensible.
 */

// Words that carry no meaning for matching. Without them a question about the opening
// hours would match any sentence containing "the" or "open".
const STOPWORDS = new Set([
  'the', 'and', 'with', 'for', 'our', 'you', 'your', 'have', 'has', 'are', 'was',
  'does', 'did', 'can', 'what', 'how', 'much', 'any', 'all', 'from', 'this', 'that',
  'there', 'they', 'them', 'please', 'some', 'about', 'offer', 'served', 'serve',
  'made', 'without', 'today', 'now', 'good', 'morning', 'evening', 'hello', 'hey',
  'من', 'في', 'على', 'عن', 'هل', 'عندكم', 'عندك', 'ايه', 'إيه', 'ده', 'دي', 'هو',
  'هي', 'انا', 'انت', 'بكام', 'كام', 'ال', 'و',
]);

const KEYWORDS = {
  greeting: ['hi', 'hello', 'hey', 'good morning', 'good evening', 'good afternoon',
    'مرحبا', 'اهلا', 'السلام عليكم', 'هاي', 'صباح الخير', 'مساء الخير'],
  hours: ['open', 'opens', 'opening', 'close', 'closes', 'closing', 'hours', 'time',
    'times', 'امتى', 'متى', 'مفتوح', 'مفتوحين', 'مقفول', 'مقفولين', 'ساعات',
    'مواعيد', 'تفتحوا', 'تفتحو', 'تقفلوا', 'تقفلو', 'بتفتحوا', 'بتقفلوا'],
  menu: ['menu', 'food', 'eat', 'dish', 'dishes', 'serve', 'serving', 'offer',
    'options', 'drinks', 'coffee', 'breakfast', 'dessert', 'منيو', 'قائمة',
    'الاكل', 'اطعمة', 'أطباق', 'بتقدموا', 'بتقدمو', 'الوجبات', 'مشروبات', 'فطار'],
  price: ['price', 'prices', 'cost', 'expensive', 'cheap', 'سعر', 'اسعار', 'بكام',
    'بكم', 'غالي', 'رخيص'],
  location: ['where', 'address', 'location', 'located', 'directions', 'فين',
    'عنوان', 'مكان', 'مكانكم', 'موقع', 'موقعكم'],
  reservation: ['book', 'booking', 'reserve', 'reservation', 'table', 'حجز',
    'احجز', 'طربيزة', 'ترابيزة', 'حجوزات'],
  delivery: ['delivery', 'deliver', 'takeaway', 'take away', 'pickup', 'دليفري',
    'توصيل', 'توصيلكم', 'سفري', 'تيك اواي'],
  dietary: ['vegetarian', 'vegan', 'gluten', 'spicy', 'halal', 'healthy', 'نباتي',
    'نباتية', 'حلال', 'حراق', 'حار', 'صحي', 'جلوتين'],
  thanks: ['thanks', 'thank you', 'شكرا', 'متشكر', 'متشكرة'],
  bye: ['bye', 'goodbye', 'see you', 'سلام', 'مع السلامة', 'باي'],
};

const DIETARY_TERMS = {
  vegetarian: ['vegetarian', 'veggie', 'نباتي'],
  vegan: ['vegan', 'نباتي صرف'],
  gluten: ['gluten', 'جلوتين'],
  spicy: ['spicy', 'chilli', 'chili', 'harissa', 'حراق', 'حار'],
  halal: ['halal', 'حلال'],
};

const DAY_WORDS = {
  0: ['sunday', 'الاحد'],
  1: ['monday', 'الاثنين', 'الاتنين'],
  2: ['tuesday', 'الثلاثاء', 'التلات'],
  3: ['wednesday', 'الاربعاء', 'الاربع'],
  4: ['thursday', 'الخميس'],
  5: ['friday', 'الجمعة', 'الجمعه'],
  6: ['saturday', 'السبت'],
};

function tokenize(text) {
  return new Set(normalize(text).split(' ').filter(Boolean));
}

function includesWord(normalized, tokens, word) {
  // Arabic words and phrases are matched inside the string, because Arabic
  // attaches prefixes and suffixes to the word. English words match exactly.
  if (word.includes(' ') || hasArabic(word)) return normalized.includes(word);
  return tokens.has(word);
}

function matchesAny(normalized, tokens, words) {
  return words.some((word) => includesWord(normalized, tokens, word));
}

function findDay(normalized, tokens) {
  for (const [day, words] of Object.entries(DAY_WORDS)) {
    if (matchesAny(normalized, tokens, words)) return Number(day);
  }
  return null;
}

function nextOpenDay(hours, fromWeekday) {
  for (let step = 1; step <= 7; step += 1) {
    const weekday = (fromWeekday + step) % 7;
    const row = hoursForDay(hours, weekday);
    if (row && !row.closed) return { weekday, row, daysAhead: step };
  }
  return null;
}

function findMenuItem(menu, normalized, tokens) {
  let best = null;
  for (const item of menu) {
    const words = normalize(item.name)
      .split(' ')
      .filter((word) => word.length > 2 && !STOPWORDS.has(word));
    if (!words.length) continue;
    const matched = words.filter((word) => tokens.has(word) || normalized.includes(word));
    if (!matched.length) continue;
    const score = matched.length / words.length;
    if (score >= 0.5 && (!best || score > best.score)) best = { item, score };
  }
  return best ? best.item : null;
}

function findFaq(faqs, normalized, tokens) {
  let best = null;
  for (const faq of faqs) {
    const words = normalize(faq.question)
      .split(' ')
      .filter((word) => word.length > 2 && !STOPWORDS.has(word));
    const matched = words.filter((word) => tokens.has(word) || normalized.includes(word));
    const score = words.length ? matched.length / words.length : 0;
    if (matched.length > 0 && score >= 0.5 && (!best || score > best.score)) {
      best = { faq, score };
    }
  }
  return best ? best.faq : null;
}

export function answerWithKeywords({ restaurant, menu, hours, faqs, message, language }) {
  const lang = language === 'ar' ? 'ar' : 'en';
  const say = (en, ar) => (lang === 'ar' ? ar : en);
  const normalized = normalize(message);
  const tokens = tokenize(message);
  const has = (group) => matchesAny(normalized, tokens, KEYWORDS[group]);
  const currency = restaurant.currency || 'EGP';
  const available = menu.filter((item) => item.available);

  // 1. Opening hours, including a question about a specific day.
  if (has('hours')) {
    const summary = todaySummary(hours);
    const askedDay = findDay(normalized, tokens);

    if (askedDay !== null) {
      const row = hoursForDay(hours, askedDay);
      const dayName = lang === 'ar' ? WEEKDAYS_AR[askedDay] : WEEKDAYS[askedDay];
      if (!row || row.closed) {
        return say(`We're closed on ${dayName}.`, `إحنا مقفولين يوم ${dayName}.`);
      }
      return say(
        `On ${dayName} we're open from ${row.opens} to ${row.closes}.`,
        `يوم ${dayName} بنكون فاتحين من ${row.opens} لـ${row.closes}.`,
      );
    }

    if (summary.closed) {
      const next = nextOpenDay(hours, summary.weekday);
      const dayName = lang === 'ar' ? WEEKDAYS_AR[summary.weekday] : WEEKDAYS[summary.dayName];
      if (!next) {
        return say(
          `We're closed today, and our hours aren't set yet. Call us on ${restaurant.phone || 'our number'}.`,
          `إحنا مقفولين النهاردة والمواعيد لسه مش متسجلة. كلمنا على ${restaurant.phone || 'رقمنا'}.`,
        );
      }
      const nextName = lang === 'ar' ? WEEKDAYS_AR[next.weekday] : WEEKDAYS[next.weekday];
      return say(
        `We're closed today (${summary.dayName}). We open again on ${nextName} at ${next.row.opens}.`,
        `النهاردة ${dayName} وإحنا مقفولين. بنفتح تاني يوم ${nextName} الساعة ${next.row.opens}.`,
      );
    }

    if (summary.openNow) {
      return say(
        `Yes, we're open now. Today's hours are ${summary.opens} to ${summary.closes}.`,
        `أيوه فاتحين دلوقتي. مواعيد النهاردة من ${summary.opens} لـ${summary.closes}.`,
      );
    }

    return say(
      `We're closed at the moment. Today we're open ${summary.opens} to ${summary.closes}.`,
      `إحنا مقفولين دلوقتي. النهاردة بنكون فاتحين من ${summary.opens} لـ${summary.closes}.`,
    );
  }

  // 2. A specific dish, so "how much is the flat white" gets the price.
  const item = findMenuItem(menu, normalized, tokens);
  if (item) {
    if (!item.available) {
      return say(
        `Sorry, ${item.name} isn't available today.`,
        `معلش، ${item.name} مش متاح النهاردة.`,
      );
    }
    const price = `${formatPrice(item.price)} ${currency}`;
    const description = item.description ? ` ${item.description}` : '';
    return say(`${item.name} is ${price}.${description}`, `${item.name} بـ${price}. ${item.description}`.trim());
  }

  // 3. Vegetarian, vegan, gluten free, spicy, halal.
  if (has('dietary')) {
    const asked = Object.keys(DIETARY_TERMS).find((key) =>
      matchesAny(normalized, tokens, DIETARY_TERMS[key]),
    );
    const terms = asked ? DIETARY_TERMS[asked] : [];
    const matches = available.filter((dish) => {
      const haystack = normalize(`${dish.name} ${dish.description}`);
      return terms.some((term) => haystack.includes(normalize(term)));
    });

    if (matches.length) {
      const list = matches.map((dish) => `${dish.name} (${formatPrice(dish.price)} ${currency})`).join(', ');
      return say(
        `Yes, these fit: ${list}.`,
        `أيوه، دول يناسبوك: ${list}.`,
      );
    }
    return say(
      `Nothing on the menu is marked that way right now. Ask the team and they'll check for you.`,
      `مفيش حاجة في المنيو متسجلة كده دلوقتي. اسأل الفريق وهيتأكدوا لك.`,
    );
  }

  // 4. One of the owner's own FAQ entries.
  const faq = findFaq(faqs, normalized, tokens);
  if (faq) return faq.answer;

  // 5. The whole menu.
  if (has('menu')) {
    if (!available.length) {
      return say(
        `Our menu isn't online yet. Call us on ${restaurant.phone || 'our number'} and we'll help.`,
        `المنيو لسه مش متسجل عندنا. كلمنا على ${restaurant.phone || 'رقمنا'} وهنساعدك.`,
      );
    }
    const groups = new Map();
    for (const dish of available) {
      const category = dish.category || 'Menu';
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(`${dish.name} (${formatPrice(dish.price)} ${currency})`);
    }
    const lines = [...groups.entries()].map(([category, dishes]) => `${category}: ${dishes.join(', ')}`);
    return say(`Here's our menu:\n${lines.join('\n')}`, `ده المنيو بتاعنا:\n${lines.join('\n')}`);
  }

  // 6. General prices.
  if (has('price') && available.length) {
    const prices = available.map((dish) => Number(dish.price));
    const min = formatPrice(Math.min(...prices));
    const max = formatPrice(Math.max(...prices));
    return say(
      `Our prices run from ${min} to ${max} ${currency}. Ask me about any dish and I'll give you its price.`,
      `أسعارنا من ${min} لـ${max} ${currency}. اسألني عن أي طبق وأقولك سعره.`,
    );
  }

  // 7. Where we are.
  if (has('location')) {
    if (!restaurant.address) {
      return say('Our address is not listed yet. Give us a call and we will guide you.', 'العنوان لسه مش متسجل. كلمنا ونوصلك.');
    }
    return say(`We're at ${restaurant.address}.`, `إحنا في ${restaurant.address}.`);
  }

  // 8. Booking a table.
  if (has('reservation')) {
    if (!restaurant.phone) {
      return say('Bookings are not set up in this chat yet. Ask the team when you visit.', 'الحجز مش متاح من الشات لسه. اسأل الفريق لما تيجي.');
    }
    return say(
      `We don't take bookings in this chat. Call us on ${restaurant.phone} and we'll hold a table for you.`,
      `الحجز مش من هنا. كلمنا على ${restaurant.phone} ونحجزلك ترابيزة.`,
    );
  }

  // 9. Delivery and takeaway.
  if (has('delivery')) {
    return say(
      restaurant.phone
        ? `For delivery or takeaway, call us on ${restaurant.phone} and we'll take your order.`
        : 'For delivery or takeaway, ask the team when you visit.',
      restaurant.phone
        ? `للتوصيل أو الطلبات الخارجية كلمنا على ${restaurant.phone} وهناخد طلبك.`
        : 'للتوصيل أو الطلبات الخارجية اسأل الفريق لما تيجي.',
    );
  }

  if (has('thanks')) {
    return say("You're welcome. Anything else I can help with?", 'العفو. في حاجة تانية أقدر أساعدك فيها؟');
  }

  if (has('bye')) {
    return say('See you soon.', 'نشوفك قريب.');
  }

  if (has('greeting')) {
    return say(
      `Hi. Welcome to ${restaurant.name}. Ask me about the menu, prices or opening hours.`,
      `أهلاً بيك في ${restaurant.name}. اسألني عن المنيو أو الأسعار أو المواعيد.`,
    );
  }

  // 10. Nothing matched: be honest instead of guessing.
  const phone = restaurant.phone ? say(` You can also call us on ${restaurant.phone}.`, ` وكمان تقدر تكلمنا على ${restaurant.phone}.`) : '';
  return say(
    `I don't have that in our menu, hours or FAQ yet. I can help with the menu, prices, opening hours or how to reach us.${phone}`,
    `مش لاقي الإجابة دي في المنيو أو المواعيد أو الأسئلة الشائعة. أقدر أساعدك في المنيو، الأسعار، المواعيد، أو توصلك بينا.${phone}`,
  );
}
