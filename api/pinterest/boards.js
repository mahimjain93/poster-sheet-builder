// GET /api/pinterest/boards?bookmark=… → the visitor's boards, 100 at a time.
const P = require('../_lib/pinterest');

module.exports = P.handler(async (req, res) => {
  const bm = P.query(req).get('bookmark');
  const q = new URLSearchParams({ page_size: '100' });
  if (bm) q.set('bookmark', bm);
  const j = await P.pinterestGet(req, res, `/boards?${q}`);
  P.send(res, 200, { items: (j.items || []).map(P.boardInfo), bookmark: j.bookmark || null });
});
