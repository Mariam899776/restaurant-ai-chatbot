# TableTalk

An AI assistant for a small restaurant or café.

**Live:** https://restaurant-ai-chatbot-six.vercel.app — the chat page is the front door, and the
owner dashboard is at `/owner/login`. The owner account is created when the database is seeded, and
its password is never written into this repository: set `OWNER_PASSWORD` before seeding, or read the
one-time password the seed prints. You can change it from the Password tab once you are signed in.

Customers open the website, ask "are you open now?", "how much is the flat white?" or "بتوصلوا؟", and
the assistant answers from the restaurant's own menu, opening hours and FAQ. The owner logs into a
dashboard, keeps that data up to date, and sees which questions customers actually ask.

![The public chat page](docs/screenshot-chat.png)

![The owner dashboard](docs/screenshot-dashboard.png)

## What it does

- **Public chat page** for customers, in Arabic or English. Quick question buttons, a live "open now"
  badge, today's hours, address and phone, and a short list of menu items.
- **Answers from your data only.** The assistant reads the menu, hours and FAQ that the owner typed
  in. It never makes up a dish, a price or an opening time, and it says so when it does not know.
- **Works with or without an AI key.** With an API key, answers come from a language model. Without
  one, a small keyword engine answers from the same data, so the demo runs with no signup.
- **Owner sign-in is rate limited**: ten tries per address and email every fifteen minutes, and a correct password clears the count.
- **Owner dashboard**: edit menu items (name, price, description, category, available or not), set
  opening hours for all seven days, write custom FAQ answers, and see the top questions from the last
  30 days with a count for each.
- **Phone and laptop friendly.** Both sides work on a narrow screen: the chat page stacks, the
  dashboard turns its sidebar into a tab bar, and the menu list becomes cards.

## Stack

| Part      | What it uses                                                    |
| --------- | --------------------------------------------------------------- |
| Backend   | Node.js, Express, Postgres (Neon, free tier)                     |
| Frontend  | React 18, Vite, plain CSS                                        |
| Auth      | `scrypt` password hashing and random token sessions, both built into Node |
| AI        | Any OpenAI-compatible chat completions API (OpenAI, Groq, Together, a local model) |

No database server to install. The whole database is one file at `server/data/tabletalk.db`, created
the first time the app starts.

## Run it

You need **Node.js 20 or newer**.

```bash
npm run setup      # install the server and client dependencies
npm run seed       # create the database and fill it with the Café Noor demo data
```

Then start the two parts in two terminals:

```bash
npm run dev:server   # API on http://localhost:4000
npm run dev:client   # site on http://localhost:5173
```

Open <http://localhost:5173>. The owner dashboard is at <http://localhost:5173/owner/login>:

```
email:    owner@cafenoor.test
password: whatever you set as OWNER_PASSWORD, or the one-time password printed by `npm run seed`
```

The seed never ships a fixed password: with `OWNER_PASSWORD` unset it generates a random one and
prints it once, and stores only its scrypt hash.

To run everything from one server instead (the way you would put it on a host):

```bash
npm run build      # builds the React app into client/dist
npm start          # http://localhost:4000 serves the site and the API
```

### The AI key is optional

Copy `server/.env.example` to `server/.env` and fill in a key if you want the language model:

```ini
PORT=4000
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

Leave `OPENAI_API_KEY` empty and the keyword engine answers instead. If the key is set but the API
call fails (no internet, wrong key, rate limit), the app logs a warning and falls back to the keyword
engine, so the chat never goes dead.

`OPENAI_BASE_URL` and `OPENAI_MODEL` let you point at any OpenAI-compatible provider, for example
Groq (`https://api.groq.com/openai/v1`) or a model running on your own machine.

## How an answer is built

1. The server loads the restaurant's menu, opening hours and FAQ from Postgres.
2. `server/src/assistant/context.js` turns those rows into a plain text block.
3. With a key, `llm.js` sends that block with a short system prompt: answer only from this data, never
   invent, keep it short, reply in the customer's language.
4. Without a key, `fallback.js` matches the question against the same data with keyword rules: opening
   hours, a named dish, dietary words, FAQ entries, the whole menu, price range, address, bookings,
   delivery.
5. Every question and answer is stored in the `messages` table. The dashboard groups the questions by
   a cleaned-up key (`questionKey` in `server/src/text.js`), so "What's on the menu?", "what is on the
   menu" and "Whats on the menu" count as one question.

## Project structure

```
tabletalk/
├── package.json            scripts that drive both parts
├── server/
│   ├── src/
│   │   ├── index.js        Express app, mounts the routes, serves the built client
│   │   ├── db.js           opens the database and creates the tables
│   │   ├── schema.js       the SQL schema
│   │   ├── seed.js         the Café Noor demo data
│   │   ├── auth.js         password hashing, sessions, the auth middleware
│   │   ├── store.js        small read helpers used by the routes
│   │   ├── text.js         normalising, price formatting, question keys
│   │   ├── time.js         opening hours and "is it open now"
│   │   ├── routes/public.js  what the chat page calls
│   │   ├── routes/owner.js   login and everything the dashboard edits
│   │   └── assistant/      context.js, llm.js, fallback.js, index.js
└── client/
    └── src/
        ├── pages/          ChatPage, LoginPage, DashboardPage
        ├── components/     MenuEditor, HoursEditor, FaqEditor, TopQuestions, Modal, Brand
        ├── api.js          the fetch wrapper and token storage
        └── styles.css      all styling, with the colour and font tokens at the top
```

## API routes

Public, no login:

| Method | Route                                   | What it does                                        |
| ------ | --------------------------------------- | --------------------------------------------------- |
| GET    | `/api/public/restaurant`                | name, tagline, address, phone, hours, today, menu, FAQ |
| GET    | `/api/public/restaurant/:slug`          | the same for a specific restaurant                  |
| POST   | `/api/public/restaurant/:slug/chat`     | `{ message, sessionId? }` returns `{ reply, source, sessionId }` |

Owner, send `Authorization: Bearer <token>`:

| Method | Route                    | What it does                          |
| ------ | ------------------------ | ------------------------------------- |
| POST   | `/api/owner/login`       | `{ email, password }` returns a token |
| POST   | `/api/owner/logout`      | ends the session                      |
| GET    | `/api/owner/me`          | the signed-in owner and restaurant    |
| GET    | `/api/owner/overview`    | counts for the dashboard              |
| GET    | `/api/owner/menu-items`  | all menu items, including unavailable |
| POST   | `/api/owner/menu-items`  | create an item                        |
| PATCH  | `/api/owner/menu-items/:id` | change any field, including availability |
| DELETE | `/api/owner/menu-items/:id` | delete an item                     |
| GET    | `/api/owner/hours`       | seven rows, one per weekday           |
| PUT    | `/api/owner/hours`       | save all seven rows at once           |
| GET    | `/api/owner/faqs`        | custom answers                        |
| POST   | `/api/owner/faqs`        | add an answer                         |
| PATCH  | `/api/owner/faqs/:id`    | edit an answer                        |
| DELETE | `/api/owner/faqs/:id`    | delete an answer                      |
| GET    | `/api/owner/questions`   | top questions, `?days=30&limit=10`    |

## Database schema

| Table           | Columns                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `restaurants`   | id, slug, name, tagline, address, phone, currency, created_at                                    |
| `owners`        | id, restaurant_id, email, password_hash, created_at                                             |
| `sessions`      | token (primary key), owner_id, expires_at, created_at                                           |
| `menu_items`    | id, restaurant_id, name, description, price, category, available, sort_order                    |
| `opening_hours` | id, restaurant_id, weekday (0 = Sunday), opens, closes, closed, unique per restaurant and weekday |
| `faqs`          | id, restaurant_id, question, answer, sort_order                                                 |
| `conversations` | id, restaurant_id, session_id, started_at                                                       |
| `messages`      | id, conversation_id, restaurant_id, role (user or assistant), content, question_key, source, created_at |

Every table that belongs to a restaurant carries `restaurant_id`, so one database can hold more than
one restaurant later. Deleting a restaurant removes its owners, menu, hours, FAQ, conversations and
messages with it.

## Making it yours

- **Change the demo restaurant.** Edit the `MENU`, `HOURS` and `FAQS` arrays at the top of
  `server/src/seed.js`, then run `npm run seed` again. That command wipes the demo restaurant and
  rebuilds it, so it is safe to repeat.
- **Change the colours and fonts.** The first block of `client/src/styles.css` holds every colour,
  radius and font in CSS variables. The display font is Fraunces, the body font is Inter, both loaded
  from Google Fonts in `client/index.html`.
- **Translate the interface.** Customer chat works in Arabic and English already, because the
  assistant replies in the language of the question. The labels around it ("Send", "Owner login",
  the quick question buttons) are English strings inside the page components, if you want to translate
  them.
- **Add a second restaurant.** The schema already separates data by `restaurant_id`; the public route
  `/api/public/restaurant/:slug` returns one restaurant by slug.

## Limits (this is a demo, not a finished product)

- One restaurant per database in the UI. The data model is ready for more, the pages are not.
- Sessions are stored in the database with a seven day expiry. There is no email verification, no password
  reset and no rate limiting on login. Add those before putting it on the public internet.
- The chat has a 500 character limit per message and no spam protection.
- The keyword engine is intentionally simple word matching. It handles the common questions well and
  says "I don't know" for the rest. The language model path handles unusual phrasing better.

## How it was checked

- Every API route was exercised over HTTP against a fresh database: login and logout, all menu and
  FAQ edits, saving hours, the chat in English and Arabic, the top questions endpoint, and the error
  cases (wrong password, missing token, empty message, too long message).
- The full flow was also driven in a real browser: open the chat, ask a question, read the answer,
  log in, edit the menu, and open the questions tab.
- Both pages were checked at laptop size (1440 wide) and phone size (390 wide).

## Tests

There are no automated tests. The flows were checked by hand: the owner login, editing a menu item and seeing it on the chat side, a question the data answers, and a question it does not know.

## Deployment

The app runs on Vercel as one project with two services: the Express API answers under `/api`
and the built React client serves everything else, both from a free Neon Postgres database.
`vercel.json` at the repository root declares the two services.

The client is a single-page app, so the host rewrites any path that is not a file to
`index.html` and the app's own router decides what to show. That is what makes a direct link to
`/owner` work as well as clicking through from the chat page.

## How this was built

I chose the idea, wrote the requirements and decided what shipped.
An AI assistant wrote a large part of the code with me, including most of the first drafts.
I reviewed every file, ran the app and the tests, and fixed what broke.
When something did not match what I wanted, I changed it or had it redone.
The limits above are things I ran into while testing, not guesses.
