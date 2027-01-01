// T Khan — TikTok Coins (fun simulation) website + wallet
// Link key sirf TikTok username hai. Gmail option khatam (Khan order 2026-12-29).
// Coins sirf is website/wallet ke andar dikhte hain. Real TikTok coins nahi,
// real paisa nahi. Doston ke chill/masti ke liye.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 4173;
// Persistent disk: Render par DATA_FILE=/data/data.json (mount /data).
// DB_FILE purana naam bhi chalta hai. Bina env ke local data.json.
const DB_FILE = process.env.DATA_FILE || process.env.DB_FILE || path.join(__dirname, 'data.json');
try { fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); } catch (e) { /* saveDb phir koshish karega */ }
const PUBLIC = path.join(__dirname, 'public');

// Khan order 2026-12-29: chhote starting packs hata diye, sirf bade packs.
const PACKS = [
  { id: 'p3500', coins: 3500, pkr: 17500 },
  { id: 'p7000', coins: 7000, pkr: 35000 },
  { id: 'p17500', coins: 17500, pkr: 87500 },
  { id: 'p35000', coins: 35000, pkr: 175000 },
];

// Khan order: wallet coins sirf 5 minute nazar aayen, phir khud reset.
const EXPIRY_MS = Number(process.env.PURCHASE_EXPIRY_MS) || 5 * 60 * 1000;

function loadDb() {
  let db;
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { db = {}; }
  if (!Array.isArray(db.purchases)) db.purchases = [];
  if (!Array.isArray(db.customPacks)) db.customPacks = [];
  // Khan order: sara pack control Owner Panel par. db.packs = sab packs,
  // visible:true wale hi buyer link par nazar aate hain. Pehli dafa bade 4
  // packs visible seed hote hain, purane custom packs bhi visible judte hain.
  if (!Array.isArray(db.packs)) {
    db.packs = PACKS.map(p => ({ ...p, visible: true }))
      .concat(db.customPacks.map(p => ({ ...p, visible: p.visible !== false })));
  }
  // Khan order 2026-12-30: usi price ratio (Rs 0.4/coin, 100k=Rs40k) par
  // neeche packs 10 million tak page bhar do. Ek dafa migration: missing
  // packs visible judte hain, existing duplicate nahi hote. Flag ke baad
  // Owner Panel se hide/edit/delete karne par dobara nahi judenge.
  if (!db.bigPacksV1) {
    const BIG_PACKS = [
      [900000, 360000], [1000000, 400000], [2000000, 800000],
      [3000000, 1200000], [4000000, 1600000], [5000000, 2000000],
      [6000000, 2400000], [7000000, 2800000], [8000000, 3200000],
      [9000000, 3600000], [10000000, 4000000],
    ];
    for (const [coins, pkr] of BIG_PACKS) {
      if (!db.packs.some(p => Number(p.coins) === coins)) {
        db.packs.push({ id: 'bp' + coins, coins, pkr, visible: true, tag: 'My Pack', custom: true });
      }
    }
    db.packs.sort((a, b) => Number(a.coins) - Number(b.coins));
    db.customPacks = db.packs.filter(x => x.custom);
    db.bigPacksV1 = true;
    try { saveDb(db); } catch (e) { /* agli load par phir koshish hogi */ }
  }
  if (!Array.isArray(db.requests)) db.requests = [];
  if (!db.owner || typeof db.owner !== 'object') db.owner = {};
  if (!db.owner.easypaisa) db.owner.easypaisa = { number: '', title: '' };
  if (!db.owner.jazzcash) db.owner.jazzcash = { number: '', title: '' };
  if (!db.owner.upaisa) db.owner.upaisa = { number: '', title: '' };
  return db;
}
function saveDb(db) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
function allPacks(db) { return db.packs; }
function visiblePacks(db) { return db.packs.filter(p => p.visible !== false); }
function cleanPackInput(p) {
  const coins = Math.floor(Number(p && p.coins));
  const pkr = Math.floor(Number(p && p.pkr));
  if (!coins || coins < 1 || coins > 10000000) return null;
  if (!pkr || pkr < 1 || pkr > 10000000) return null;
  return { coins, pkr };
}
function purchaseExpiry(x) {
  if (x.expiresAt) return new Date(x.expiresAt).getTime();
  return new Date(x.time).getTime() + EXPIRY_MS; // purani purchases bhi 5 min rule par
}
// Expired purchases khatam (reset). Custom packs kabhi reset nahi hote.
function pruneExpired(db) {
  const now = Date.now();
  const before = db.purchases.length;
  db.purchases = db.purchases.filter(x => purchaseExpiry(x) > now);
  if (db.purchases.length !== before) saveDb(db);
  return db;
}

// ---- Owner PIN (Khan khud set karta hai, chat mein kabhi nahi) ----
// PIN sirf salted scrypt hash mein save hota hai.
// Session disk par save hai (token ka hash) — deploy/restart par Khan ka
// login khatam nahi hoga, warna khula panel Save par chup chaap fail hota tha
// aur price website par show nahi hoti thi (2026-12-29 wala masla).
function hashPin(pin, salt) { return crypto.scryptSync(String(pin), salt, 64).toString('hex'); }
function pinOk(db, pin) {
  if (!db.owner.pinHash || !db.owner.pinSalt) return false;
  const h = Buffer.from(hashPin(pin, db.owner.pinSalt), 'hex');
  const saved = Buffer.from(db.owner.pinHash, 'hex');
  return h.length === saved.length && crypto.timingSafeEqual(h, saved);
}
function tokenHash(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function newSession() {
  const token = crypto.randomBytes(32).toString('hex');
  const db = loadDb();
  if (!Array.isArray(db.owner.sessions)) db.owner.sessions = [];
  const now = Date.now();
  db.owner.sessions = db.owner.sessions.filter(s => s && s.exp > now).slice(-9);
  db.owner.sessions.push({ hash: tokenHash(token), exp: now + 12 * 60 * 60 * 1000 });
  saveDb(db);
  return token;
}
function ownerAuth(req) {
  const token = String(req.headers['x-owner-token'] || '');
  if (!token) return false;
  const db = loadDb();
  const sessions = Array.isArray(db.owner.sessions) ? db.owner.sessions : [];
  const h = tokenHash(token);
  return sessions.some(s => s && s.hash === h && s.exp > Date.now());
}
function readBody(req, res, limit, cb) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > limit) req.destroy(); });
  req.on('end', () => {
    let data;
    try { data = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { error: 'Galat data' }); }
    cb(data);
  });
}
function cleanAccount(a) {
  const number = String((a && a.number) || '').replace(/[^0-9+]/g, '').slice(0, 16);
  const title = String((a && a.title) || '').trim().slice(0, 60);
  return { number, title };
}
// Khan order 2027-01-01: filhaal sirf UPaisa (Easypaisa + JazzCash kaam
// nahi kar rahe, band). Unke saved number db.owner mein mehfooz rehte hain,
// delete nahi hote — wapas lana ho to yahan easypaisa/jazzcash phir jod do.
function publicAccounts(db) {
  return { upaisa: cleanAccount(db.owner.upaisa) };
}

function normUsername(u) {
  return String(u || '').trim().replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 40);
}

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
// Video ke liye Range support — phone par play/seek sahi chale
function sendVideo(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const range = req.headers.range;
    const m = range && range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= st.size) end = st.size - 1;
      if (start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, {
        'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
        'Content-Length': end - start + 1, 'Cache-Control': 'public, max-age=86400',
      });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
        'Content-Length': st.size, 'Cache-Control': 'public, max-age=86400',
      });
      fs.createReadStream(file).pipe(res);
    }
  });
}

// ---- Public TikTok profile detail (no login, no bypass, no fake numbers) ----
// Khan order 2026-12-29: ID search par bande ka photo (DP), videos, likes,
// followers/following lazmi nazar aayen. Tareeqay (sab public, server-side):
//  1) Public profile page ke andar ka data (avatar + exact counts + videos)
//  2) Wahi page share-preview (og:) meta — avatar + followers/following/likes
//  3) Public creator embed page ka data
//  4) Official oEmbed — sirf display name
// Jo asal mein mile wahi dikhta hai; na mile to null (UI mein dash), fake nahi.
const profileCache = new Map(); // username -> {time, data}
const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_SHARE = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
function httpsGet(url, redirects, ua) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': ua || UA_DESKTOP,
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      },
      timeout: 9000,
    }, r => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && redirects > 0) {
        r.resume();
        return resolve(httpsGet(new URL(r.headers.location, url).href, redirects - 1, ua));
      }
      let body = '';
      r.setEncoding('utf8');
      r.on('data', c => {
        body += c;
        if (body.length > 2000000) { req.destroy(); resolve({ status: r.statusCode, body }); }
      });
      r.on('end', () => resolve({ status: r.statusCode, body }));
      r.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
function htmlUnescape(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function metaContent(html, prop) {
  const tags = html.match(/<meta[^>]+>/gi) || [];
  for (const tag of tags) {
    const name = tag.match(/(?:property|name)=["']([^"']*)["']/i);
    if (name && name[1].toLowerCase() === prop.toLowerCase()) {
      const c = tag.match(/content=["']([^"']*)["']/i);
      if (c) return htmlUnescape(c[1]);
    }
  }
  return '';
}
// 390970 -> "390.9K", 20298450 -> "20.3M", 6754 -> "6,754" (TikTok jaisa)
function fmtCount(n) {
  if (n == null || !isFinite(n)) return null;
  n = Number(n);
  const trim = v => v.toFixed(1).replace(/\.0$/, '');
  if (n >= 1e9) return trim(n / 1e9) + 'B';
  if (n >= 1e6) return trim(n / 1e6) + 'M';
  if (n >= 10000) return trim(n / 1e3) + 'K';
  return n.toLocaleString('en-US');
}
function setCounts(data, followers, following, likes, videos) {
  const num = v => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
  data.followersRaw = num(followers);
  data.followingRaw = num(following);
  data.likesRaw = num(likes);
  data.videosRaw = num(videos);
  data.followers = fmtCount(data.followersRaw);
  data.following = fmtCount(data.followingRaw);
  data.likes = fmtCount(data.likesRaw);
  data.videos = fmtCount(data.videosRaw);
}
function profileComplete(d) {
  return d.found && d.avatar && d.followersRaw != null && d.videosRaw != null;
}
async function fetchProfile(username) {
  const hit = profileCache.get(username.toLowerCase());
  if (hit && Date.now() - hit.time < (hit.data.found ? 10 : 2) * 60 * 1000) return hit.data;
  let data = {
    username, found: false, displayName: '', avatar: '', verified: false,
    followers: null, following: null, likes: null, videos: null,
    followersRaw: null, followingRaw: null, likesRaw: null, videosRaw: null,
    source: '',
  };
  const profileUrl = 'https://www.tiktok.com/@' + encodeURIComponent(username);

  // 1) Public profile page ka apna data — photo + exact sab counts
  try {
    const page = await httpsGet(profileUrl, 3, UA_DESKTOP);
    if (page.status === 200 && page.body) {
      const m = page.body.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/);
      if (m) {
        const scope = (JSON.parse(m[1]) || {}).__DEFAULT_SCOPE__ || {};
        const info = ((scope['webapp.user-detail'] || {}).userInfo) || {};
        const user = info.user || {};
        const stats = info.statsV2 || info.stats || {};
        if (user.uniqueId && user.uniqueId.toLowerCase() === username.toLowerCase()) {
          data.found = true;
          data.displayName = user.nickname || username;
          data.avatar = user.avatarLarger || user.avatarMedium || user.avatarThumb || '';
          data.verified = !!user.verified;
          setCounts(data, stats.followerCount, stats.followingCount,
            stats.heartCount != null ? stats.heartCount : stats.heart, stats.videoCount);
          data.source = 'tiktok-profile-page';
        }
      }
    }
  } catch (e) { /* agla tareeqa */ }

  // 2) Share-preview meta — photo + followers/following/likes (videos nahi)
  if (!profileComplete(data)) {
    try {
      const page = await httpsGet(profileUrl, 3, UA_SHARE);
      if (page.status === 200 && page.body) {
        const title = metaContent(page.body, 'og:title');
        const desc = metaContent(page.body, 'og:description');
        const image = metaContent(page.body, 'og:image');
        const counts = desc.match(/([\d.,]+[KMB]?)\s*Followers[,\s]+([\d.,]+[KMB]?)\s*Following[,\s]+([\d.,]+[KMB]?)\s*Likes/i);
        const isUser = desc.toLowerCase().startsWith('@' + username.toLowerCase() + ' ');
        if (counts && isUser) {
          if (!data.found) {
            data.found = true;
            data.displayName = title.replace(/\s*\(@[^)]*\).*$/, '').trim() || username;
            data.source = 'tiktok-share-meta';
          }
          if (!data.avatar && image) data.avatar = image;
          if (data.followersRaw == null) {
            data.followers = counts[1].toUpperCase();
            data.following = counts[2].toUpperCase();
            data.likes = counts[3].toUpperCase();
          }
        }
      }
    } catch (e) { /* agla tareeqa */ }
  }

  // 3) Public creator embed page ka data
  if (!profileComplete(data)) {
    try {
      const page = await httpsGet('https://www.tiktok.com/embed/@' + encodeURIComponent(username), 3, UA_DESKTOP);
      if (page.status === 200 && page.body) {
        const grab = key => {
          const mm = page.body.match(new RegExp('"' + key + '"\\s*:\\s*"?([0-9]+)"?'));
          return mm ? mm[1] : null;
        };
        const avatarM = page.body.match(/"avatar(?:Larger|Medium|Thumb)"\s*:\s*"([^"]+)"/);
        const nickM = page.body.match(/"nickname"\s*:\s*"([^"]+)"/);
        const followers = grab('followerCount');
        if (followers != null || avatarM) {
          if (!data.found) {
            data.found = true;
            data.displayName = nickM ? htmlUnescape(nickM[1]) : username;
            data.source = 'tiktok-embed';
          }
          if (!data.avatar && avatarM) data.avatar = avatarM[1].replace(/\\u002F/g, '/').replace(/\\\//g, '/');
          if (data.followersRaw == null && followers != null) {
            setCounts(data, followers, grab('followingCount'),
              grab('heartCount') != null ? grab('heartCount') : grab('heart'), grab('videoCount'));
          }
        }
      }
    } catch (e) { /* agla tareeqa */ }
  }

  // 4) Official oEmbed — sirf naam (photo/counts is mein nahi aate)
  if (!data.found) {
    try {
      const oe = await httpsGet('https://www.tiktok.com/oembed?url=' + encodeURIComponent(profileUrl), 2, UA_DESKTOP);
      if (oe.status === 200) {
        const j = JSON.parse(oe.body);
        if (j.author_name) {
          data.found = true;
          data.displayName = j.author_name;
          data.source = 'tiktok-oembed';
        }
      }
    } catch (e) { /* detail nahi mili */ }
  }
  profileCache.set(username.toLowerCase(), { time: Date.now(), data });
  return data;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/' || p === '/index.html') return sendFile(res, path.join(PUBLIC, 'index.html'), 'text/html; charset=utf-8');
  if (p === '/wallet' || p === '/wallet.html') return sendFile(res, path.join(PUBLIC, 'wallet.html'), 'text/html; charset=utf-8');
  if (p === '/success' || p === '/success.html') return sendFile(res, path.join(PUBLIC, 'success.html'), 'text/html; charset=utf-8');
  if (p === '/owner' || p === '/owner.html') return sendFile(res, path.join(PUBLIC, 'owner.html'), 'text/html; charset=utf-8');
  if (p === '/help-video.mp4') return sendVideo(req, res, path.join(PUBLIC, 'help-video.mp4'));
  if (p === '/help-video-poster.jpg') return sendFile(res, path.join(PUBLIC, 'help-video-poster.jpg'), 'image/jpeg');
  if (p === '/api/health') return sendJson(res, 200, { ok: true, app: 't-khan-wallet', simulation: true });
  // Buyer ko sirf Owner Panel mein select/show kiye hue packs nazar aate hain
  if (p === '/api/packs') { const db = loadDb(); const v = visiblePacks(db); return sendJson(res, 200, { packs: v, customPacks: v.filter(x => x.custom) }); }
  if (p === '/api/settings') { const db = loadDb(); return sendJson(res, 200, { customPacks: visiblePacks(db).filter(x => x.custom) }); }

  // Purana settings pack route ab sirf Owner login se chalta hai (buyer nahi)
  if (p === '/api/settings/packs' && req.method === 'POST') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    return readBody(req, res, 10000, data => {
      const clean = cleanPackInput(data);
      if (!clean) return sendJson(res, 400, { error: 'Coins aur price sahi likho' });
      const db = loadDb();
      const pack = { id: 'c' + Date.now().toString(36), ...clean, tag: 'My Pack', custom: true, visible: true };
      db.packs.push(pack);
      db.customPacks = db.packs.filter(x => x.custom);
      saveDb(db);
      sendJson(res, 200, { ok: true, pack, packs: db.packs });
    });
  }
  if (p === '/api/settings/packs' && req.method === 'DELETE') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    const id = String(url.searchParams.get('id') || '');
    const db = loadDb();
    db.packs = db.packs.filter(x => x.id !== id);
    db.customPacks = db.packs.filter(x => x.custom);
    saveDb(db);
    return sendJson(res, 200, { ok: true, packs: db.packs });
  }

  // ---- Owner Pack Control: sab packs, show/hide, edit, add/delete, save ----
  if (p === '/api/owner/packs' && req.method === 'GET') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    const db = loadDb();
    return sendJson(res, 200, { packs: db.packs });
  }
  // Naya pack add: alag endpoint, baqi rows ki ghalti isay nahi rok sakti.
  // Add dabate hi pack visible save hota hai, buyer website par foran show.
  if (p === '/api/owner/packs/add' && req.method === 'POST') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo — PIN se dobara login karo, phir pack add karo' });
    return readBody(req, res, 50000, data => {
      const clean = cleanPackInput({
        coins: String((data && data.coins) || '').replace(/[^0-9]/g, ''),
        pkr: String((data && data.pkr) || '').replace(/[^0-9]/g, ''),
      });
      if (!clean) return sendJson(res, 400, { error: 'Coins aur price Rs dono sahi number mein likho' });
      const db = loadDb();
      if (db.packs.length >= 50) return sendJson(res, 400, { error: 'Bohat zyada packs hain, pehle koi pack hatao' });
      const pack = { id: 'c' + Date.now().toString(36) + db.packs.length, ...clean, visible: true, tag: 'My Pack', custom: true };
      db.packs.push(pack);
      db.customPacks = db.packs.filter(x => x.custom);
      saveDb(db);
      sendJson(res, 200, { ok: true, pack, packs: db.packs, visible: visiblePacks(db).length });
    });
  }
  if (p === '/api/owner/packs/save' && req.method === 'POST') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    return readBody(req, res, 50000, data => {
      const list = Array.isArray(data.packs) ? data.packs : null;
      if (!list) return sendJson(res, 400, { error: 'Packs ki list bhejo' });
      if (list.length > 50) return sendJson(res, 400, { error: 'Bohat zyada packs hain' });
      const db = loadDb();
      const old = new Map(db.packs.map(x => [x.id, x]));
      const seen = new Set();
      const packs = [];
      for (const item of list) {
        const clean = cleanPackInput(item);
        if (!clean) return sendJson(res, 400, { error: 'Har pack ke coins aur price sahi likho' });
        let id = String((item && item.id) || '');
        if (!id || seen.has(id) || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) {
          id = 'c' + Date.now().toString(36) + packs.length;
        }
        seen.add(id);
        const prev = old.get(id);
        packs.push({
          id, ...clean,
          visible: !(item && item.visible === false),
          ...(prev && prev.tag ? { tag: prev.tag } : (item && item.custom ? { tag: 'My Pack' } : {})),
          ...(prev && prev.custom || item && item.custom ? { custom: true } : {}),
        });
      }
      if (!packs.some(x => x.visible)) return sendJson(res, 400, { error: 'Kam se kam ek pack Show rakho, warna buyer ko koi pack nazar nahi aayega' });
      db.packs = packs;
      db.customPacks = packs.filter(x => x.custom);
      saveDb(db);
      sendJson(res, 200, { ok: true, packs: db.packs, visible: visiblePacks(db).length });
    });
  }

  if (p === '/api/profile') {
    const username = normUsername(url.searchParams.get('username'));
    if (!username) return sendJson(res, 400, { error: 'TikTok username likho' });
    fetchProfile(username)
      .then(d => sendJson(res, 200, d))
      .catch(() => sendJson(res, 200, { username, found: false, displayName: '', avatar: '', verified: false, followers: null, following: null, likes: null, videos: null, followersRaw: null, followingRaw: null, likesRaw: null, videosRaw: null, source: '' }));
    return;
  }

  // Buyer ko dikhne wala UPaisa number (Khan settings mein khud deta hai)
  if (p === '/api/payment-accounts') { const db = loadDb(); return sendJson(res, 200, { accounts: publicAccounts(db) }); }
  if (p === '/api/owner/status') { const db = loadDb(); return sendJson(res, 200, { pinSet: !!db.owner.pinHash }); }
  if (p === '/api/owner/setup' && req.method === 'POST') {
    return readBody(req, res, 10000, data => {
      const db = loadDb();
      if (db.owner.pinHash) return sendJson(res, 400, { error: 'PIN pehle se set hai, login karo' });
      const pin = String(data.pin || '');
      if (!/^\d{4,8}$/.test(pin)) return sendJson(res, 400, { error: 'PIN 4 se 8 number ka rakho' });
      db.owner.pinSalt = crypto.randomBytes(16).toString('hex');
      db.owner.pinHash = hashPin(pin, db.owner.pinSalt);
      saveDb(db);
      sendJson(res, 200, { ok: true, token: newSession(), accounts: publicAccounts(db) });
    });
  }
  if (p === '/api/owner/login' && req.method === 'POST') {
    return readBody(req, res, 10000, data => {
      const db = loadDb();
      if (!db.owner.pinHash) return sendJson(res, 400, { error: 'Pehle apna PIN set karo' });
      if (!pinOk(db, String(data.pin || ''))) return sendJson(res, 401, { error: 'PIN galat hai' });
      sendJson(res, 200, { ok: true, token: newSession(), accounts: publicAccounts(db) });
    });
  }
  if (p === '/api/owner/settings' && req.method === 'POST') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    return readBody(req, res, 10000, data => {
      const db = loadDb();
      // Easypaisa/JazzCash filhaal band: panel se nahi aate, saved number delete nahi hote
      const ep = data.easypaisa ? cleanAccount(data.easypaisa) : cleanAccount(db.owner.easypaisa);
      const jc = data.jazzcash ? cleanAccount(data.jazzcash) : cleanAccount(db.owner.jazzcash);
      const up = data.upaisa ? cleanAccount(data.upaisa) : cleanAccount(db.owner.upaisa);
      for (const [name, a] of [['Easypaisa', ep], ['JazzCash', jc], ['UPaisa', up]]) {
        if (a.number && a.number.replace(/\D/g, '').length < 10) return sendJson(res, 400, { error: name + ' number sahi likho' });
      }
      db.owner.easypaisa = ep; db.owner.jazzcash = jc; db.owner.upaisa = up;
      if (data.newPin) {
        const pin = String(data.newPin);
        if (!/^\d{4,8}$/.test(pin)) return sendJson(res, 400, { error: 'PIN 4 se 8 number ka rakho' });
        db.owner.pinSalt = crypto.randomBytes(16).toString('hex');
        db.owner.pinHash = hashPin(pin, db.owner.pinSalt);
      }
      saveDb(db);
      sendJson(res, 200, { ok: true, accounts: publicAccounts(db) });
    });
  }
  if (p === '/api/owner/requests') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    const db = loadDb();
    const list = db.requests.slice().reverse().slice(0, 100);
    return sendJson(res, 200, { requests: list, pending: list.filter(x => x.status === 'pending').length });
  }
  const decide = p.match(/^\/api\/owner\/requests\/([A-Za-z0-9]+)\/(approve|reject)$/);
  if (decide && req.method === 'POST') {
    if (!ownerAuth(req)) return sendJson(res, 401, { error: 'Owner login karo' });
    return readBody(req, res, 10000, () => {
      const db = pruneExpired(loadDb());
      const r = db.requests.find(x => x.id === decide[1]);
      if (!r) return sendJson(res, 404, { error: 'Request nahi mili' });
      if (r.status !== 'pending') return sendJson(res, 400, { error: 'Ye request pehle hi ' + r.status + ' hai' });
      const now = Date.now();
      if (decide[2] === 'approve') {
        // Coins sirf approval par wallet mein, 5 minute reset approval se shuru
        const purchase = {
          id: 'TK' + now.toString(36).toUpperCase(), username: r.username, packId: r.packId,
          coins: r.coins, pkr: r.pkr, method: r.method,
          time: new Date(now).toISOString(), expiresAt: new Date(now + EXPIRY_MS).toISOString(),
        };
        db.purchases.push(purchase);
        r.status = 'approved'; r.decidedAt = new Date(now).toISOString(); r.purchaseId = purchase.id;
        r.screenshot = ''; // faisle ke baad screenshot hata do, db halka rahe
        saveDb(db);
        return sendJson(res, 200, { ok: true, request: r, purchase });
      }
      r.status = 'rejected'; r.decidedAt = new Date(now).toISOString(); r.screenshot = '';
      saveDb(db);
      sendJson(res, 200, { ok: true, request: r });
    });
  }
  // Buyer: UPaisa payment karke screenshot bheje, request pending jaye
  if (p === '/api/requests' && req.method === 'POST') {
    return readBody(req, res, 2600000, data => {
      const username = normUsername(data.username);
      const db = pruneExpired(loadDb());
      const pack = visiblePacks(db).find(x => x.id === data.packId); // hidden pack buy nahi ho sakta
      const method = data.method === 'UPaisa' ? 'UPaisa' : '';
      if (!username) return sendJson(res, 400, { error: 'TikTok username likho' });
      if (!pack) return sendJson(res, 400, { error: 'Pack select karo' });
      if (!method) return sendJson(res, 400, { error: (data.method === 'Easypaisa' || data.method === 'JazzCash') ? data.method + ' filhaal band hai — sirf UPaisa select karo' : 'UPaisa select karo' });
      const account = db.owner.upaisa;
      if (!account || !account.number) return sendJson(res, 400, { error: method + ' number abhi set nahi hai' });
      const shot = String(data.screenshot || '');
      const m = shot.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return sendJson(res, 400, { error: 'Payment screenshot lagao' });
      const bytes = Buffer.from(m[2], 'base64').length;
      if (bytes < 1000 || bytes > 1600000) return sendJson(res, 400, { error: 'Screenshot bohat bara hai, chhota screenshot lagao' });
      const now = Date.now();
      const request = {
        id: 'RQ' + now.toString(36).toUpperCase(), username, packId: pack.id,
        coins: pack.coins, pkr: pack.pkr, method, screenshot: shot,
        status: 'pending', time: new Date(now).toISOString(),
      };
      db.requests.push(request);
      saveDb(db);
      const { screenshot, ...safe } = request;
      sendJson(res, 200, { ok: true, request: safe });
    });
  }
  const reqStatus = p.match(/^\/api\/requests\/([A-Za-z0-9]+)$/);
  if (reqStatus) {
    const db = loadDb();
    const r = db.requests.find(x => x.id === reqStatus[1]);
    if (!r) return sendJson(res, 404, { error: 'Request nahi mili' });
    const { screenshot, ...safe } = r;
    return sendJson(res, 200, { request: safe });
  }

  if (p === '/api/wallet') {
    const username = normUsername(url.searchParams.get('username'));
    const gmail = String(url.searchParams.get('gmail') || '').trim().toLowerCase(); // purana link compat
    if (!username && !gmail) return sendJson(res, 400, { error: 'Username likho' });
    const db = pruneExpired(loadDb()); // 5 minute purane points reset/khatam
    const mine = username
      ? db.purchases.filter(x => String(x.username || '').toLowerCase() === username.toLowerCase())
      : db.purchases.filter(x => x.gmail === gmail);
    const coins = mine.reduce((s, x) => s + x.coins, 0);
    const pkr = mine.reduce((s, x) => s + x.pkr, 0);
    const nextExpiry = mine.length ? new Date(Math.min.apply(null, mine.map(purchaseExpiry))).toISOString() : null;
    return sendJson(res, 200, {
      username: username || (mine.length ? mine[mine.length - 1].username : ''),
      coins, pkr,
      usd: Math.round((pkr / 280) * 100) / 100,
      nextExpiry, serverTime: new Date().toISOString(),
      transactions: mine.slice().reverse().map(x => ({ id: x.id, username: x.username, packId: x.packId, coins: x.coins, pkr: x.pkr, method: x.method || '', time: x.time, expiresAt: new Date(purchaseExpiry(x)).toISOString() })),
    });
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log('T Khan wallet on http://localhost:' + PORT));
