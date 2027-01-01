// فلاشوو شات v3 — مشروع المجتمع الذكي (نسخة مستقلة تعمل على أي استضافة Node.js)
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const OWNER_NICK = process.env.OWNER_NICKNAME || 'فلاشوو';
const DB_FILE = path.join(__dirname, 'data.json');

const RANKS = {
  malik:  { label: 'مالك',       power: 1000, badge: '👑', color: '#b8860b' },
  owner:  { label: 'اونر 100',   power: 100,  badge: '👑', color: '#d4a017' },
  super:  { label: 'سوبر ادمن 99', power: 99, badge: '🛡️', color: '#8e24aa' },
  admin:  { label: 'ادمن 90',    power: 90,   badge: '🛡️', color: '#6a1b9a' },
  mod:    { label: 'مشرف 80',    power: 80,   badge: '⭐', color: '#1565c0' },
  member: { label: 'عضو',        power: 10,   badge: '🎖️', color: '#263238' },
  guest:  { label: 'زائر',       power: 1,    badge: '👤', color: '#757575' },
};
const DEFAULT_ROOMS = ['العامة','أسياد الفوضى','مصر','سوريا','فلسطين','العراق','فضفضة','السهرة']
  .map((name, i) => ({ id: 'r' + (i + 1), name, topic: 'أهلا بيكم في ' + name, passHash: '', passSalt: '' }));

function freshDb() {
  return { users: [], rooms: DEFAULT_ROOMS, messages: [], privates: [], announcement: '',
    friends: [], blocks: [], reports: [], bannedWords: [], notifications: [], songs: [], modLog: [] };
}
let db = freshDb();
let pgPool = null;
async function loadDb() {
  if (process.env.DATABASE_URL) {
    try {
      const { Pool } = require('pg');
      pgPool = new Pool({ connectionString: process.env.DATABASE_URL,
        ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } });
      await pgPool.query('CREATE TABLE IF NOT EXISTS app_state (id INT PRIMARY KEY, data JSONB NOT NULL)');
      const r = await pgPool.query('SELECT data FROM app_state WHERE id=1');
      if (r.rows.length) db = Object.assign(freshDb(), r.rows[0].data);
      console.log('قاعدة البيانات الخارجية PostgreSQL متصلة');
      return;
    } catch (e) { console.error('DATABASE_URL error, falling back to data.json:', e.message); pgPool = null; }
  }
  try {
    if (fs.existsSync(DB_FILE)) db = Object.assign(freshDb(), JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  } catch (e) { console.error('data.json load error', e.message); }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (pgPool) {
      try { await pgPool.query(
        'INSERT INTO app_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1',
        [JSON.stringify(db)]); }
      catch (e) { console.error('pg save error', e.message); }
    } else {
      try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) { console.error(e.message); }
    }
  }, 300);
}

const sessions = new Map();
const guests = new Map();
const clients = new Set();

function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString('hex'); }
function newUser(nick, pass, rank) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id: crypto.randomUUID(), nick, rank, salt, passHash: hashPass(pass, salt),
    points: 0, gold: 20, banned: false, mutedUntil: 0, created: Date.now(),
    lastDaily: '', lastMsgAt: 0, color: '', avatar: '',
    bio: '', country: '', statusText: '', email: '',
    nameColor: '', fontColor: '', fontSize: 16, hidden: false,
    privateMode: 'all', autoWelcome: '', sounds: true, dark: false,
    ip: '', countryCode: '', device: '', lastSeen: Date.now(),
  };
}
function level(u) { return Math.min(100, Math.floor(Math.sqrt((u.points || 0) / 10)) + 1); }
function rankDisplay(u) {
  if (u.rank === 'malik') return 'مالك';
  if (['owner','super','admin','mod'].includes(u.rank)) return RANKS[u.rank].label;
  if (u.rank === 'guest') return 'زائر';
  return 'عضو · مستوى ' + level(u);
}
function flagEmoji(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0)));
}
function publicUser(u) {
  return { id: u.id, nick: u.nick, rank: u.rank, rankLabel: RANKS[u.rank].label,
    rankDisplay: rankDisplay(u), badge: RANKS[u.rank].badge,
    color: u.nameColor || u.color || RANKS[u.rank].color,
    points: u.points || 0, gold: u.gold || 0, level: level(u), avatar: u.avatar || '',
    bio: u.bio || '', country: u.country || '', countryCode: u.countryCode || '',
    flag: flagEmoji(u.countryCode), statusText: u.statusText || '',
    fontColor: u.fontColor || '', fontSize: u.fontSize || 16 };
}
function privateUser(u) {
  return { ...publicUser(u), email: u.email || '', nameColor: u.nameColor || '',
    hidden: !!u.hidden, privateMode: u.privateMode || 'all',
    autoWelcome: u.autoWelcome || '', sounds: u.sounds !== false, dark: !!u.dark };
}
function dailyGold(u) {
  const today = new Date().toISOString().slice(0, 10);
  if (u.lastDaily !== today) { u.lastDaily = today; u.gold = (u.gold || 0) + 5; save(); }
}
function issueToken(userId) {
  const t = crypto.randomBytes(32).toString('hex');
  sessions.set(t, userId);
  return t;
}
function userByToken(t) {
  const id = sessions.get(t);
  if (!id) return null;
  return db.users.find(u => u.id === id) || guests.get(id) || null;
}
function parseDevice(ua) {
  ua = String(ua || '');
  const os = /Android/i.test(ua) ? 'أندرويد' : /iPhone|iPad/i.test(ua) ? 'آيفون/آيباد'
    : /Windows/i.test(ua) ? 'ويندوز' : /Macintosh/i.test(ua) ? 'ماك' : /Linux/i.test(ua) ? 'لينكس' : 'جهاز غير معروف';
  const br = /Edg\//i.test(ua) ? 'Edge' : /OPR\//i.test(ua) ? 'Opera' : /Chrome\//i.test(ua) ? 'Chrome'
    : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'متصفح غير معروف';
  return os + ' · ' + br;
}
function captureConn(u, req) {
  if (!u || u.rank === 'guest' && !u.id) return;
  const h = req.headers || {};
  const xff = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  u.ip = xff || req.socket?.remoteAddress || '';
  u.countryCode = String(h['cf-ipcountry'] || h['x-country'] || h['x-vercel-ip-country'] || '').toUpperCase().slice(0, 2);
  if (u.countryCode === 'XX' || u.countryCode === 'T1') u.countryCode = '';
  u.device = parseDevice(h['user-agent']);
  u.lastSeen = Date.now();
}
function cleanNick(n) { return String(n || '').trim().slice(0, 30); }
function publicRooms() {
  return db.rooms.map(r => ({ id: r.id, name: r.name, topic: r.topic || '', locked: !!r.passHash }));
}
function notify(userId, kind, text) {
  if (!userId || String(userId).startsWith('guest-')) return;
  const n = { id: crypto.randomUUID(), userId, kind, text, read: false, ts: Date.now() };
  db.notifications.push(n);
  if (db.notifications.length > 3000) db.notifications = db.notifications.slice(-3000);
  save();
  for (const c of clients) if (c.user && c.user.id === userId) send(c, { type: 'notification', notification: n });
}
function isBlocked(aId, bId) { return db.blocks.some(x => x.a === aId && x.b === bId); }
function areFriends(aId, bId) {
  return db.friends.some(f => f.status === 'accepted' &&
    ((f.a === aId && f.b === bId) || (f.a === bId && f.b === aId)));
}
function bannedHit(text) {
  const t = String(text || '').toLowerCase();
  return db.bannedWords.find(w => w && t.includes(String(w).toLowerCase()));
}
function modLog(actor, action, detail) {
  db.modLog.push({ id: crypto.randomUUID(), actor: actor.nick, action, detail, ts: Date.now() });
  if (db.modLog.length > 1000) db.modLog = db.modLog.slice(-1000);
}

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/bootstrap', (req, res) => {
  res.json({ ownerExists: db.users.some(u => u.rank === 'malik'), ownerNick: OWNER_NICK,
    rooms: publicRooms(), announcement: db.announcement || '', version: 'v3' });
});

app.post('/api/claim-owner', (req, res) => {
  if (db.users.some(u => u.rank === 'malik')) return res.status(400).json({ error: 'حساب المالك اتعمل خلاص' });
  const nick = cleanNick(req.body.nick) || OWNER_NICK;
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.status(400).json({ error: 'كلمة السر قصيرة، خليها 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم' });
  const u = newUser(nick, pass, 'malik');
  captureConn(u, req);
  db.users.push(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u) });
});

app.post('/api/register', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  if (!nick || pass.length < 4) return res.status(400).json({ error: 'اكتب اسم وكلمة سر 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم، اختار غيره' });
  const u = newUser(nick, pass, 'member');
  captureConn(u, req); dailyGold(u);
  db.users.push(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u) });
});

app.post('/api/login', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  const u = db.users.find(x => x.nick === nick);
  if (!u || hashPass(pass, u.salt) !== u.passHash) return res.status(401).json({ error: 'الاسم أو كلمة السر غلط' });
  if (u.banned) return res.status(403).json({ error: 'حسابك محظور من الإدارة' });
  captureConn(u, req); dailyGold(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u) });
});

app.post('/api/guest', (req, res) => {
  const nick = cleanNick(req.body.nick);
  if (!nick) return res.status(400).json({ error: 'اكتب اسمك' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده عضوية مسجلة، سجل دخول أو غير الاسم' });
  const g = { id: 'guest-' + crypto.randomUUID(), nick, rank: 'guest', points: 0, gold: 0,
    color: '', avatar: '', bio: '', country: '', statusText: '', fontColor: '', fontSize: 16 };
  captureConn(g, req);
  guests.set(g.id, g);
  res.json({ token: issueToken(g.id), user: publicUser(g) });
});

function auth(req, res) {
  const u = userByToken(req.headers['x-token'] || '');
  if (!u) { res.status(401).json({ error: 'سجل دخول الأول' }); return null; }
  return u;
}
function memberOnly(req, res) {
  const u = auth(req, res);
  if (u && u.rank === 'guest') { res.status(403).json({ error: 'دي للعضو المسجل بس' }); return null; }
  return u;
}

// البروفايل وإعدادات الحساب
app.post('/api/profile', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const b = req.body || {};
  if (b.avatar !== undefined) {
    const a = String(b.avatar || '');
    if (a && !/^data:image\/(jpeg|png|webp|gif);base64,/.test(a))
      return res.status(400).json({ error: 'الصورة لازم تكون JPG أو PNG أو WebP أو GIF' });
    if (a.length > 900000) return res.status(400).json({ error: 'الصورة كبيرة، خليها أقل من 650 كيلوبايت تقريبا' });
    me.avatar = a;
  }
  if (b.bio !== undefined) me.bio = String(b.bio).slice(0, 200);
  if (b.country !== undefined) me.country = String(b.country).slice(0, 40);
  if (b.statusText !== undefined) me.statusText = String(b.statusText).slice(0, 80);
  if (b.email !== undefined) me.email = String(b.email).slice(0, 120);
  if (b.nameColor !== undefined) me.nameColor = /^#[0-9a-f]{6}$/i.test(b.nameColor) ? b.nameColor : '';
  if (b.fontColor !== undefined) me.fontColor = /^#[0-9a-f]{6}$/i.test(b.fontColor) ? b.fontColor : '';
  if (b.fontSize !== undefined) me.fontSize = Math.min(24, Math.max(12, Number(b.fontSize) || 16));
  if (b.hidden !== undefined) me.hidden = !!b.hidden;
  if (b.privateMode !== undefined) me.privateMode = ['all','friends','closed'].includes(b.privateMode) ? b.privateMode : 'all';
  if (b.autoWelcome !== undefined) me.autoWelcome = String(b.autoWelcome).slice(0, 200);
  if (b.sounds !== undefined) me.sounds = !!b.sounds;
  if (b.dark !== undefined) me.dark = !!b.dark;
  save(); broadcastPresence();
  res.json({ ok: true, user: privateUser(me) });
});
app.post('/api/me', (req, res) => {
  const me = auth(req, res); if (!me) return;
  res.json({ user: me.rank === 'guest' ? publicUser(me) : privateUser(me) });
});

// الأصدقاء والحظر الشخصي
app.post('/api/friends', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const { action } = req.body || {};
  const target = db.users.find(u => u.id === req.body.targetId) ||
                 db.users.find(u => u.nick === cleanNick(req.body.targetNick));
  const online = id => [...clients].some(c => c.user && c.user.id === id);
  if (action === 'list') {
    const friends = db.friends
      .filter(f => f.a === me.id || f.b === me.id)
      .map(f => {
        const other = db.users.find(u => u.id === (f.a === me.id ? f.b : f.a));
        return other ? { ...publicUser(other), status: f.status, incoming: f.b === me.id && f.status === 'pending',
          online: online(other.id) && !other.hidden } : null;
      }).filter(Boolean);
    const blocked = db.blocks.filter(x => x.a === me.id)
      .map(x => db.users.find(u => u.id === x.b)).filter(Boolean).map(publicUser);
    return res.json({ friends, blocked });
  }
  if (!target) return res.status(404).json({ error: 'العضو مش موجود' });
  if (target.id === me.id) return res.status(400).json({ error: 'ما ينفعش مع نفسك' });
  if (action === 'request') {
    if (isBlocked(target.id, me.id)) return res.status(403).json({ error: 'العضو ده حاظرك' });
    if (db.friends.some(f => (f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)))
      return res.status(400).json({ error: 'في طلب أو صداقة موجودة بالفعل' });
    db.friends.push({ a: me.id, b: target.id, status: 'pending', ts: Date.now() });
    notify(target.id, 'friend', me.nick + ' بعتلك طلب صداقة');
  } else if (action === 'accept') {
    const f = db.friends.find(f => f.a === target.id && f.b === me.id && f.status === 'pending');
    if (!f) return res.status(404).json({ error: 'مافيش طلب صداقة منه' });
    f.status = 'accepted';
    notify(target.id, 'friend', me.nick + ' قبل طلب صداقتك');
  } else if (action === 'reject' || action === 'cancel' || action === 'unfriend') {
    db.friends = db.friends.filter(f => !((f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)));
  } else if (action === 'block') {
    if (!isBlocked(me.id, target.id)) db.blocks.push({ a: me.id, b: target.id, ts: Date.now() });
    db.friends = db.friends.filter(f => !((f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)));
  } else if (action === 'unblock') {
    db.blocks = db.blocks.filter(x => !(x.a === me.id && x.b === target.id));
  } else return res.status(400).json({ error: 'إجراء مش معروف' });
  save();
  res.json({ ok: true });
});

// الإشعارات
app.post('/api/notifications', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  if (req.body.action === 'readAll') {
    db.notifications.forEach(n => { if (n.userId === me.id) n.read = true; });
    save();
    return res.json({ ok: true, notifications: [] });
  }
  const list = db.notifications.filter(n => n.userId === me.id).slice(-50).reverse();
  res.json({ notifications: list, unread: list.filter(n => !n.read).length });
});

// الإبلاغ
app.post('/api/report', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const target = db.users.find(u => u.nick === cleanNick(req.body.targetNick));
  const msg = db.messages.find(m => m.id === req.body.msgId);
  db.reports.push({ id: crypto.randomUUID(), from: me.nick, target: target ? target.nick : cleanNick(req.body.targetNick),
    reason: String(req.body.reason || '').slice(0, 300),
    msgText: msg ? String(msg.text || msg.sticker || '').slice(0, 300) : '',
    resolved: false, ts: Date.now() });
  save();
  res.json({ ok: true });
});

// طلبات الأغاني
app.post('/api/songs', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const { action } = req.body || {};
  if (action === 'request') {
    if (me.rank === 'guest') return res.status(403).json({ error: 'طلب الأغاني للعضو المسجل بس' });
    const title = String(req.body.title || '').slice(0, 120);
    const url = String(req.body.url || '').slice(0, 300);
    if (!title && !url) return res.status(400).json({ error: 'اكتب اسم الأغنية أو رابط يوتيوب' });
    db.songs.push({ id: crypto.randomUUID(), title: title || url, url, from: me.nick, played: false, ts: Date.now() });
    save(); broadcastAll({ type: 'songs', songs: db.songs.slice(-30) });
  } else if (action === 'played' || action === 'remove') {
    const s = db.songs.find(x => x.id === req.body.id);
    if (!s) return res.status(404).json({ error: 'الطلب مش موجود' });
    if (RANKS[me.rank].power < 80 && s.from !== me.nick)
      return res.status(403).json({ error: 'دي للمشرف أو صاحب الطلب بس' });
    if (action === 'played') s.played = true;
    else db.songs = db.songs.filter(x => x.id !== s.id);
    save(); broadcastAll({ type: 'songs', songs: db.songs.slice(-30) });
  }
  res.json({ ok: true, songs: db.songs.slice(-30) });
});

// نسخة احتياطية للمالك
app.get('/api/backup', (req, res) => {
  const me = userByToken(req.headers['x-token'] || req.query.token || '');
  if (!me || me.rank !== 'malik') return res.status(403).json({ error: 'النسخة الاحتياطية للمالك بس' });
  res.setHeader('Content-Disposition', 'attachment; filename="flashoo-chat-backup.json"');
  res.json({ exportedAt: new Date().toISOString(), version: 'v3', db });
});

// لوحة الإدارة
app.post('/api/admin', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const myPower = RANKS[me.rank].power;
  if (myPower < 80) return res.status(403).json({ error: 'دي صلاحية إدارة بس' });
  const { action, targetId, value } = req.body || {};
  const target = db.users.find(u => u.id === targetId);

  if (action === 'list') {
    return res.json({
      users: db.users.map(u => ({ ...publicUser(u), banned: u.banned, muted: u.mutedUntil > Date.now(),
        ...(me.rank === 'malik' ? {
          ip: u.ip || 'غير معروف', countryCode: u.countryCode || '',
          countryName: u.countryCode || 'غير معروف', flag: flagEmoji(u.countryCode),
          device: u.device || 'غير معروف', lastSeen: u.lastSeen || u.created, email: u.email || '',
        } : {}) })),
      reports: db.reports.slice(-50).reverse(),
      bannedWords: db.bannedWords,
      modLog: db.modLog.slice(-50).reverse(),
    });
  }
  if (action === 'announce') {
    if (me.rank !== 'malik' && me.rank !== 'owner') return res.status(403).json({ error: 'الإعلان للمالك والأونر بس' });
    db.announcement = String(value || '').slice(0, 300); save();
    broadcastAll({ type: 'announcement', text: db.announcement });
    return res.json({ ok: true });
  }
  if (action === 'createRoom') {
    if (me.rank !== 'malik' && me.rank !== 'owner') return res.status(403).json({ error: 'إنشاء الغرف للمالك والأونر بس' });
    const name = cleanNick(req.body.name || value);
    if (!name) return res.status(400).json({ error: 'اكتب اسم الغرفة' });
    const room = { id: 'r' + Date.now(), name,
      topic: String(req.body.topic || ('أهلا بيكم في ' + name)).slice(0, 200), passHash: '', passSalt: '' };
    const rp = String(req.body.password || '');
    if (rp) { room.passSalt = crypto.randomBytes(16).toString('hex'); room.passHash = hashPass(rp, room.passSalt); }
    db.rooms.push(room); save();
    broadcastAll({ type: 'rooms', rooms: publicRooms() });
    return res.json({ ok: true, room: publicRooms().find(r => r.id === room.id) });
  }
  if (action === 'deleteRoom') {
    if (db.rooms.length <= 1) return res.status(400).json({ error: 'لازم تفضل غرفة واحدة على الأقل' });
    db.rooms = db.rooms.filter(r => r.id !== value); save();
    broadcastAll({ type: 'rooms', rooms: publicRooms() });
    return res.json({ ok: true });
  }
  if (action === 'setRoomTopic') {
    const room = db.rooms.find(r => r.id === value);
    if (!room) return res.status(404).json({ error: 'الغرفة مش موجودة' });
    room.topic = String(req.body.topic || '').slice(0, 200); save();
    broadcastAll({ type: 'rooms', rooms: publicRooms() });
    return res.json({ ok: true });
  }
  if (action === 'resolveReport') {
    const r = db.reports.find(x => x.id === value);
    if (r) { r.resolved = true; save(); }
    return res.json({ ok: true });
  }
  if (action === 'setBannedWords') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'الكلمات المحظورة للمالك بس' });
    db.bannedWords = String(value || '').split(/[\n,،]/).map(s => s.trim()).filter(Boolean).slice(0, 200);
    save();
    return res.json({ ok: true, bannedWords: db.bannedWords });
  }
  if (!target) return res.status(404).json({ error: 'العضو مش موجود' });
  if (target.rank === 'malik') return res.status(403).json({ error: 'المالك محمي ومحدش يقدر يمسه' });
  if (RANKS[target.rank].power >= myPower) return res.status(403).json({ error: 'ما تقدرش تتصرف مع رتبة زيك أو أعلى منك' });

  if (action === 'setRank') {
    if (!RANKS[value] || value === 'malik' || value === 'guest') return res.status(400).json({ error: 'رتبة غلط' });
    if (RANKS[value].power >= myPower) return res.status(403).json({ error: 'ما تقدرش ترقي حد لرتبتك أو أعلى' });
    target.rank = value;
  } else if (action === 'mute') {
    target.mutedUntil = Date.now() + (Number(value) || 10) * 60000;
  } else if (action === 'unmute') {
    target.mutedUntil = 0;
  } else if (action === 'ban') {
    target.banned = true; kickUser(target.id, 'اتحظرت من الشات');
  } else if (action === 'unban') {
    target.banned = false;
  } else if (action === 'kick') {
    kickUser(target.id, 'اتطردت من الغرفة');
  } else if (action === 'deleteMember') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'حذف العضوية للمالك بس' });
    db.users = db.users.filter(u => u.id !== target.id);
    kickUser(target.id, 'عضويتك اتحذفت');
  } else if (action === 'grantGold') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح الدهب للمالك بس' });
    target.gold = (target.gold || 0) + (Number(value) || 0);
  } else if (action === 'forcePassChange') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'للمالك بس' });
    target.mustChangePass = true;
    kickUser(target.id, 'الإدارة طلبت تغيير كلمة سرك، سجل دخول وغيرها');
  } else {
    return res.status(400).json({ error: 'إجراء مش معروف' });
  }
  modLog(me, action, target.nick);
  save(); broadcastPresence();
  res.json({ ok: true });
});

app.post('/api/change-password', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const { oldPass, newPass } = req.body || {};
  if (hashPass(String(oldPass || ''), me.salt) !== me.passHash) return res.status(401).json({ error: 'كلمة السر الحالية غلط' });
  if (String(newPass || '').length < 4) return res.status(400).json({ error: 'كلمة السر الجديدة قصيرة' });
  me.salt = crypto.randomBytes(16).toString('hex');
  me.passHash = hashPass(String(newPass), me.salt);
  me.mustChangePass = false;
  save();
  res.json({ ok: true });
});

app.post('/api/delete-account', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  if (me.rank === 'malik') return res.status(403).json({ error: 'المالك ما يقدرش يحذف عضويته' });
  if (hashPass(String(req.body.password || ''), me.salt) !== me.passHash)
    return res.status(401).json({ error: 'كلمة السر غلط' });
  db.users = db.users.filter(u => u.id !== me.id);
  db.friends = db.friends.filter(f => f.a !== me.id && f.b !== me.id);
  save(); kickUser(me.id, 'عضويتك اتحذفت');
  res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcastAll(obj) { for (const c of clients) send(c, obj); }
function broadcastRoom(room, obj) { for (const c of clients) if (c.room === room) send(c, obj); }
function presenceFor(viewer) {
  const seen = new Map();
  for (const c of clients) {
    if (!c.user) continue;
    const u = db.users.find(x => x.id === c.user.id) || c.user;
    if (u.hidden && RANKS[viewer.rank].power < 80 && u.id !== viewer.id) continue;
    seen.set(u.id, { ...publicUser(u), room: c.room });
  }
  return [...seen.values()];
}
function broadcastPresence() {
  for (const c of clients) if (c.user) send(c, { type: 'presence', members: presenceFor(c.user) });
}
function kickUser(userId, reason) {
  for (const c of clients) if (c.user && c.user.id === userId) { send(c, { type: 'kicked', reason }); c.close(); }
}
function sysMsg(room, text) { broadcastRoom(room, { type: 'system', room, text, ts: Date.now() }); }

const MILO_LINES = [
  'نورت يا {n} وجودك عامل جو حلو في الغرفة',
  'أهلا أهلا يا {n} عامل ايه النهارده',
  'يا {n} كلامك دايما بيفتح مواضيع حلوة',
  'حاضر يا {n} ميلو معاك وسامعاك',
  'يا سلام يا {n} دي أحلى دخلة',
];
const MILO_USER = { nick: 'ميلو 🤖', rank: 'member', rankLabel: 'بوت', rankDisplay: 'بوت',
  badge: '🤖', color: '#c2185b', level: 50, avatar: '', fontColor: '', fontSize: 16 };
function miloSay(room, text) {
  broadcastRoom(room, { type: 'msg', id: crypto.randomUUID(), room, from: MILO_USER,
    text, sticker: '', image: '', reactions: {}, ts: Date.now() });
}
function miloReply(room, toNick) {
  const line = MILO_LINES[Math.floor(Math.random() * MILO_LINES.length)].replace('{n}', toNick);
  setTimeout(() => miloSay(room, line), 700);
}

// مسابقة ميلو
const QUIZ = [
  ['ما عاصمة مصر؟', ['القاهرة']], ['ما عاصمة السعودية؟', ['الرياض']],
  ['ما عاصمة سوريا؟', ['دمشق']], ['ما عاصمة العراق؟', ['بغداد']],
  ['ما عاصمة فلسطين؟', ['القدس']], ['كم عدد أيام السنة؟', ['365', '٣٦٥']],
  ['كم عدد ألوان قوس قزح؟', ['7', 'سبعة', '٧']], ['ما أكبر كوكب في المجموعة الشمسية؟', ['المشتري']],
  ['ما أسرع حيوان بري؟', ['الفهد']], ['كم عدد لاعبي فريق كرة القدم في الملعب؟', ['11', '١١', 'احد عشر']],
  ['ما أطول نهر في العالم؟', ['النيل']], ['في أي قارة تقع مصر؟', ['افريقيا', 'أفريقيا']],
  ['ما لون السماء في يوم صافي؟', ['ازرق', 'أزرق', 'الازرق']],
  ['كم ساعة في اليوم؟', ['24', '٢٤']], ['ما أول شهر في السنة الميلادية؟', ['يناير']],
  ['ما الحيوان الملقب بسفينة الصحراء؟', ['الجمل']], ['كم عدد حروف كلمة شات؟', ['3', '٣', 'ثلاثة']],
  ['ما عاصمة الأردن؟', ['عمان', 'عمّان']], ['ما عاصمة الكويت؟', ['الكويت', 'مدينة الكويت']],
  ['ما أكبر محيط في العالم؟', ['الهادي', 'المحيط الهادي']],
];
const quizState = new Map(); // room -> {q, answers, timer}
function normAnswer(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/[ً-ٰٟ]/g, '').replace(/إ|أ|آ/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ');
}
function startQuiz(room, byNick) {
  if (quizState.has(room)) { miloSay(room, 'في مسابقة شغالة دلوقتي يا ' + byNick + ' جاوب عليها الأول'); return; }
  const [q, answers] = QUIZ[Math.floor(Math.random() * QUIZ.length)];
  const timer = setTimeout(() => {
    if (quizState.get(room)?.q === q) {
      quizState.delete(room);
      miloSay(room, 'خلص الوقت ⏰ الإجابة كانت: ' + answers[0] + ' — اللي عايز مسابقة تانية يكتب مسابقة');
    }
  }, 60000);
  quizState.set(room, { q, answers: answers.map(normAnswer), answerText: answers[0], timer });
  miloSay(room, '🎯 مسابقة ميلو! ' + q + ' — أول إجابة صح تكسب 20 نقطة، عندكم دقيقة');
}

// حجر ورقة مقص
const rpsState = new Map(); // key nickA|nickB sorted -> {choices:{}, room}
const RPS_BEATS = { 'حجر': 'مقص', 'ورقة': 'حجر', 'مقص': 'ورقة' };

const GIFTS = { rose: { icon: '🌹', name: 'وردة', price: 5 }, heart: { icon: '❤️', name: 'قلب', price: 10 },
  crown: { icon: '👑', name: 'تاج', price: 50 }, car: { icon: '🚗', name: 'سيارة', price: 200 }, palace: { icon: '🏰', name: 'قصر', price: 500 } };
const REACTIONS = ['❤️','😂','👍','😮','😢','🔥'];

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const user = userByToken(url.searchParams.get('token') || '');
  if (!user || user.banned) { ws.close(); return; }
  captureConn(user, req);
  ws.user = user;
  ws.room = (db.rooms.find(r => !r.passHash) || db.rooms[0]).id;
  clients.add(ws);
  send(ws, { type: 'welcome', user: user.rank === 'guest' ? publicUser(user) : privateUser(user),
    rooms: publicRooms(), announcement: db.announcement || '', songs: db.songs.slice(-30) });
  send(ws, { type: 'history', room: ws.room, messages: db.messages.filter(m => m.room === ws.room).slice(-50) });
  sysMsg(ws.room, `${user.nick} : [ ${rankDisplay(user)} ] has joined the room`);
  if (user.autoWelcome) sysMsg(ws.room, '✋ ' + user.nick + ': ' + user.autoWelcome);
  broadcastPresence();
  if (user.mustChangePass) send(ws, { type: 'system', room: ws.room, text: 'الإدارة طلبت تغيير كلمة سرك من إعدادات حسابك', ts: Date.now() });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const me = db.users.find(u => u.id === ws.user.id) || ws.user;
    ws.user = me;
    if (m.type === 'join') {
      const room = db.rooms.find(r => r.id === m.room);
      if (!room) return;
      if (room.passHash && RANKS[me.rank].power < 80 &&
          hashPass(String(m.password || ''), room.passSalt) !== room.passHash) {
        send(ws, { type: 'error', text: 'الغرفة دي مقفولة بكلمة سر، كلمة السر غلط' });
        send(ws, { type: 'joinDenied', room: room.id });
        return;
      }
      ws.room = room.id;
      send(ws, { type: 'history', room: room.id, messages: db.messages.filter(x => x.room === room.id).slice(-50) });
      sysMsg(room.id, `${me.nick} : [ ${rankDisplay(me)} ] has joined the room`);
      if (me.autoWelcome) sysMsg(room.id, '✋ ' + me.nick + ': ' + me.autoWelcome);
      broadcastPresence();
      return;
    }
    if (m.type === 'typing') { broadcastRoom(ws.room, { type: 'typing', nick: me.nick }); return; }
    if (m.type === 'voice') {
      broadcastAll({ type: 'voice', action: String(m.action || ''), roomId: String(m.roomId || ''),
        title: String(m.title || '').slice(0, 80), target: cleanNick(m.target), from: me.nick, ts: Date.now() });
      return;
    }
    if (m.type === 'live') {
      broadcastAll({ type: 'system', room: ws.room, text: `🔴 ${me.nick} بدأ بث مباشر: ${String(m.title || 'بث مباشر').slice(0, 80)} — افتح قسم البث المباشر للمشاهدة`, ts: Date.now() });
      return;
    }
    if (m.type === 'quiz') { startQuiz(ws.room, me.nick); return; }
    if (m.type === 'rps') {
      if (me.rank === 'guest') { send(ws, { type: 'error', text: 'التحدي للعضو المسجل بس' }); return; }
      const rival = cleanNick(m.to);
      const choice = String(m.choice || '');
      if (!RPS_BEATS[choice] || !rival || rival === me.nick) return;
      const key = [me.nick, rival].sort().join('|');
      let game = rpsState.get(key);
      if (!game) { game = { choices: {}, room: ws.room }; rpsState.set(key, game); }
      game.choices[me.nick] = choice;
      const rivalUser = db.users.find(u => u.nick === rival);
      if (rivalUser) notify(rivalUser.id, 'game', me.nick + ' بيتحداك حجر ورقة مقص ✊');
      sysMsg(ws.room, `✊ ${me.nick} تحدى ${rival} حجر ورقة مقص — ${rival} اختار من زرار التحدي`);
      if (Object.keys(game.choices).length === 2) {
        const [a, b] = Object.keys(game.choices);
        const ca = game.choices[a], cb = game.choices[b];
        let result;
        if (ca === cb) result = `🤝 تعادل! ${a} و${b} اختاروا ${ca}`;
        else {
          const winner = RPS_BEATS[ca] === cb ? a : b;
          const wUser = db.users.find(u => u.nick === winner);
          if (wUser) { wUser.points = (wUser.points || 0) + 10; save(); }
          result = `🏆 ${winner} كسب التحدي! ${a}: ${ca} ضد ${b}: ${cb} وخد 10 نقاط`;
        }
        rpsState.delete(key);
        sysMsg(game.room, result);
        broadcastPresence();
      }
      return;
    }
    if (m.type === 'react') {
      if (me.rank === 'guest') { send(ws, { type: 'error', text: 'التفاعل للعضو المسجل بس' }); return; }
      const msg = db.messages.find(x => x.id === m.msgId);
      if (!msg || !REACTIONS.includes(m.emoji)) return;
      msg.reactions = msg.reactions || {};
      const list = msg.reactions[m.emoji] = msg.reactions[m.emoji] || [];
      const i = list.indexOf(me.nick);
      if (i >= 0) list.splice(i, 1); else list.push(me.nick);
      if (!list.length) delete msg.reactions[m.emoji];
      save();
      broadcastRoom(msg.room, { type: 'msgUpdate', msg });
      return;
    }
    if (m.type === 'edit' || m.type === 'delete') {
      const msg = db.messages.find(x => x.id === m.msgId);
      if (!msg) return;
      const own = msg.from && msg.from.id === me.id;
      const staff = RANKS[me.rank].power >= 80;
      if (m.type === 'edit') {
        if (!own) { send(ws, { type: 'error', text: 'تقدر تعدل رسالتك انت بس' }); return; }
        if (Date.now() - msg.ts > 10 * 60000) { send(ws, { type: 'error', text: 'عدى 10 دقايق، ما ينفعش تعدل الرسالة' }); return; }
        const text = String(m.text || '').slice(0, 1000);
        const hit = bannedHit(text);
        if (hit) { send(ws, { type: 'error', text: 'في كلمة محظورة في رسالتك' }); return; }
        msg.text = text; msg.edited = true;
      } else {
        if (!own && !staff) { send(ws, { type: 'error', text: 'ما تقدرش تحذف رسالة غيرك' }); return; }
        msg.text = ''; msg.sticker = ''; msg.image = ''; msg.deleted = true;
        if (!own) { modLog(me, 'deleteMsg', (msg.from?.nick || '') + ' في ' + msg.room); }
      }
      save();
      broadcastRoom(msg.room, { type: 'msgUpdate', msg });
      return;
    }
    if (['msg', 'whisper', 'private', 'gift'].includes(m.type)) {
      if (me.mutedUntil && me.mutedUntil > Date.now()) { send(ws, { type: 'error', text: 'انت مكتوم مؤقتا من الإدارة' }); return; }
      const text = String(m.text || '').slice(0, 1000);
      const now = Date.now();
      if (m.type === 'msg') {
        if (!text && !m.sticker && !m.image) return;
        if (m.image && String(m.image).length > 2000000) { send(ws, { type: 'error', text: 'الصورة كبيرة أوي' }); return; }
        const hit = bannedHit(text);
        if (hit) { send(ws, { type: 'error', text: 'رسالتك فيها كلمة محظورة من الإدارة وما اتبعتتش' }); return; }
        const msg = { id: crypto.randomUUID(), room: ws.room, from: publicUser(me), text,
          sticker: m.sticker || '', image: m.image || '', reactions: {}, ts: now };
        db.messages.push(msg);
        if (db.messages.length > 2000) db.messages = db.messages.slice(-2000);
        if (me.rank !== 'guest' && now - (me.lastMsgAt || 0) > 5000) { me.points = (me.points || 0) + 2; me.lastMsgAt = now; }
        save();
        broadcastRoom(ws.room, { type: 'msg', ...msg });
        // إجابة المسابقة
        const quiz = quizState.get(ws.room);
        if (quiz && me.rank !== 'guest' && quiz.answers.includes(normAnswer(text))) {
          clearTimeout(quiz.timer);
          quizState.delete(ws.room);
          me.points = (me.points || 0) + 20; save();
          setTimeout(() => miloSay(ws.room, `🎉 صح يا ${me.nick}! الإجابة ${quiz.answerText} وكسبت 20 نقطة`), 400);
          broadcastPresence();
        } else if (normAnswer(text) === 'مسابقه' || text.trim() === 'مسابقة' || text.includes('سؤال اليوم')) {
          startQuiz(ws.room, me.nick);
        } else if (text.includes('ميلو')) miloReply(ws.room, me.nick);
        // إشعار منشن
        for (const u of db.users) {
          if (u.id !== me.id && text.includes('@' + u.nick))
            notify(u.id, 'mention', me.nick + ' ذكرك في الغرفة');
        }
        return;
      }
      if (me.rank === 'guest') { send(ws, { type: 'error', text: 'الهمس والخاص والهدايا للعضو المسجل بس' }); return; }
      const targetNick = cleanNick(m.to);
      const tUser = db.users.find(u => u.nick === targetNick);
      if (tUser && isBlocked(tUser.id, me.id)) { send(ws, { type: 'error', text: targetNick + ' حاظرك' }); return; }
      if (m.type === 'private' && tUser) {
        if (tUser.privateMode === 'closed' && RANKS[me.rank].power < 80) {
          send(ws, { type: 'error', text: targetNick + ' قافل الرسائل الخاصة' }); return;
        }
        if (tUser.privateMode === 'friends' && !areFriends(me.id, tUser.id) && RANKS[me.rank].power < 80) {
          send(ws, { type: 'error', text: targetNick + ' بيستقبل خاص من الأصدقاء بس' }); return;
        }
      }
      const hit = bannedHit(text);
      if (hit && m.type !== 'gift') { send(ws, { type: 'error', text: 'في كلمة محظورة في رسالتك وما اتبعتتش' }); return; }
      const targets = [...clients].filter(c => c.user && c.user.nick === targetNick);
      if (!targets.length && m.type !== 'private') { send(ws, { type: 'error', text: targetNick + ' مش متصل دلوقتي' }); return; }
      if (m.type === 'gift') {
        const g = GIFTS[m.gift];
        if (!g) return;
        if ((me.gold || 0) < g.price) { send(ws, { type: 'error', text: 'دهبك مش كفاية، الهدية دي بـ ' + g.price + ' دهب' }); return; }
        me.gold -= g.price;
        if (tUser) { tUser.gold = (tUser.gold || 0) + g.price;
          notify(tUser.id, 'gift', me.nick + ' أهداك ' + g.name + ' ' + g.icon); }
        save();
        broadcastRoom(ws.room, { type: 'gift', room: ws.room, from: publicUser(me), to: targetNick,
          icon: g.icon, name: g.name, price: g.price, ts: now });
        send(ws, { type: 'me', user: privateUser(me) });
        return;
      }
      const payload = { type: m.type, room: ws.room, from: publicUser(me), to: targetNick, text, ts: now };
      send(ws, payload);
      for (const t of targets) if (t !== ws) send(t, payload);
      if (m.type === 'private' && tUser) notify(tUser.id, 'private', me.nick + ' بعتلك رسالة خاصة');
    }
  });

  ws.on('close', () => { clients.delete(ws); broadcastPresence(); });
});

loadDb().then(() => {
  server.listen(PORT, () => console.log('فلاشوو شات v3 شغال على بورت ' + PORT));
});
