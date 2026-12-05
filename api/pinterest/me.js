// GET /api/pinterest/me → is this visitor connected, and as whom?
const P = require('../_lib/pinterest');

module.exports = P.handler(async (req, res) => {
  if (!P.isConfigured()) return P.send(res, 200, { configured: false, connected: false });
  const s = await P.getSession(req, res);
  if (!s) return P.send(res, 200, { configured: true, connected: false });
  try {
    const u = await P.pinterestGet(req, res, '/user_account');
    P.send(res, 200, { configured: true, connected: true, username: u.username || null });
  } catch (e) {
    if (e.status === 401) { P.clearCookie(res, P.SESSION_COOKIE); return P.send(res, 200, { configured: true, connected: false }); }
    throw e;
  }
});
