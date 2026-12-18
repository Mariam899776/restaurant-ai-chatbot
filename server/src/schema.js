/**
 * Database schema for Postgres.
 *
 * Every row that belongs to a restaurant carries restaurant_id, so the same
 * database can hold more than one restaurant later without a redesign.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS restaurants (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  tagline     TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  currency    TEXT NOT NULL DEFAULT 'EGP',
  created_at  TEXT NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS owners (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  owner_id    INTEGER NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  price          REAL NOT NULL DEFAULT 0,
  category       TEXT NOT NULL DEFAULT 'Menu',
  available      INTEGER NOT NULL DEFAULT 1,
  sort_order     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS opening_hours (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  weekday        INTEGER NOT NULL,           -- 0 = Sunday ... 6 = Saturday
  opens          TEXT NOT NULL DEFAULT '09:00',
  closes         TEXT NOT NULL DEFAULT '22:00',
  closed         INTEGER NOT NULL DEFAULT 0,
  UNIQUE (restaurant_id, weekday)
);

CREATE TABLE IF NOT EXISTS faqs (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  question       TEXT NOT NULL,
  answer         TEXT NOT NULL,
  sort_order     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conversations (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id  INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  session_id     TEXT NOT NULL,
  started_at     TEXT NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, session_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  restaurant_id    INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content          TEXT NOT NULL,
  question_key     TEXT,                      -- normalised customer question, for the "top questions" view
  source           TEXT,                      -- 'llm' or 'fallback'
  created_at       TEXT NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_restaurant_time ON messages (restaurant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_question_key    ON messages (restaurant_id, question_key);
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant    ON menu_items (restaurant_id, sort_order);
`;
