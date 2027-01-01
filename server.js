// فلاشوو شات — نسخة مستقلة تعمل على أي استضافة Node.js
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
  .map((name, i) => ({ id: 'r' + (i + 1), name, topic: 'أهلا بيكم في ' + name }));

let db = { users: [], rooms: DEFAULT_ROOMS, messages: [], privates: [], announcement: '' };
try {
  if (fs.existsSync(DB_FILE)) db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
} catch (e) { console.error('data.json load error', e.message); }
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) { console.error(e.message); }
  }, 300);
}

const sessions = new Map(); // token -> userId (or guest object id)
const guests = new Map();   // guestId -> guest user object
const clients = new Set();  // ws with .user, .room

function hashPass(pass, salt) { return crypto.scryptSync(pass, salt, 64).toString('hex'); }
function newUser(nick, pass, rank) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id: crypto.randomUUID(), nick, rank, salt, passHash: hashPass(pass, salt),
    points: 0, gold: 20, banned: false, mutedUntil: 0, created: Date.now(),
    lastDaily: '', lastMsgAt: 0, color: '', avatar: '',
  };
}
function level(u) { return Math.min(100, Math.floor(Math.sqrt((u.points || 0) / 10)) + 1); }
function rankDisplay(u) {
  // المالك والرتب الإدارية تظهر برقم رتبتها بس، والعضو العادي يظهر مستوى نشاطه
  if (u.rank === 'malik') return 'مالك';
  if (['owner','super','admin','mod'].includes(u.rank)) return RANKS[u.rank].label;
  if (u.rank === 'guest') return 'زائر';
  return 'عضو · مستوى ' + level(u);
}
function publicUser(u) {
  return { id: u.id, nick: u.nick, rank: u.rank, rankLabel: RANKS[u.rank].label,
    rankDisplay: rankDisplay(u),
    badge: RANKS[u.rank].badge, color: u.color || RANKS[u.rank].color,
    points: u.points || 0, gold: u.gold || 0, level: level(u), avatar: u.avatar || '' };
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

const app = express();
app.use(express.json({ limit: '3mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/bootstrap', (req, res) => {
  res.json({
    ownerExists: db.users.some(u => u.rank === 'malik'),
    ownerNick: OWNER_NICK,
    rooms: db.rooms,
    announcement: db.announcement || '',
  });
});

function cleanNick(n) { return String(n || '').trim().slice(0, 30); }

app.post('/api/claim-owner', (req, res) => {
  if (db.users.some(u => u.rank === 'malik')) return res.status(400).json({ error: 'حساب المالك اتعمل خلاص' });
  const nick = cleanNick(req.body.nick) || OWNER_NICK;
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.status(400).json({ error: 'كلمة السر قصيرة، خليها 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم' });
  const u = newUser(nick, pass, 'malik');
  db.users.push(u); save();
  res.json({ token: issueToken(u.id), user: publicUser(u) });
});

app.post('/api/register', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  if (!nick || pass.length < 4) return res.status(400).json({ error: 'اكتب اسم وكلمة سر 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم، اختار غيره' });
  const u = newUser(nick, pass, 'member');
  dailyGold(u);
  db.users.push(u); save();
  res.json({ token: issueToken(u.id), user: publicUser(u) });
});

app.post('/api/login', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  const u = db.users.find(x => x.nick === nick);
  if (!u || hashPass(pass, u.salt) !== u.passHash) return res.status(401).json({ error: 'الاسم أو كلمة السر غلط' });
  if (u.banned) return res.status(403).json({ error: 'حسابك محظور من الإدارة' });
  dailyGold(u);
  res.json({ token: issueToken(u.id), user: publicUser(u) });
});

app.post('/api/guest', (req, res) => {
  const nick = cleanNick(req.body.nick);
  if (!nick) return res.status(400).json({ error: 'اكتب اسمك' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده عضوية مسجلة، سجل دخول أو غير الاسم' });
  const g = { id: 'guest-' + crypto.randomUUID(), nick, rank: 'guest', points: 0, gold: 0, color: '', avatar: '' };
  guests.set(g.id, g);
  res.json({ token: issueToken(g.id), user: publicUser(g) });
});

function auth(req, res) {
  const u = userByToken(req.headers['x-token'] || '');
  if (!u) { res.status(401).json({ error: 'سجل دخول الأول' }); return null; }
  return u;
}

// لوحة الإدارة: كل الإجراءات محمية بترتيب الرتب على السيرفر
app.post('/api/admin', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const myPower = RANKS[me.rank].power;
  if (myPower < 80) return res.status(403).json({ error: 'دي صلاحية إدارة بس' });
  const { action, targetId, value } = req.body || {};
  const target = db.users.find(u => u.id === targetId);

  if (action === 'list') {
    return res.json({ users: db.users.map(u => ({ ...publicUser(u), banned: u.banned, muted: u.mutedUntil > Date.now() })) });
  }
  if (action === 'announce') {
    if (me.rank !== 'malik' && me.rank !== 'owner') return res.status(403).json({ error: 'الإعلان للمالك والأونر بس' });
    db.announcement = String(value || '').slice(0, 300); save();
    broadcastAll({ type: 'announcement', text: db.announcement });
    return res.json({ ok: true });
  }
  if (action === 'createRoom') {
    const name = cleanNick(value);
    if (!name) return res.status(400).json({ error: 'اكتب اسم الغرفة' });
    const room = { id: 'r' + Date.now(), name, topic: 'أهلا بيكم في ' + name };
    db.rooms.push(room); save();
    broadcastAll({ type: 'rooms', rooms: db.rooms });
    return res.json({ ok: true, room });
  }
  if (action === 'deleteRoom') {
    if (db.rooms.length <= 1) return res.status(400).json({ error: 'لازم تفضل غرفة واحدة على الأقل' });
    db.rooms = db.rooms.filter(r => r.id !== value); save();
    broadcastAll({ type: 'rooms', rooms: db.rooms });
    return res.json({ ok: true });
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
    // نفرض تغيير كلمة السر عند الدخول الجاي من غير ما المالك يعرفها أو يدخل بالعضوية
    target.mustChangePass = true;
    kickUser(target.id, 'الإدارة طلبت تغيير كلمة سرك، سجل دخول وغيرها');
  } else {
    return res.status(400).json({ error: 'إجراء مش معروف' });
  }
  save();
  broadcastPresence();
  res.json({ ok: true });
});

app.post('/api/change-password', (req, res) => {
  const me = auth(req, res); if (!me) return;
  if (me.rank === 'guest') return res.status(400).json({ error: 'الزائر مالوش كلمة سر' });
  const { oldPass, newPass } = req.body || {};
  if (hashPass(String(oldPass || ''), me.salt) !== me.passHash) return res.status(401).json({ error: 'كلمة السر الحالية غلط' });
  if (String(newPass || '').length < 4) return res.status(400).json({ error: 'كلمة السر الجديدة قصيرة' });
  me.salt = crypto.randomBytes(16).toString('hex');
  me.passHash = hashPass(String(newPass), me.salt);
  me.mustChangePass = false;
  save();
  res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcastAll(obj) { for (const c of clients) send(c, obj); }
function broadcastRoom(room, obj) { for (const c of clients) if (c.room === room) send(c, obj); }
function presenceList() {
  const seen = new Map();
  for (const c of clients) if (c.user) seen.set(c.user.id, { ...publicUser(c.user), room: c.room });
  return [...seen.values()];
}
function broadcastPresence() { broadcastAll({ type: 'presence', members: presenceList() }); }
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
function miloReply(room, toNick) {
  const line = MILO_LINES[Math.floor(Math.random() * MILO_LINES.length)].replace('{n}', toNick);
  setTimeout(() => {
    broadcastRoom(room, { type: 'msg', room, from: { nick: 'ميلو 🤖', rank: 'member', rankLabel: 'بوت', rankDisplay: 'بوت', badge: '🤖', color: '#c2185b', level: 50 }, text: line, ts: Date.now() });
  }, 700);
}

const GIFTS = { rose: { icon: '🌹', name: 'وردة', price: 5 }, heart: { icon: '❤️', name: 'قلب', price: 10 },
  crown: { icon: '👑', name: 'تاج', price: 50 }, car: { icon: '🚗', name: 'سيارة', price: 200 }, palace: { icon: '🏰', name: 'قصر', price: 500 } };

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const user = userByToken(url.searchParams.get('token') || '');
  if (!user || user.banned) { ws.close(); return; }
  ws.user = user;
  ws.room = db.rooms[0].id;
  clients.add(ws);
  send(ws, { type: 'welcome', user: publicUser(user), rooms: db.rooms, announcement: db.announcement || '' });
  send(ws, { type: 'history', room: ws.room, messages: db.messages.filter(m => m.room === ws.room).slice(-50) });
  sysMsg(ws.room, `${user.nick} : [ ${rankDisplay(user)} ] has joined the room`);
  broadcastPresence();
  if (user.mustChangePass) send(ws, { type: 'system', room: ws.room, text: 'الإدارة طلبت تغيير كلمة سرك من إعدادات حسابك', ts: Date.now() });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const me = ws.user;
    if (m.type === 'join') {
      const room = db.rooms.find(r => r.id === m.room);
      if (!room) return;
      ws.room = room.id;
      send(ws, { type: 'history', room: room.id, messages: db.messages.filter(x => x.room === room.id).slice(-50) });
      sysMsg(room.id, `${me.nick} : [ ${rankDisplay(me)} ] has joined the room`);
      broadcastPresence();
      return;
    }
    if (m.type === 'typing') { broadcastRoom(ws.room, { type: 'typing', nick: me.nick }); return; }
    if (m.type === 'voice') {
      // إشارات غرف البث الصوتي: بدء بث، رفع إيد، قبول متحدث، كتم/إنزال من المسرح
      broadcastAll({ type: 'voice', action: String(m.action || ''), roomId: String(m.roomId || ''),
        title: String(m.title || '').slice(0, 80), target: cleanNick(m.target), from: me.nick, ts: Date.now() });
      return;
    }
    if (m.type === 'live') {
      broadcastAll({ type: 'system', room: ws.room, text: `🔴 ${me.nick} بدأ بث مباشر: ${String(m.title || 'بث مباشر').slice(0, 80)} — افتح قسم البث المباشر للمشاهدة`, ts: Date.now() });
      return;
    }
    if (['msg', 'whisper', 'private', 'gift'].includes(m.type)) {
      if (me.mutedUntil && me.mutedUntil > Date.now()) { send(ws, { type: 'error', text: 'انت مكتوم مؤقتا من الإدارة' }); return; }
      const text = String(m.text || '').slice(0, 1000);
      const now = Date.now();
      if (m.type === 'msg') {
        if (!text && !m.sticker && !m.image) return;
        if (m.image && String(m.image).length > 2000000) { send(ws, { type: 'error', text: 'الصورة كبيرة أوي' }); return; }
        const msg = { id: crypto.randomUUID(), room: ws.room, from: publicUser(me), text,
          sticker: m.sticker || '', image: m.image || '', ts: now };
        db.messages.push(msg);
        if (db.messages.length > 2000) db.messages = db.messages.slice(-2000);
        if (me.rank !== 'guest' && now - (me.lastMsgAt || 0) > 5000) { me.points = (me.points || 0) + 2; me.lastMsgAt = now; }
        save();
        broadcastRoom(ws.room, { type: 'msg', ...msg });
        if (text.includes('ميلو')) miloReply(ws.room, me.nick);
        return;
      }
      // همس / خاص / هدية: للعضو المسجل بس
      if (me.rank === 'guest') { send(ws, { type: 'error', text: 'الهمس والخاص والهدايا للعضو المسجل بس' }); return; }
      const targetNick = cleanNick(m.to);
      const targets = [...clients].filter(c => c.user && c.user.nick === targetNick);
      if (!targets.length) { send(ws, { type: 'error', text: targetNick + ' مش متصل دلوقتي' }); return; }
      if (m.type === 'gift') {
        const g = GIFTS[m.gift];
        if (!g) return;
        if ((me.gold || 0) < g.price) { send(ws, { type: 'error', text: 'دهبك مش كفاية، الهدية دي بـ ' + g.price + ' دهب' }); return; }
        me.gold -= g.price;
        const tUser = db.users.find(u => u.nick === targetNick);
        if (tUser) tUser.gold = (tUser.gold || 0) + g.price;
        save();
        broadcastRoom(ws.room, { type: 'gift', room: ws.room, from: publicUser(me), to: targetNick,
          icon: g.icon, name: g.name, price: g.price, ts: now });
        send(ws, { type: 'me', user: publicUser(me) });
        return;
      }
      const payload = { type: m.type, room: ws.room, from: publicUser(me), to: targetNick, text, ts: now };
      send(ws, payload);
      for (const t of targets) if (t !== ws) send(t, payload);
    }
  });

  ws.on('close', () => { clients.delete(ws); broadcastPresence(); });
});

server.listen(PORT, () => console.log('فلاشوو شات شغال على بورت ' + PORT));
