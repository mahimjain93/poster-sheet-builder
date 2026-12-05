// GET /api/pinterest/image?u=<pinimg url> → passes one Pinterest image through to the page.
// Only used when the browser can't load the image directly. Only Pinterest's image host is allowed,
// and only for a connected visitor, so this can't be used as an open proxy. Nothing is stored.
const P = require('../_lib/pinterest');
const MAX = 4.3 * 1024 * 1024; // Vercel functions can return at most ~4.5 MB

module.exports = P.handler(async (req, res) => {
  const raw = P.query(req).get('u') || '';
  let u;
  try { u = new URL(raw); } catch (_) { throw P.httpError(400, 'Invalid image address'); }
  if (u.protocol !== 'https:' || !(u.hostname === 'i.pinimg.com' || u.hostname.endsWith('.pinimg.com'))) throw P.httpError(400, 'Only Pinterest images can be fetched');
  if (!(await P.getSession(req, res))) throw P.httpError(401, 'Not connected to Pinterest');
  const r = await fetch(u.toString());
  if (!r.ok) throw P.httpError(502, `Pinterest image could not be fetched (${r.status})`);
  const type = r.headers.get('content-type') || 'image/jpeg';
  if (!type.startsWith('image/')) throw P.httpError(502, 'That address is not an image');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX) throw P.httpError(413, 'Image too large to pass through');
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.end(buf);
});
