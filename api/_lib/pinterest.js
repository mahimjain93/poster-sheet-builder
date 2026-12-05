// Shared helpers for the Pinterest import feature (Vercel serverless functions).
// Files and folders starting with "_" inside /api are not exposed as routes.
//
// How it works, in short:
//  - /api/pinterest/login sends the browser to Pinterest's "Allow access?" page.
//  - Pinterest sends the browser back to /api/pinterest/callback with a one-time code.
//  - The callback swaps that code for tokens using the app secret (which never leaves the server)
//    and stores them in an encrypted, httpOnly cookie in the visitor's own browser.
//    Nothing is stored on the server.
//  - Later calls (/boards, /pins, /image) read that cookie, refresh the token when it expires,
//    and call Pinterest on the visitor's behalf.
//
// Environment variables (set in Vercel → Project → Settings → Environment Variables):
//   PINTEREST_CLIENT_ID      the App ID
//   PINTEREST_CLIENT_SECRET  the App secret key
//   SESSION_SECRET           any long random string; encrypts the login cookie
//   PINTEREST_REDIRECT_URI   optional; defaults to https://<this site>/api/pinterest/callback

const crypto = require('crypto');

const AUTH_URL = 'https://www.pinterest.com/oauth/';
const API = 'https://api.pinterest.com/v5';
const SCOPES = 'user_accounts:read,boards:read,boards:read_secret,pins:read';
const SESSION_COOKIE = 'pin_sess';
const STATE_COOKIE = 'pin_state';

function httpError(status, message, extra) {
  return Object.assign(new Error(message), { status }, extra || {});
}

function isConfigured() {
  return !!(process.env.PINTEREST_CLIENT_ID && process.env.PINTEREST_CLIENT_SECRET && process.env.SESSION_SECRET);
}

function env(name) {
  const v = process.env[name];
  if (!v) throw httpError(500, `The server is missing the ${name} setting`);
  return v;
}

// ---------- encrypted cookie ----------
function key() { return crypto.createHash('sha256').update(env('SESSION_SECRET')).digest(); }

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}

function unseal(s) {
  try {
    const b = Buffer.from(s, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch (_) {
    return null; // tampered, wrong key or old format: treat as logged out
  }
}

function readCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (_) {}
    }
  }
  return out;
}

function setCookie(res, name, value, maxAgeSeconds) {
  const cookie = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', `Max-Age=${Math.floor(maxAgeSeconds)}`].join('; ');
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', (prev ? [].concat(prev) : []).concat(cookie));
}

function clearCookie(res, name) { setCookie(res, name, '', 0); }

// ---------- OAuth ----------
function redirectUri(req) {
  if (process.env.PINTEREST_REDIRECT_URI) return process.env.PINTEREST_REDIRECT_URI;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `https://${host}/api/pinterest/callback`;
}

function authorizeUrl(req, state) {
  const q = new URLSearchParams({
    client_id: env('PINTEREST_CLIENT_ID'),
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: SCOPES,
    state,
  });
  return `${AUTH_URL}?${q}`;
}

async function tokenRequest(params) {
  const basic = Buffer.from(`${env('PINTEREST_CLIENT_ID')}:${env('PINTEREST_CLIENT_SECRET')}`).toString('base64');
  const r = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw httpError(r.status === 400 || r.status === 401 ? 401 : 502, j.message || `Pinterest refused the login (${r.status})`, { code: j.code });
  }
  return j;
}

function sessionFromTokens(t, prev) {
  const now = Date.now();
  return {
    at: t.access_token,
    rt: t.refresh_token || (prev && prev.rt) || null,
    exp: now + Math.max(60, (t.expires_in || 2592000) - 120) * 1000,              // refresh 2 min early
    rexp: t.refresh_token_expires_in ? now + t.refresh_token_expires_in * 1000 : (prev && prev.rexp) || now + 365 * 864e5,
  };
}

function saveSession(res, s) {
  const seconds = Math.min(365 * 86400, Math.max(60, (s.rexp - Date.now()) / 1000));
  setCookie(res, SESSION_COOKIE, seal(s), seconds);
}

async function refresh(res, s) {
  if (!s.rt) throw httpError(401, 'Your Pinterest login has expired. Connect again.');
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.rt });
  const ns = sessionFromTokens(t, s);
  saveSession(res, ns);
  return ns;
}

// Returns the visitor's session (refreshing it if needed), or null if not connected.
async function getSession(req, res) {
  const raw = readCookies(req)[SESSION_COOKIE];
  const s = raw && unseal(raw);
  if (!s || !s.at) return null;
  if (Date.now() < s.exp) return s;
  try { return await refresh(res, s); }
  catch (e) { if (e.status === 401) { clearCookie(res, SESSION_COOKIE); return null; } throw e; }
}

// Calls the Pinterest API as the visitor; retries once after a refresh if Pinterest says the token is bad.
async function pinterestGet(req, res, path) {
  let s = await getSession(req, res);
  if (!s) throw httpError(401, 'Not connected to Pinterest');
  const call = () => fetch(API + path, { headers: { Authorization: `Bearer ${s.at}` } });
  let r = await call();
  if (r.status === 401 && s.rt) { s = await refresh(res, s); r = await call(); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const status = r.status === 401 ? 401 : r.status === 403 ? 403 : r.status === 404 ? 404 : r.status === 429 ? 429 : 502;
    throw httpError(status, j.message || `Pinterest error (${r.status})`, { code: j.code });
  }
  return j;
}

// ---------- shaping Pinterest data for the page ----------
// Best image of a pin: "originals" if present, else the widest size available.
function pickImage(images) {
  if (!images) return null;
  if (images.originals && images.originals.url) return { ...images.originals, size: 'originals' };
  let best = null;
  for (const [k, v] of Object.entries(images)) {
    if (v && v.url && (!best || (v.width || 0) > (best.width || 0))) best = { ...v, size: k };
  }
  return best;
}

// The next-best image that isn't the chosen one (used if the full-size file can't be fetched).
function fallbackImage(images, chosen) {
  if (!images || !chosen) return null;
  let best = null;
  for (const [k, v] of Object.entries(images)) {
    if (k === chosen.size || !v || !v.url) continue;
    if (!best || (v.width || 0) > (best.width || 0)) best = { ...v, size: k };
  }
  return best;
}

function pinInfo(p) {
  const m = p.media || {};
  let images = m.images;
  if ((!images || !Object.keys(images).length) && Array.isArray(m.items) && m.items.length) images = m.items[0].images; // carousel: first slide
  const img = pickImage(images) || (m.cover_image_url ? { url: m.cover_image_url, size: 'cover' } : null);
  const fb = fallbackImage(images, img);
  const thumb = (images && ((images['400x300'] && images['400x300'].url) || (images['600x'] && images['600x'].url) || (images['236x'] && images['236x'].url))) || (img && img.url) || null;
  return {
    id: String(p.id),
    title: (p.title || p.description || '').slice(0, 120),
    thumb,
    url: img ? img.url : null,
    width: img && img.width || null,
    height: img && img.height || null,
    size: img ? img.size : null,
    fallback: fb ? fb.url : null,
    type: m.media_type || null,
  };
}

function boardInfo(b) {
  const cover = b.media && (b.media.image_cover_url || (b.media.pin_thumbnail_urls && b.media.pin_thumbnail_urls[0]));
  return { id: String(b.id), name: b.name || 'Untitled board', pins: b.pin_count ?? null, privacy: b.privacy || null, cover: cover || null };
}

// ---------- responses ----------
function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function query(req) { return new URL(req.url, 'http://localhost').searchParams; }

function handler(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) { send(res, e.status || 500, { error: e.message || 'Something went wrong', code: e.code || null }); }
  };
}

module.exports = {
  SESSION_COOKIE, STATE_COOKIE, SCOPES,
  isConfigured, httpError, readCookies, setCookie, clearCookie, seal, unseal,
  authorizeUrl, redirectUri, tokenRequest, sessionFromTokens, saveSession, getSession, pinterestGet,
  pickImage, fallbackImage, pinInfo, boardInfo, send, redirect, query, handler,
};
