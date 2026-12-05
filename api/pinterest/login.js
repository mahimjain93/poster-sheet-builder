// GET /api/pinterest/login → sends the browser to Pinterest's consent page.
const crypto = require('crypto');
const P = require('../_lib/pinterest');

module.exports = P.handler(async (req, res) => {
  if (!P.isConfigured()) throw P.httpError(500, 'Pinterest import is not set up on this site yet');
  const state = crypto.randomBytes(16).toString('hex');      // checked in the callback to block forged logins
  P.setCookie(res, P.STATE_COOKIE, state, 600);
  P.redirect(res, P.authorizeUrl(req, state));
});
