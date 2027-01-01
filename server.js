// فلاشوو شات v3.1 — مشروع المجتمع الذكي (نسخة مستقلة تعمل على أي استضافة Node.js)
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
  return { users: [], rooms: DEFAULT_ROOMS.map(r=>({...r,closed:false})), messages: [], privates: [], announcement: '',
    friends: [], blocks: [], reports: [], bannedWords: [], notifications: [], songs: [], modLog: [],
    sessions: [], guestBans: [], settings: { allowGuests: true, miloEnabled: true } };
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
      else if (fs.existsSync(DB_FILE)) {
        // ترحيل أول مرة: بيانات JSON المحلية تنتقل لقاعدة PostgreSQL
        db = Object.assign(freshDb(), JSON.parse(fs.readFileSync(DB_FILE,'utf8')));
        await pgPool.query('INSERT INTO app_state(id,data) VALUES(1,$1)',[JSON.stringify(db)]);
        console.log('اترحلت بيانات data.json لقاعدة PostgreSQL');
      }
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
    streak: 0, lastLoginDay: '', achievements: [], weeklyPoints: 0, weekKey: '',
    dailyChallenge: null, stats: { quizWins: 0, songs: 0, rpsWins: 0, logins: 0 },
  };
}
const MALIK_GOLD_CAP = 1000000; // حد أقصى لمنحة دهب واحدة من المالك
function isMalik(u) { return !!u && u.rank === 'malik'; }
// كنز المالك لا ينتهي: رصيده ∞ دايما، ما بيتصرفش منه ولا بيخلص
function goldOf(u) { return isMalik(u) ? '∞' : (u.gold || 0); }
function canAfford(u, price) { return isMalik(u) || (u.gold || 0) >= price; }
function spendGold(u, price) { if (!isMalik(u)) u.gold = (u.gold || 0) - price; }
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
    points: u.points || 0, gold: goldOf(u), goldInfinite: isMalik(u),
    goldLabel: isMalik(u) ? '∞ كنز لا ينتهي' : String(u.gold || 0), level: level(u), avatar: u.avatar || '',
    bio: u.bio || '', country: u.country || '', countryCode: u.countryCode || '',
    flag: flagEmoji(u.countryCode), statusText: u.statusText || '',
    fontColor: u.fontColor || '', fontSize: u.fontSize || 16,
    achievements: u.achievements || [], streak: u.streak || 0 };
}
function privateUser(u) {
  return { ...publicUser(u), email: u.email || '', nameColor: u.nameColor || '',
    hidden: !!u.hidden, privateMode: u.privateMode || 'all',
    autoWelcome: u.autoWelcome || '', sounds: u.sounds !== false, dark: !!u.dark,
    dailyChallenge: u.dailyChallenge || null, stats: u.stats || {}, weeklyPoints: u.weeklyPoints || 0 };
}
function dayKey(d=new Date()){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
}
function weekKey(d=new Date()){
  const t=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));
  const day=(t.getUTCDay()+6)%7; t.setUTCDate(t.getUTCDate()-day+3);
  const first=new Date(Date.UTC(t.getUTCFullYear(),0,4));
  const wk=1+Math.round(((t-first)/86400000-3+((first.getUTCDay()+6)%7))/7);
  return t.getUTCFullYear()+'-W'+wk;
}
const ACHIEVEMENTS={
  first_login:{icon:'🌟',name:'أول دخول'}, streak7:{icon:'🔥',name:'7 أيام ورا بعض'},
  quiz_winner:{icon:'🎯',name:'بطل المسابقة'}, song_star:{icon:'🎵',name:'نجم الأغاني'},
  rps_champ:{icon:'✊',name:'بطل التحدي'}, challenge_done:{icon:'🏅',name:'أنجز تحدي اليوم'},
};
function grantAchievement(u,id){
  u.achievements=u.achievements||[];
  if(u.achievements.includes(id)||!ACHIEVEMENTS[id])return false;
  u.achievements.push(id);
  notify(u.id,'achievement','🏆 إنجاز جديد: '+ACHIEVEMENTS[id].icon+' '+ACHIEVEMENTS[id].name);
  return true;
}
function addPoints(u,n){
  if(!u||u.rank==='guest')return;
  const wk=weekKey();
  if(u.weekKey!==wk){u.weekKey=wk;u.weeklyPoints=0;}
  u.points=(u.points||0)+n; u.weeklyPoints=(u.weeklyPoints||0)+n;
}
const CHALLENGES=[
  {type:'quiz',label:'اكسب مسابقة ميلو 🎯'}, {type:'song',label:'اطلب أغنية 🎵'},
  {type:'rps',label:'اكسب تحدي حجر ورقة مقص ✊'},
];
function dailyCheck(u){
  if(!u||u.rank==='guest')return null;
  u.stats=u.stats||{quizWins:0,songs:0,rpsWins:0,logins:0};
  const today=dayKey();
  if(u.lastLoginDay===today)return null;
  const yesterday=dayKey(new Date(Date.now()-86400000));
  u.streak=(u.lastLoginDay===yesterday)?(u.streak||0)+1:1;
  u.lastLoginDay=today; u.lastDaily=today; u.stats.logins=(u.stats.logins||0)+1;
  const bonus=5+Math.min(20,(u.streak-1)*2);
  if(!isMalik(u)) u.gold=(u.gold||0)+bonus;
  const idx=Math.abs([...today].reduce((a,c)=>a+c.charCodeAt(0),0))%CHALLENGES.length;
  u.dailyChallenge={day:today,...CHALLENGES[idx],done:false};
  grantAchievement(u,'first_login');
  if(u.streak>=7)grantAchievement(u,'streak7');
  notify(u.id,'daily', isMalik(u) ? '👑 كنزك ∞ لا ينتهي · سلسلة '+u.streak+' يوم · تحدي اليوم: '+u.dailyChallenge.label : '🎁 مكافأة دخول اليوم '+bonus+' دهب · سلسلة '+u.streak+' يوم · تحدي اليوم: '+u.dailyChallenge.label);
  save();
  return {bonus,streak:u.streak,challenge:u.dailyChallenge};
}
function dailyGold(u){ return dailyCheck(u); }
function completeChallenge(u,type,room){
  if(!u||u.rank==='guest'||!u.dailyChallenge)return false;
  if(u.dailyChallenge.day!==dayKey()||u.dailyChallenge.type!==type||u.dailyChallenge.done)return false;
  u.dailyChallenge.done=true; addPoints(u,30); if(!isMalik(u)) u.gold=(u.gold||0)+10;
  grantAchievement(u,'challenge_done');
  notify(u.id,'challenge','🏅 أنجزت تحدي اليوم! +30 نقطة و+10 دهب');
  if(room&&(!db.settings||db.settings.miloEnabled!==false))
    setTimeout(()=>miloSay(room,'🏅 '+u.nick+' أنجز تحدي اليوم وخد 30 نقطة و10 دهب، مين اللي بعده؟'),900);
  save(); return true;
}
function tokenHash(t){ return crypto.createHash('sha256').update(String(t||'')).digest('hex'); }
function issueToken(userId) {
  const t = crypto.randomBytes(32).toString('hex');
  sessions.set(t, userId);
  if (!String(userId).startsWith('guest-')) {
    db.sessions = (db.sessions||[]).filter(x=>x.expires>Date.now());
    db.sessions.push({ hash: tokenHash(t), userId, created: Date.now(), expires: Date.now()+30*24*3600*1000 });
    save();
  }
  return t;
}
function userByToken(t) {
  if (!t) return null;
  let id = sessions.get(t);
  if (!id) {
    const rec = (db.sessions||[]).find(x=>x.hash===tokenHash(t) && x.expires>Date.now());
    if (rec) { id = rec.userId; sessions.set(t,id); }
  }
  if (!id) return null;
  const u = db.users.find(u => u.id === id) || guests.get(id) || null;
  if (u && u.banned) return null;
  return u;
}
function revokeToken(t){
  sessions.delete(t);
  db.sessions=(db.sessions||[]).filter(x=>x.hash!==tokenHash(t)); save();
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
  return db.rooms.map(r => ({ id: r.id, name: r.name, topic: r.topic || '', locked: !!r.passHash, closed: !!r.closed }));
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
    rooms: publicRooms(), announcement: db.announcement || '', version: 'v3.1',
    allowGuests: !db.settings || db.settings.allowGuests!==false });
});

app.post('/api/claim-owner', (req, res) => {
  if (db.users.some(u => u.rank === 'malik')) return res.status(400).json({ error: 'حساب المالك اتعمل خلاص' });
  const nick = cleanNick(req.body.nick) || OWNER_NICK;
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.status(400).json({ error: 'كلمة السر قصيرة، خليها 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم' });
  const u = newUser(nick, pass, 'malik');
  captureConn(u, req);
  db.users.push(u); const daily=dailyCheck(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u), daily });
});

app.post('/api/register', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  if (!nick || pass.length < 4) return res.status(400).json({ error: 'اكتب اسم وكلمة سر 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم، اختار غيره' });
  const u = newUser(nick, pass, 'member');
  captureConn(u, req);
  db.users.push(u); const daily=dailyCheck(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u), daily });
});

app.post('/api/login', (req, res) => {
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  const u = db.users.find(x => x.nick === nick);
  if (!u || hashPass(pass, u.salt) !== u.passHash) return res.status(401).json({ error: 'الاسم أو كلمة السر غلط' });
  if (u.banned) return res.status(403).json({ error: 'حسابك محظور من الإدارة' });
  captureConn(u, req); const daily=dailyCheck(u); save();
  res.json({ token: issueToken(u.id), user: privateUser(u), daily });
});

app.post('/api/guest', (req, res) => {
  if (db.settings && db.settings.allowGuests===false)
    return res.status(403).json({ error: 'دخول الزوار مقفول من الإدارة دلوقتي، سجل عضوية' });
  const nick = cleanNick(req.body.nick);
  if (!nick) return res.status(400).json({ error: 'اكتب اسمك' });
  const ip = String(req.headers['x-forwarded-for']||'').split(',')[0].trim() || req.socket?.remoteAddress || '';
  if ((db.guestBans||[]).some(b=>b.nick===nick || (b.ip && ip && b.ip===ip)))
    return res.status(403).json({ error: 'انت محظور من الشات' });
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
function meHandler(req,res){
  const me = auth(req,res); if(!me) return;
  captureConn(me,req);
  const daily=dailyCheck(me);
  res.json({ user: me.rank==='guest'?publicUser(me):privateUser(me), daily });
}
app.post('/api/me', meHandler);
app.get('/api/me', meHandler);
app.post('/api/logout', (req,res)=>{ revokeToken(req.headers['x-token']||''); res.json({ok:true}); });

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

const songRate = new Map();
// طلبات الأغاني — متاحة لأي يوزر حتى الزائر
app.post('/api/songs', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const { action } = req.body || {};
  if (action === 'request') {
    const title = String(req.body.title || '').slice(0, 120);
    const url = String(req.body.url || '').slice(0, 300);
    if (!title && !url) return res.status(400).json({ error: 'اكتب اسم الأغنية أو رابط يوتيوب' });
    if (bannedHit(title+' '+url)) return res.status(400).json({ error: 'في كلمة محظورة في طلب الأغنية' });
    const key = me.id || me.nick;
    const last = songRate.get(key)||0;
    if (Date.now()-last < 60000) return res.status(429).json({ error: 'استنى دقيقة بين كل طلب أغنية والتاني' });
    songRate.set(key, Date.now());
    if(me.rank!=='guest'){ me.stats=me.stats||{}; me.stats.songs=(me.stats.songs||0)+1;
      if(me.stats.songs>=5)grantAchievement(me,'song_star');
      completeChallenge(me,'song',null); }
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

const MILO_EVENTS=[
  {day:'الأحد',name:'سهرة الأغاني 🎵',desc:'اطلب أغنيتك المفضلة من أيقونة يوتيوب أو طلبات الأغاني'},
  {day:'الاثنين',name:'مسابقة ميلو الكبيرة 🎯',desc:'أسئلة سريعة ونقاط مضاعفة للفائز الأول'},
  {day:'الثلاثاء',name:'تحدي حجر ورقة مقص ✊',desc:'اتحدى صاحبك والفائز ياخد نقاط'},
  {day:'الأربعاء',name:'ليلة الهدايا 🎁',desc:'ابعت هدية دهب لحد بتحبه'},
  {day:'الخميس',name:'سهرة الخميس 🌙',desc:'مسابقة وأغاني وجو حلو في العامة'},
  {day:'الجمعة',name:'جمعة الأصدقاء 🤝',desc:'ضيف أصحابك جداد واكسب نقاط'},
  {day:'السبت',name:'بطولة الأسبوع 🏆',desc:'شوف ترتيبك في لوحة الصدارة الأسبوعية'},
];
function todayEvent(){
  const wd=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Riyadh',weekday:'short'}).format(new Date());
  const map={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6};
  return MILO_EVENTS[map[wd]??0];
}
app.post('/api/leaderboard',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  const wk=weekKey();
  db.users.forEach(u=>{ if(u.weekKey!==wk){u.weekKey=wk;u.weeklyPoints=0;} });
  const pub=u=>({...publicUser(u),weeklyPoints:u.weeklyPoints||0});
  const by=k=>db.users.filter(u=>u.rank!=='guest' && !(k==='gold'&&u.rank==='malik')).slice().sort((a,b)=>(b[k]||0)-(a[k]||0)).slice(0,10).map(pub);
  res.json({ week:wk, weekly:by('weeklyPoints'), points:by('points'), gold:by('gold'),
    event:todayEvent(), schedule:MILO_EVENTS,
    me: me.rank==='guest'?null:{streak:me.streak||0,dailyChallenge:me.dailyChallenge||null,
      achievements:(me.achievements||[]).map(id=>({id,...ACHIEVEMENTS[id]})),
      weeklyPoints:me.weeklyPoints||0} });
});

// بحث يوتيوب بالاسم من غير مفتاح API
const ytCache=new Map(); const ytRate=new Map();
function parseYouTubeSearch(html){
  const m=String(html).match(/var ytInitialData = (\{.*?\});<\/script>/s) ||
          String(html).match(/ytInitialData"\]\s*=\s*(\{.*?\});/s);
  const out=[]; const seen=new Set();
  const walk=o=>{
    if(!o||typeof o!=='object'||out.length>=12)return;
    if(o.videoRenderer&&o.videoRenderer.videoId){
      const v=o.videoRenderer, id=v.videoId;
      if(/^[\w-]{6,20}$/.test(id)&&!seen.has(id)){
        seen.add(id);
        const title=(v.title?.runs||[]).map(r=>r.text).join('')||v.title?.simpleText||'';
        const channel=(v.ownerText?.runs||[]).map(r=>r.text).join('')||'';
        const duration=v.lengthText?.simpleText||'';
        const thumbs=v.thumbnail?.thumbnails||[];
        out.push({id,title:title.slice(0,160),channel:channel.slice(0,80),duration,
          thumb:thumbs.length?thumbs[thumbs.length-1].url:('https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'),
          url:'https://www.youtube.com/watch?v='+id});
      }
    }
    for(const k of Object.keys(o))walk(o[k]);
  };
  if(m){ try{walk(JSON.parse(m[1]));}catch(e){} }
  if(!out.length){ // fallback regex
    const re=/"videoId":"([\w-]{6,20})"/g; let x;
    while((x=re.exec(String(html)))&&out.length<8){
      if(seen.has(x[1]))continue; seen.add(x[1]);
      out.push({id:x[1],title:'فيديو يوتيوب',channel:'',duration:'',
        thumb:'https://i.ytimg.com/vi/'+x[1]+'/hqdefault.jpg',
        url:'https://www.youtube.com/watch?v='+x[1]});
    }
  }
  return out.slice(0,8);
}
app.post('/api/youtube-search',async(req,res)=>{
  const me=auth(req,res); if(!me)return;
  const q=String(req.body.q||'').trim().slice(0,120);
  if(!q)return res.status(400).json({error:'اكتب اسم الأغنية'});
  if(bannedHit(q))return res.status(400).json({error:'في كلمة محظورة في البحث'});
  const key=me.id||me.nick, now=Date.now();
  const hits=(ytRate.get(key)||[]).filter(t=>now-t<60000);
  if(hits.length>=15)return res.status(429).json({error:'بحثت كتير، استنى دقيقة'});
  hits.push(now); ytRate.set(key,hits);
  const cached=ytCache.get(q.toLowerCase());
  if(cached&&now-cached.ts<300000)return res.json({results:cached.results,cached:true});
  try{
    let html;
    if(process.env.YOUTUBE_FIXTURE_FILE){
      html=fs.readFileSync(process.env.YOUTUBE_FIXTURE_FILE,'utf8');
    }else{
      const ctrl=new AbortController(); const to=setTimeout(()=>ctrl.abort(),7000);
      const r=await fetch('https://www.youtube.com/results?search_query='+encodeURIComponent(q),
        {headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
          'Accept-Language':'ar-EG,ar;q=0.9','Cookie':'CONSENT=YES+1; SOCS=CAI'},signal:ctrl.signal});
      clearTimeout(to);
      if(!r.ok)throw new Error('youtube '+r.status);
      html=await r.text();
    }
    const results=parseYouTubeSearch(html);
    if(!results.length)return res.status(502).json({error:'يوتيوب ما ردش بنتائج دلوقتي، جرب تاني أو الصق رابط'});
    ytCache.set(q.toLowerCase(),{ts:now,results});
    res.json({results});
  }catch(e){
    res.status(502).json({error:'بحث يوتيوب مش متاح دلوقتي، جرب تاني أو الصق رابط الأغنية'});
  }
});

// نسخة احتياطية للمالك
app.get('/api/backup', (req, res) => {
  const me = userByToken(req.headers['x-token'] || req.query.token || '');
  if (!me || me.rank !== 'malik') return res.status(403).json({ error: 'النسخة الاحتياطية للمالك بس' });
  res.setHeader('Content-Disposition', 'attachment; filename="flashoo-chat-backup.json"');
  res.json({ exportedAt: new Date().toISOString(), version: 'v3.1', db: {...db, sessions: []} });
});

app.post('/api/restore',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  if(me.rank!=='malik')return res.status(403).json({error:'الاستعادة للمالك بس'});
  const incoming=(req.body&&(req.body.db||req.body))||null;
  if(!incoming||!Array.isArray(incoming.users)||!Array.isArray(incoming.rooms)||!incoming.rooms.length)
    return res.status(400).json({error:'ملف النسخة الاحتياطية مش صالح'});
  if(!incoming.users.some(u=>u.rank==='malik'))
    return res.status(400).json({error:'النسخة مافيهاش حساب مالك، الاستعادة اترفضت'});
  const mySessions=(db.sessions||[]).filter(x=>x.userId===me.id);
  db=Object.assign(freshDb(),incoming);
  db.sessions=mySessions; normalizeDb();
  modLog(me,'restoreBackup','users:'+db.users.length);
  save();
  broadcastAll({type:'rooms',rooms:publicRooms()});
  broadcastAll({type:'announcement',text:db.announcement||''});
  broadcastPresence();
  res.json({ok:true,users:db.users.length,rooms:db.rooms.length});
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
      settings: db.settings||{allowGuests:true,miloEnabled:true},
      rooms: publicRooms(),
      onlineGuests: [...guests.values()].filter(g=>[...clients].some(c=>c.user&&c.user.id===g.id))
        .map(g=>({id:g.id,nick:g.nick,rank:'guest',muted:(g.mutedUntil||0)>Date.now(),
          ...(me.rank==='malik'?{ip:g.ip||'غير معروف'}:{})})),
      bannedUsers: db.users.filter(u=>u.banned).map(u=>({id:u.id,nick:u.nick,rank:u.rank})),
      guestBans: db.guestBans||[],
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
  if (action === 'renameRoom' || action === 'setRoomPassword' || action === 'toggleRoomClosed' || action === 'clearRoom') {
    if (myPower < 90) return res.status(403).json({ error: 'دي للادمن فأعلى' });
    const room = db.rooms.find(r=>r.id===value);
    if (!room) return res.status(404).json({ error: 'الغرفة مش موجودة' });
    if (action==='renameRoom'){ const n=cleanNick(req.body.name); if(!n) return res.status(400).json({error:'اكتب اسم الغرفة'}); room.name=n; }
    if (action==='setRoomPassword'){ const rp=String(req.body.password||'');
      if(rp){room.passSalt=crypto.randomBytes(16).toString('hex');room.passHash=hashPass(rp,room.passSalt);}
      else {room.passHash='';room.passSalt='';} }
    if (action==='toggleRoomClosed'){ room.closed=!room.closed;
      if(room.closed) for(const c of clients) if(c.room===room.id && RANKS[c.user.rank].power<80){
        send(c,{type:'error',text:'الغرفة اتقفلت مؤقتا من الإدارة'}); }
    }
    if (action==='clearRoom'){ db.messages=db.messages.filter(m=>m.room!==room.id);
      broadcastRoom(room.id,{type:'clearRoom',room:room.id}); }
    modLog(me,action,room.name); save(); broadcastAll({type:'rooms',rooms:publicRooms()});
    return res.json({ok:true,rooms:publicRooms()});
  }
  if (action === 'setSettings') {
    if (me.rank!=='malik' && me.rank!=='owner') return res.status(403).json({error:'دي للمالك والأونر بس'});
    db.settings = Object.assign({allowGuests:true,miloEnabled:true}, db.settings||{});
    if (req.body.allowGuests!==undefined) db.settings.allowGuests=!!req.body.allowGuests;
    if (req.body.miloEnabled!==undefined) db.settings.miloEnabled=!!req.body.miloEnabled;
    modLog(me,'setSettings',JSON.stringify(db.settings)); save();
    broadcastAll({type:'settings',settings:db.settings});
    return res.json({ok:true,settings:db.settings});
  }
  if (action === 'unbanGuest') {
    db.guestBans=(db.guestBans||[]).filter(b=>b.id!==value && b.nick!==value);
    modLog(me,'unbanGuest',String(value)); save(); return res.json({ok:true});
  }
  // إجراءات على زائر متصل (كتم/طرد/حظر بالاسم والآي بي)
  const guestTarget = !target ? [...guests.values()].find(g=>g.id===targetId || g.nick===cleanNick(req.body.targetNick)) : null;
  if (guestTarget && ['mute','unmute','kick','ban'].includes(action)) {
    if (action==='mute') guestTarget.mutedUntil=Date.now()+(Number(value)||10)*60000;
    if (action==='unmute') guestTarget.mutedUntil=0;
    if (action==='kick') kickUser(guestTarget.id,'اتطردت من الغرفة');
    if (action==='ban'){ db.guestBans=db.guestBans||[];
      db.guestBans.push({id:crypto.randomUUID(),nick:guestTarget.nick,ip:guestTarget.ip||'',by:me.nick,ts:Date.now()});
      kickUser(guestTarget.id,'اتحظرت من الشات'); }
    modLog(me,action+'Guest',guestTarget.nick); save(); broadcastPresence();
    return res.json({ok:true});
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
    target.banned = true; db.sessions=(db.sessions||[]).filter(x=>x.userId!==target.id); kickUser(target.id, 'اتحظرت من الشات');
  } else if (action === 'unban') {
    target.banned = false;
  } else if (action === 'kick') {
    kickUser(target.id, 'اتطردت من الغرفة');
  } else if (action === 'deleteMember') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'حذف العضوية للمالك بس' });
    db.users = db.users.filter(u => u.id !== target.id);
    db.sessions=(db.sessions||[]).filter(x=>x.userId!==target.id);
    kickUser(target.id, 'عضويتك اتحذفت');
  } else if (action === 'grantGold') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح الدهب للمالك بس' });
    // من كنز المالك ∞: المنحة ما بتتخصمش منه أبدا، وبحد أقصى للمنحة الواحدة
    let amount = Math.floor(Number(value) || 0);
    if (!Number.isFinite(amount) || amount === 0) return res.status(400).json({ error: 'اكتب كمية دهب صح' });
    amount = Math.max(-MALIK_GOLD_CAP, Math.min(MALIK_GOLD_CAP, amount));
    target.gold = Math.max(0, (target.gold || 0) + amount);
    notify(target.id, 'gold', amount > 0 ? '👑 المالك منحك ' + amount + ' دهب من كنزه' : '👑 المالك عدّل رصيد دهبك بـ ' + amount);
    modLog(me, 'grantGold', target.nick + ' ' + (amount > 0 ? '+' : '') + amount + ' دهب');
  } else if (action === 'grantPoints') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح النقاط للمالك بس' });
    target.points = Math.max(0,(target.points||0)+(Number(value)||0));
  } else if (action === 'setLevel') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'تعديل المستوى للمالك بس' });
    const lv = Math.min(100,Math.max(1,Number(value)||1));
    target.points = (lv-1)*(lv-1)*10;
  } else if (action === 'renameMember') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'تغيير الاسم للمالك بس' });
    const n = cleanNick(value);
    if (!n || db.users.some(u=>u.nick===n && u.id!==target.id)) return res.status(400).json({error:'الاسم فاضي أو مستخدم'});
    target.nick = n;
  } else if (action === 'forceLogout') {
    db.sessions=(db.sessions||[]).filter(x=>x.userId!==target.id);
    kickUser(target.id,'الإدارة سجلت خروجك');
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
  'وحشتنا يا {n} الغرفة كانت مستنياك',
  'يا {n} جاي في وقتك، السهرة لسه بادئة',
  'منور يا {n} قولنا آخر أخبارك',
];
const miloLastLine=new Map();
function miloLine(nick){
  let i; do{ i=Math.floor(Math.random()*MILO_LINES.length); }
  while(MILO_LINES.length>1 && miloLastLine.get(nick)===i);
  miloLastLine.set(nick,i);
  return MILO_LINES[i].replace('{n}',nick);
}
const MILO_USER = { nick: 'ميلو 🤖', rank: 'member', rankLabel: 'بوت', rankDisplay: 'بوت',
  badge: '🤖', color: '#c2185b', level: 50, avatar: '', fontColor: '', fontSize: 16 };
function miloSay(room, text) {
  broadcastRoom(room, { type: 'msg', id: crypto.randomUUID(), room, from: MILO_USER,
    text, sticker: '', image: '', reactions: {}, ts: Date.now() });
}
function miloReply(room, toNick) {
  setTimeout(() => miloSay(room, miloLine(toNick)), 700);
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
  if((!db.settings||db.settings.miloEnabled!==false) && db.lastEventDay!==dayKey()){
    db.lastEventDay=dayKey(); save();
    const ev=todayEvent();
    setTimeout(()=>miloSay(ws.room,'🎉 فعالية النهارده ('+ev.day+'): '+ev.name+' — '+ev.desc+
      ' · شوف تحدي اليوم ولوحة الصدارة من زرار 🏆'),1200);
  }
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
      if (room.closed && RANKS[me.rank].power < 80) {
        send(ws,{type:'error',text:'الغرفة دي مقفولة مؤقتا من الإدارة'}); return;
      }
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
    if (m.type === 'quiz') { if(db.settings&&db.settings.miloEnabled===false){send(ws,{type:'error',text:'ميلو مقفولة من الإدارة دلوقتي'});return;} startQuiz(ws.room, me.nick); return; }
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
          if (wUser) { addPoints(wUser,10); wUser.stats=wUser.stats||{};
            wUser.stats.rpsWins=(wUser.stats.rpsWins||0)+1;
            grantAchievement(wUser,'rps_champ'); completeChallenge(wUser,'rps',game.room); save(); }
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
        const authorRank = msg.from?.rank || 'member';
        if (!own && authorRank==='malik') { send(ws,{type:'error',text:'رسائل المالك محمية'}); return; }
        if (!own && RANKS[authorRank] && RANKS[authorRank].power >= RANKS[me.rank].power && me.rank!=='malik') {
          send(ws,{type:'error',text:'ما تقدرش تحذف رسالة رتبة زيك أو أعلى'}); return; }
        const roomId = msg.room, msgId = msg.id;
        if (!own) modLog(me, 'deleteMsg', (msg.from?.nick || '') + ' في ' + roomId);
        db.messages = db.messages.filter(x=>x.id!==msgId);
        save();
        broadcastRoom(roomId, { type: 'msgDelete', msgId, room: roomId });
        return;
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
        const curRoomObj = db.rooms.find(r=>r.id===ws.room);
        if (curRoomObj && curRoomObj.closed && RANKS[me.rank].power<80){
          send(ws,{type:'error',text:'الغرفة مقفولة مؤقتا من الإدارة'}); return; }
        if (!text && !m.sticker && !m.image) return;
        if (m.image && String(m.image).length > 2000000) { send(ws, { type: 'error', text: 'الصورة كبيرة أوي' }); return; }
        const hit = bannedHit(text);
        if (hit) { send(ws, { type: 'error', text: 'رسالتك فيها كلمة محظورة من الإدارة وما اتبعتتش' }); return; }
        const msg = { id: crypto.randomUUID(), room: ws.room, from: publicUser(me), text,
          sticker: m.sticker || '', image: m.image || '', reactions: {}, ts: now };
        db.messages.push(msg);
        if (db.messages.length > 2000) db.messages = db.messages.slice(-2000);
        if (me.rank !== 'guest' && now - (me.lastMsgAt || 0) > 5000) { addPoints(me,2); me.lastMsgAt = now; }
        save();
        broadcastRoom(ws.room, { type: 'msg', ...msg });
        // إجابة المسابقة
        const quiz = quizState.get(ws.room);
        if (quiz && me.rank !== 'guest' && quiz.answers.includes(normAnswer(text))) {
          clearTimeout(quiz.timer);
          quizState.delete(ws.room);
          addPoints(me,20); me.stats=me.stats||{}; me.stats.quizWins=(me.stats.quizWins||0)+1;
          grantAchievement(me,'quiz_winner'); completeChallenge(me,'quiz',ws.room); save();
          setTimeout(() => miloSay(ws.room, `🎉 صح يا ${me.nick}! الإجابة ${quiz.answerText} وكسبت 20 نقطة`), 400);
          broadcastPresence();
        } else if ((!db.settings || db.settings.miloEnabled!==false) &&
                   (normAnswer(text) === 'مسابقه' || text.trim() === 'مسابقة' || text.includes('سؤال اليوم'))) {
          startQuiz(ws.room, me.nick);
        } else if ((!db.settings || db.settings.miloEnabled!==false) && text.includes('ميلو')) miloReply(ws.room, me.nick);
        // إشعار منشن: @الاسم أو الاسم نفسه في الرسالة
        for (const u of db.users) {
          if (u.id === me.id || !u.nick) continue;
          const mentioned = text.includes('@' + u.nick) ||
            new RegExp('(^|\\s)' + u.nick.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '(\\s|$|[!؟?.,،:])').test(text);
          if (mentioned) {
            notify(u.id, 'mention', me.nick + ' منشنك في الغرفة: ' + text.slice(0,80));
            for (const c of clients) if (c.user && c.user.id === u.id)
              send(c, { type:'mention', from: me.nick, room: ws.room, text: text.slice(0,200), ts: now });
          }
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
        if (!canAfford(me, g.price)) { send(ws, { type: 'error', text: 'دهبك مش كفاية، الهدية دي بـ ' + g.price + ' دهب' }); return; }
        spendGold(me, g.price); // المالك ما بيتصرفش من كنزه ∞
        if (tUser) { if (!isMalik(tUser)) tUser.gold = (tUser.gold || 0) + g.price;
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

function normalizeDb(){
  db.settings = Object.assign({allowGuests:true,miloEnabled:true}, db.settings||{});
  db.sessions = db.sessions||[]; db.guestBans = db.guestBans||[];
  db.rooms.forEach(r=>{ if(r.closed===undefined) r.closed=false; });
  const now=Date.now();
  db.sessions = db.sessions.filter(x=>x.expires>now);
  db.users.forEach(u=>{ u.achievements=u.achievements||[]; u.streak=u.streak||0;
    u.weeklyPoints=u.weeklyPoints||0; u.weekKey=u.weekKey||'';
    u.stats=u.stats||{quizWins:0,songs:0,rpsWins:0,logins:0}; });
}
loadDb().then(() => { normalizeDb();
  server.listen(PORT, () => console.log('فلاشوو شات v3.1.1 شغال على بورت ' + PORT));
});
