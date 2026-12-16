/**
 * Small in-memory limiter for the owner sign-in.
 *
 * A wrong password costs the server a scrypt hash and the owner a guessed credential, so
 * attempts are counted per address and per email in a sliding window. Nothing here needs a
 * dependency, which also means it can be tested on its own.
 */

const windows = new Map(); // key -> [timestamps]

/** The address the proxy appended, or the socket's when there is no proxy header. */
export function clientIp(req) {
  const parts = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length) return parts[parts.length - 1];
  return req.ip || (req.socket && req.socket.remoteAddress) || '';
}

/** True once the key has used up its attempts in the window. */
export function tooManyAttempts(key, { limit = 10, windowMs = 15 * 60 * 1000, now = Date.now() } = {}) {
  const list = (windows.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    windows.set(key, list);
    return true;
  }
  list.push(now);
  windows.set(key, list);
  if (windows.size > 5000) {
    for (const [k, times] of windows) {
      if (!times.length || now - times[times.length - 1] > windowMs) windows.delete(k);
    }
  }
  return false;
}

/** A correct password clears the count, so a working owner is never held back. */
export function clearAttempts(key) {
  windows.delete(key);
}

/** Only used by the tests. */
export function resetLimiter() {
  windows.clear();
}
