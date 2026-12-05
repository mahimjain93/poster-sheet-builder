// GET /api/pinterest/callback?code=…&state=… → Pinterest sends the browser here after "Allow".
const P = require('../_lib/pinterest');

module.exports = async (req, res) => {
  const q = P.query(req);
  const back = (status) => P.redirect(res, `/?pinterest=${status}`);
  try {
    if (q.get('error')) return back('denied');
    const code = q.get('code'), state = q.get('state');
    const expected = P.readCookies(req)[P.STATE_COOKIE];
    P.clearCookie(res, P.STATE_COOKIE);
    if (!code || !state || !expected || state !== expected) return back('failed');
    const tokens = await P.tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: P.redirectUri(req) });
    P.saveSession(res, P.sessionFromTokens(tokens));
    return back('connected');
  } catch (_) {
    return back('failed');
  }
};
