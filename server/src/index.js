import './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { ready } from './db.js';
import { publicRouter } from './routes/public.js';
import { ownerRouter } from './routes/owner.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const app = express();

// In production this server also serves the built client, so it needs no CORS.
// The Vite dev port is allowed so `npm run dev` works, and ALLOWED_ORIGINS adds more.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true);
    return cb(null, allowedOrigins.includes(origin));
  },
  credentials: false
}));
app.use(express.json({ limit: '32kb' }));

// The tables are created before the first request is answered, once per cold start.
app.use((req, res, next) => {
  ready().then(() => next()).catch(next);
});

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/public', publicRouter);
app.use('/api/owner', ownerRouter);

// Unknown API routes return JSON, not the HTML page.
app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

// In production the built React app is served by this same server,
// so `npm run build` then `npm start` gives you one URL for everything.
const clientDist = path.join(here, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((error, req, res, next) => {
  console.error('[server]', error);
  res.status(500).json({ error: 'server_error' });
});

// On a laptop the app is its own server; a host that runs functions imports the app and
// calls it per request instead.
if (process.env.VERCEL !== '1') {
  const port = Number(process.env.PORT || 4000);
  app.listen(port, () => {
    console.log(`TableTalk API running on http://localhost:${port}`);
  });
}

export default app;
export { app };
