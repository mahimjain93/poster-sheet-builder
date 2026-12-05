// GET /api/pinterest/pins?board=ID&bookmark=… → pins on one board, 100 at a time.
const P = require('../_lib/pinterest');

module.exports = P.handler(async (req, res) => {
  const q = P.query(req), board = q.get('board') || '', bm = q.get('bookmark');
  if (!/^\d{1,30}$/.test(board)) throw P.httpError(400, 'Invalid board id');
  const p = new URLSearchParams({ page_size: '100' });
  if (bm) p.set('bookmark', bm);
  const j = await P.pinterestGet(req, res, `/boards/${board}/pins?${p}`);
  P.send(res, 200, { items: (j.items || []).map(P.pinInfo).filter(x => x.url), bookmark: j.bookmark || null });
});
