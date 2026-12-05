// POST /api/pinterest/logout → forgets the visitor's Pinterest login (deletes the cookie).
const P = require('../_lib/pinterest');

module.exports = P.handler(async (req, res) => {
  P.clearCookie(res, P.SESSION_COOKIE);
  P.send(res, 200, { ok: true });
});
