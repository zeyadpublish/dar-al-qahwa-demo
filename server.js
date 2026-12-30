// دار القهوة — نظام طلبات تجريبي مستقل (بدون أي مكتبات خارجية)
// التشغيل: node server.js   |   كلمة سر صاحب المحل: متغير البيئة OWNER_PIN (الافتراضي 1234)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const OWNER_PIN = process.env.OWNER_PIN || '1234';
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

const seedMenu = [
  { id: 'm1', nameAr: 'لاتيه', nameEn: 'Latte', descAr: 'إسبريسو مع حليب مبخر ورغوة ناعمة', price: 18, cat: 'coffee', emoji: '☕', visible: true },
  { id: 'm2', nameAr: 'كابتشينو', nameEn: 'Cappuccino', descAr: 'رغوة كثيفة ورشة كاكاو', price: 17, cat: 'coffee', emoji: '☕', visible: true },
  { id: 'm3', nameAr: 'قهوة عربية', nameEn: 'Arabic Coffee', descAr: 'بالهيل والزعفران على الطريقة الأصيلة', price: 15, cat: 'coffee', emoji: '🫖', visible: true },
  { id: 'm4', nameAr: 'ماتشا لاتيه', nameEn: 'Matcha Latte', descAr: 'ماتشا يابانية مع حليب', price: 22, cat: 'coffee', emoji: '🍵', visible: true },
  { id: 'm5', nameAr: 'كرواسون زبدة', nameEn: 'Butter Croissant', descAr: 'يُخبز طازجًا كل صباح', price: 14, cat: 'bakery', emoji: '🥐', visible: true },
  { id: 'm6', nameAr: 'كيكة التمر', nameEn: 'Date Cake', descAr: 'تمر إماراتي مع صوص الكراميل', price: 20, cat: 'bakery', emoji: '🍰', visible: true },
  { id: 'm7', nameAr: 'ساندويتش حلومي', nameEn: 'Halloumi Sandwich', descAr: 'حلومي مشوي مع زعتر وطماطم', price: 24, cat: 'food', emoji: '🥪', visible: true },
];

function load() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { menu: seedMenu, orders: [], seq: 1000, whatsapp: '971500000000' }; }
}
let db = load();
function save() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
if (!fs.existsSync(DATA_FILE)) save();

const tokens = new Set();
function isOwner(req) { return tokens.has((req.headers.authorization || '').replace('Bearer ', '')); }
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function body(req) { return new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); }); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/api/menu' && req.method === 'GET') return json(res, 200, db.menu.filter(m => m.visible));
  if (p === '/api/settings' && req.method === 'GET') return json(res, 200, { whatsapp: db.whatsapp });

  if (p === '/api/orders' && req.method === 'POST') {
    const b = await body(req);
    if (!b.name || !b.phone || !Array.isArray(b.items) || !b.items.length) return json(res, 400, { error: 'بيانات ناقصة' });
    const items = [];
    for (const it of b.items) {
      const m = db.menu.find(x => x.id === it.id && x.visible);
      if (!m) return json(res, 400, { error: 'صنف غير متاح' });
      items.push({ id: m.id, nameAr: m.nameAr, price: m.price, qty: Math.max(1, Math.min(20, it.qty | 0)) });
    }
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    db.seq += 1;
    const code = 'DQ-' + db.seq + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const order = {
      code, name: String(b.name).slice(0, 60), phone: String(b.phone).slice(0, 20),
      type: b.type === 'delivery' ? 'delivery' : 'pickup', address: String(b.address || '').slice(0, 200),
      items, total, payment: ['card', 'applepay', 'cash'].includes(b.payment) ? b.payment : 'cash',
      paid: b.payment === 'card' || b.payment === 'applepay',
      payRef: (b.payment === 'card' || b.payment === 'applepay') ? 'PAY-' + crypto.randomBytes(3).toString('hex').toUpperCase() : null,
      status: 'new', createdAt: Date.now(),
    };
    db.orders.unshift(order); save();
    return json(res, 201, { code: order.code, total, paid: order.paid, payRef: order.payRef, status: order.status });
  }

  if (p.startsWith('/api/track/') && req.method === 'GET') {
    const o = db.orders.find(x => x.code === decodeURIComponent(p.slice(11)));
    if (!o) return json(res, 404, { error: 'الطلب غير موجود' });
    return json(res, 200, { code: o.code, status: o.status, items: o.items, total: o.total, paid: o.paid, type: o.type, createdAt: o.createdAt });
  }

  if (p === '/api/admin/login' && req.method === 'POST') {
    const b = await body(req);
    if (String(b.pin) !== OWNER_PIN) return json(res, 401, { error: 'كلمة السر غير صحيحة' });
    const t = crypto.randomBytes(24).toString('hex'); tokens.add(t);
    return json(res, 200, { token: t });
  }

  if (p.startsWith('/api/admin/')) {
    if (!isOwner(req)) return json(res, 401, { error: 'غير مصرح' });
    if (p === '/api/admin/orders' && req.method === 'GET') return json(res, 200, db.orders);
    if (p === '/api/admin/menu' && req.method === 'GET') return json(res, 200, db.menu);
    if (p === '/api/admin/menu' && req.method === 'POST') {
      const b = await body(req);
      const item = { id: 'm' + Date.now(), nameAr: String(b.nameAr || 'صنف'), nameEn: String(b.nameEn || ''), descAr: String(b.descAr || ''), price: Math.max(0, +b.price || 0), cat: ['coffee', 'bakery', 'food'].includes(b.cat) ? b.cat : 'coffee', emoji: String(b.emoji || '☕').slice(0, 4), visible: true };
      db.menu.push(item); save(); return json(res, 201, item);
    }
    const mOrder = p.match(/^\/api\/admin\/orders\/(.+)\/status$/);
    if (mOrder && req.method === 'POST') {
      const b = await body(req);
      const o = db.orders.find(x => x.code === decodeURIComponent(mOrder[1]));
      if (!o) return json(res, 404, { error: 'غير موجود' });
      if (!['new', 'preparing', 'ready', 'delivered', 'cancelled'].includes(b.status)) return json(res, 400, { error: 'حالة غير صالحة' });
      o.status = b.status; save(); return json(res, 200, o);
    }
    const mMenu = p.match(/^\/api\/admin\/menu\/(.+)$/);
    if (mMenu && req.method === 'POST') {
      const b = await body(req);
      const i = db.menu.findIndex(x => x.id === mMenu[1]);
      if (i < 0) return json(res, 404, { error: 'غير موجود' });
      if (b.action === 'delete') db.menu.splice(i, 1);
      else if (b.action === 'toggle') db.menu[i].visible = !db.menu[i].visible;
      else if (b.action === 'up' && i > 0) [db.menu[i - 1], db.menu[i]] = [db.menu[i], db.menu[i - 1]];
      else if (b.action === 'down' && i < db.menu.length - 1) [db.menu[i + 1], db.menu[i]] = [db.menu[i], db.menu[i + 1]];
      else if (b.action === 'edit') { if (b.nameAr) db.menu[i].nameAr = String(b.nameAr); if (b.price != null) db.menu[i].price = Math.max(0, +b.price || 0); if (b.descAr != null) db.menu[i].descAr = String(b.descAr); }
      save(); return json(res, 200, db.menu);
    }
    if (p === '/api/admin/whatsapp' && req.method === 'POST') {
      const b = await body(req); db.whatsapp = String(b.whatsapp || '').replace(/\D/g, ''); save();
      return json(res, 200, { whatsapp: db.whatsapp });
    }
    if (p === '/api/admin/report' && req.method === 'GET') {
      const days = [7, 30, 90].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 7;
      const from = Date.now() - days * 864e5;
      const prevFrom = from - days * 864e5;
      const ok = o => o.status !== 'cancelled';
      const cur = db.orders.filter(o => ok(o) && o.createdAt >= from);
      const prev = db.orders.filter(o => ok(o) && o.createdAt >= prevFrom && o.createdAt < from);
      const sum = a => a.reduce((s, o) => s + o.total, 0);
      const byDay = {}; const best = {}; const pay = { card: 0, applepay: 0, cash: 0 }; const hours = {};
      for (const o of cur) {
        const d = new Date(o.createdAt).toISOString().slice(0, 10);
        byDay[d] = (byDay[d] || 0) + o.total; pay[o.payment] += o.total;
        const h = new Date(o.createdAt).getHours(); hours[h] = (hours[h] || 0) + 1;
        for (const it of o.items) best[it.nameAr] = (best[it.nameAr] || 0) + it.qty;
      }
      return json(res, 200, {
        days, totalSales: sum(cur), prevSales: sum(prev), orders: cur.length,
        avg: cur.length ? Math.round(sum(cur) / cur.length) : 0,
        itemsSold: cur.reduce((s, o) => s + o.items.reduce((a, i) => a + i.qty, 0), 0),
        cancelled: db.orders.filter(o => o.status === 'cancelled' && o.createdAt >= from).length,
        pickup: cur.filter(o => o.type === 'pickup').length, delivery: cur.filter(o => o.type === 'delivery').length,
        byDay, pay, best: Object.entries(best).sort((a, b) => b[1] - a[1]).slice(0, 5),
        peakHour: Object.entries(hours).sort((a, b) => b[1] - a[1])[0] || null,
      });
    }
    return json(res, 404, { error: 'غير موجود' });
  }

  // ملفات ثابتة
  const file = p === '/' ? 'index.html' : (p === '/admin' || p === '/admin/') ? 'admin.html' : p.slice(1);
  const fp = path.join(PUBLIC, file);
  if (!fp.startsWith(PUBLIC) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});

server.listen(PORT, () => console.log('Dar Al Qahwa demo running on port ' + PORT));
