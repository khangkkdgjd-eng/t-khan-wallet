// T Khan — TikTok Coins (fun simulation) website + wallet
// Coins sirf is website/wallet ke andar dikhte hain. Real TikTok coins nahi,
// real paisa nahi. Doston ke chill/masti ke liye.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 4173;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

const PACKS = [
  { id: 'p70', coins: 70, pkr: 350 },
  { id: 'p350', coins: 350, pkr: 1750, tag: 'Popular' },
  { id: 'p700', coins: 700, pkr: 3500 },
  { id: 'p1400', coins: 1400, pkr: 7000, tag: 'Best value' },
  { id: 'p3500', coins: 3500, pkr: 17500 },
  { id: 'p7000', coins: 7000, pkr: 35000 },
  { id: 'p17500', coins: 17500, pkr: 87500 },
  { id: 'p35000', coins: 35000, pkr: 175000 },
];

function loadDb() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { purchases: [] }; }
}
function saveDb(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendFile(res, file, type) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/' || p === '/index.html') return sendFile(res, path.join(PUBLIC, 'index.html'), 'text/html; charset=utf-8');
  if (p === '/wallet' || p === '/wallet.html') return sendFile(res, path.join(PUBLIC, 'wallet.html'), 'text/html; charset=utf-8');
  if (p === '/api/health') return sendJson(res, 200, { ok: true, app: 't-khan-wallet', simulation: true });
  if (p === '/api/packs') return sendJson(res, 200, { packs: PACKS });

  if (p === '/api/purchase' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      let data;
      try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Galat data' }); }
      const gmail = String(data.gmail || '').trim().toLowerCase();
      const username = String(data.username || '').trim().replace(/^@/, '');
      const pack = PACKS.find(x => x.id === data.packId);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) return sendJson(res, 400, { error: 'Sahi Gmail likho' });
      if (!username) return sendJson(res, 400, { error: 'TikTok username likho' });
      if (!pack) return sendJson(res, 400, { error: 'Pack select karo' });
      const db = loadDb();
      const purchase = {
        id: 'TK' + Date.now().toString(36).toUpperCase(),
        gmail, username, packId: pack.id, coins: pack.coins, pkr: pack.pkr,
        time: new Date().toISOString(),
      };
      db.purchases.push(purchase);
      saveDb(db);
      sendJson(res, 200, { ok: true, purchase });
    });
    return;
  }

  if (p === '/api/wallet') {
    const gmail = String(url.searchParams.get('gmail') || '').trim().toLowerCase();
    if (!gmail) return sendJson(res, 400, { error: 'Gmail likho' });
    const db = loadDb();
    const mine = db.purchases.filter(x => x.gmail === gmail);
    const coins = mine.reduce((s, x) => s + x.coins, 0);
    const pkr = mine.reduce((s, x) => s + x.pkr, 0);
    return sendJson(res, 200, {
      gmail,
      username: mine.length ? mine[mine.length - 1].username : '',
      coins, pkr,
      usd: Math.round((pkr / 280) * 100) / 100,
      transactions: mine.slice().reverse(),
    });
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log('T Khan wallet on http://localhost:' + PORT));
