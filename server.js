// فلاشوو شات v3.10.74 — فحص شامل لكل الأوامر والأزرار · حفظ قاعدة البيانات بإعادة محاولة ومهلات وفحص صحة · مشروع المجتمع الذكي (نسخة مستقلة تعمل على أي استضافة Node.js)
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');

const SITE_VERSION='v3.10.74';
const ACCOUNT_THEMES=["light", "white", "rose", "pink", "candy", "sakura", "ocean", "blue", "forest", "green", "gold", "royal", "sunset", "desert", "red", "dark", "black", "neon", "hologram", "galaxy", "aurora", "cyber", "matrix", "fire", "ice", "rainbow", "purple"];
const ACCOUNT_THEMES_DARK=["ocean", "royal", "desert", "dark", "black", "neon", "hologram", "galaxy", "aurora", "cyber", "matrix", "fire"];
function validAccountTheme(id){return ACCOUNT_THEMES.includes(id)?id:''}
function accountThemeDefault(){return validAccountTheme(ownerSettings().accountThemeDefault)||'light'}

const ASSET_VERSION='74';
const PORT = process.env.PORT || 3000;
const OWNER_NICK = process.env.OWNER_NICKNAME || 'فلاشوو';
const DB_FILE = path.join(__dirname, 'data.json');

// الرنك مهم: المالك فوق الكل من غير رقم، الإدارة ليها رنكها والأعضاء ليهم رنكهم
const RANKS = {
  malik:  { label: 'مالك الموقع', rankNo: null, power: 1000, badge: '👑', color: '#b8860b' },
  owner:  { label: 'اونر',        rankNo: 100, power: 100,  badge: '🥇', color: '#d4a017' },
  super:  { label: 'سوبر ادمن',   rankNo: 99,  power: 99,   badge: '🛡️', color: '#8e24aa' },
  admin:  { label: 'ادمن',        rankNo: 90,  power: 90,   badge: '⚔️', color: '#6a1b9a' },
  mod:    { label: 'مشرف',        rankNo: 80,  power: 80,   badge: '⭐', color: '#1565c0' },
  pro:    { label: 'عضو محترف',   rankNo: 65,  power: 65,   badge: '🎖️', color: '#00897b' },
  vip:    { label: 'عضو ماسي',    rankNo: 50,  power: 50,   badge: '💎', color: '#c2185b' },
  member: { label: 'عضو',         rankNo: null, power: 10,  badge: '🔰', color: '#263238' },
  guest:  { label: 'زائر',        rankNo: null, power: 1,   badge: '👤', color: '#757575' },
};
function rankOf(u){return RANKS[u&&u.rank]||RANKS.member}
function canModerate(actor,target){
  return !!(actor&&target&&target.id&&RANKS[actor.rank]&&RANKS[target.rank]&&
    actor.id!==target.id&&target.rank!=='malik'&&
    RANKS[actor.rank].power>=80&&RANKS[target.rank].power<RANKS[actor.rank].power);
}
function banPayload(person,reason,minutes,by){
  const expires=person&&person.banExpires?person.banExpires:(minutes?Date.now()+minutes*60000:0);
  return {banned:true,reason:String(reason||(person&&person.banReason)||'حظر بقرار الإدارة').slice(0,200),
    durationLabel:minutes?modDurationLabel(minutes):(expires?modDurationLabel(Math.max(1,Math.ceil((expires-Date.now())/60000))):'دائم'),
    expires:expires||0,by:String(by||(person&&person.banBy)||'الإدارة').slice(0,80),ts:Date.now(),
    kind:person&&person.rank==='guest'?'guest':'member'};
}
const ROOM_DESCS = {
  'العامة':'الغرفة الرئيسية، كل الحبايب هنا كلام وهزار وترحيب طول اليوم',
  'أسياد الفوضى':'غرفة القفشات والترفيه، ضحك ومناكفة وجو مجنون حلو',
  'السعودية والخليج':'أهل السعودية والخليج، سوالف وقهوة وطيب على أصوله',
  'مصر':'أم الدنيا هنا، إفيهات وجدعنة وكلام من القلب',
  'سوريا':'أهل الشام والذوق، حكي حلو وصحبة دافية',
  'فلسطين':'أهل فلسطين الصامدين، محبة وكرامة ولمة حلوة',
  'العراق':'أهل العراق والكرم، سوالف وطيبة ما تخلصش',
  'المغرب العربي':'المغرب والجزائر وتونس وليبيا، لهجات جميلة وصحبة أجمل',
  'فضفضة':'فضفض براحتك، كلام هادي وسماع من غير أحكام',
  'السهرة':'سهرة الليل والأغاني والمسابقات مع ميلو صاحب السهرة',
  'المسابقات':'غرفة المسابقات لوحدها 🏆 بوت خاص للأسئلة والأجوبة وجوائز دهب وجواهر وهدايا',
};
const DEFAULT_ROOMS = Object.keys(ROOM_DESCS)
  .map((name, i) => ({ id: 'r' + (i + 1), name, topic: 'أهلا بيكم في ' + name, desc: ROOM_DESCS[name], passHash: '', passSalt: '' }));

function freshDb() {
  return { users: [], rooms: DEFAULT_ROOMS.map(r=>({...r,closed:false})), messages: [], privates: [], announcement: '',
    friends: [], blocks: [], forcedIgnores: [], thiefLog: [], talkRequests: [], reports: [], saraha: [], sarahaBlocks: [], bannedWords: [], notifications: [], songs: [], modLog: [],
    sessions: [], guestBans: [], vpnBans: [], vpnLog: [], detection: [], security:{banTypes:null,bans:[],alerts:[],risks:{},whitelist:[]}, geoCache: {}, imageQueue: [], gameLog: [], stories: [], newsPosts: [], reels: [], tiktoks: [], tiktokLives: [], socialStreams: [], bridges: [], bridgeLog: [], wallPosts: [], giftLog: [], recentJoiners: [], pinned: {}, quizBoard: {}, miloMemory: {}, settings: { allowGuests: true, allowRegistration: true, miloEnabled: true, site:{name:'شات فلاشووو',logo:'💬',color:'#d4a017',tagline:'غرفتك.. ناسك.. حكايتك 👑'}, maintenance:{enabled:false,message:'الشات في صيانة قصيرة دلوقتي، ارجع بعد شوية يا بطل 🛠️'}, antiSpam:{enabled:true,maxPer5s:6,slowSec:0,blockDuplicates:true,blockLinks:false}, features:{live:true,calls:true,games:true,shop:true,tiktok:true,tiktokLive:true,facebookLive:true,instagramLive:true,youtubeSocial:true,ludo:true,xo:true}, boardGames:{xoGold:20,ludoGold:100,xoComputerGold:5,ludoComputerGold:25},diceGame:{enabled:true,minBet:10,maxBet:500,cooldownSec:5,payoutMultiplier:5,pointsWin:10},uploads:{enabled:true,maxKb:5120,maxFiles:5}, nameStyles:{enabled:true,priceGold:300,priceGems:25,freeForVip:true,allowFonts:true,allowGradient:true,allowGlow:true,allowBold:true,allowDecorations:true,neonEnabled:true,neonAllowAnimated:true,neonFree:["neon-pink", "neon-cyan", "neon-lime", "neon-yellow", "neon-purple", "neon-orange", "neon-red", "neon-blue"],neonPrices:{"neon-mint": 120, "neon-magenta": 120, "neon-violet": 150, "neon-teal": 150, "neon-gold": 200, "neon-rose": 200, "neon-sky": 200, "neon-green": 200, "neon-sunset": 350, "neon-ocean": 350, "neon-candy": 400, "neon-fire": 400, "neon-galaxy": 450, "neon-rainbow": 500, "neon-royal": 600, "neon-ice": 450, "neon-lava": 500, "neon-aurora": 550, "neon-diamond": 700, "neon-flashoo": 1000}}, perks:{enabled:true,priceGold:500,priceGems:40,durationDays:30,quizBonusPct:50,dailyBoostGold:25,items:{vipBadge:true,nameGlow:true,exclusiveStickers:true,pinMessage:true,noSlowMode:true,songPriority:true,quizBonus:true,dailyBoost:true,vipEntrance:true}}, entrance:{enabled:true,sound:true,hologram:true,volume:80,cooldownSec:90,prices:{royal:800,fire:600,neon:500,diamond:1000,lion:300,tank:400,tiger:300,plane:350,wolf:250,eagle:350,horse:250,rocket:500,dragon:700,car:400}}, fun:{battles:true,reactions:true,voiceCard:true,dailyTitles:true,radioPoints:true,roast:true,art:true,summary:true,exchange:true,secretGifts:true,groupGifts:true,soundboard:true,efehat:true,efehatCooldownSec:8,efehatPriceGold:0,comics:true,comicsCooldownSec:5,comicsPriceGold:0,giftPrices:{rose:5,balloon:20,cake:30,heart:10,crown:50,diamond:100,car:200,rocket:300,palace:500},groupGiftMultiplier:3,soundboardCooldownSec:10,soundboardPriceGold:0,invisiblePriceGold:400,battlePoints:50,radioRequestPoints:10,radioListenPoints:2,exchangePointsPerGold:10,exchangePointsPerGem:100,exchangeDailyCap:500}, ai: {enabled:true,instructions:''}, quiz: {enabled:true,auto:true,intervalSec:45,questionSec:30,gold:50,gems:2,points:20,category:'الكل',difficulty:'الكل'}, welcomeVideo: {enabled:false,id:'',title:'',text:'أهلا بيكم في فلاشوو شات',everyEntry:false}, detection:{enabled:true,minPower:90,geoIp:true,retentionDays:180}, vpn:{enabled:true,blockHosting:true,dalouaaExempt:true,dalouaaUserId:''}, thief:{enabled:true,min:10,max:500,fee:5,success:45,shieldPrice:100,shieldHours:24,cooldownSec:60}, security:{enabled:true,preset:'maximum',warnAt:20,muteAt:40,tempBanAt:60,permBanAt:85,muteMin:30,tempBanMin:10080,loginFailLimit:5,authLimit:20,apiLimit:300,messageLimit:24}, flags:{public:false,list:true}, images:{maxKb:650,moderation:false}, profileBackgrounds:{enabled:true,uploadEnabled:true,uploadPriceGold:500,uploadFreeForVip:true,free:["bg-royal","bg-night","bg-ocean","bg-rose","bg-forest","bg-sunset"],disabled:[],prices:{"bg-neon":250,"bg-galaxy":350,"bg-fire":350,"bg-diamond":500,"bg-candy":300,"bg-ice":300,"bg-lava":450,"bg-aurora":450,"bg-rainbow":600,"bg-flashoo":1000}}, system:{features:{},catalogs:{stickers:[],gifts:[],sounds:[],efehat:[],comics:[],backgrounds:[],neon:[],shop:[]},removed:{stickers:[],gifts:[],sounds:[],efehat:[],comics:[],backgrounds:[],neon:[],shop:[]},disabled:{stickers:[],gifts:[],sounds:[],efehat:[],comics:[],backgrounds:[],neon:[],shop:[]},prices:{shop:{}}} } };
}
let db = freshDb();
let pgPool = null;
function createPgPool() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL,
    // v3.10.72: Neon/Render — مهلات صريحة عشان حفظ معلّق ما يقفلش
    // طابور الحفظ ولا يعلّق الشات، وkeepAlive ضد قطع الخمول
    max: 3, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000,
    query_timeout: 20000, statement_timeout: 20000, keepAlive: true,
    ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } });
  // خطأ عميل خامل (Neon قفل الاتصال) ما يوقعش العملية كلها
  pool.on('error', e => { try { saveHealth.lastPoolError = String(e && e.message || e).slice(0,300);
    saveHealth.lastPoolErrorAt = Date.now(); } catch (_) {}
    console.error('pg pool error (recovered):', e && e.message || e); });
  return pool;
}
async function ensurePgPool() {
  if (pgPool || !process.env.DATABASE_URL) return pgPool;
  pgPool = createPgPool();
  try {
    await pgPool.query('CREATE TABLE IF NOT EXISTS app_state (id INT PRIMARY KEY, data JSONB NOT NULL)');
  } catch (e) { try { await pgPool.end(); } catch (_) {} pgPool = null; throw e; }
  console.log('قاعدة البيانات الخارجية PostgreSQL رجعت');
  return pgPool;
}
async function loadDb() {
  if (process.env.DATABASE_URL) {
    try {
      pgPool = createPgPool();
      await pgPool.query('CREATE TABLE IF NOT EXISTS app_state (id INT PRIMARY KEY, data JSONB NOT NULL)');
      // v3.10.9: لو قاعدة البيانات كبرت من نسخ الصور المكررة، نضفها جوه PostgreSQL
      // قبل ما توصل للسيرفر عشان التحميل نفسه ما يوقعش الذاكرة
      try {
        const keys = ['messages','privates','stories','newsPosts','wallPosts','reels','tiktoks','imageQueue'];
        const strip = k => `'${k}', COALESCE((SELECT jsonb_agg(
          CASE WHEN jsonb_typeof(elem->'from')='object' AND (elem->'from'->>'cover' LIKE 'data:%' OR elem->'from'->>'avatar' LIKE 'data:%')
            THEN jsonb_set(jsonb_set(elem,'{from,cover}','""'::jsonb),'{from,avatar}',
              CASE WHEN elem->'from'->>'avatar' LIKE 'data:%'
                THEN to_jsonb('/api/img/' || COALESCE(elem->'from'->>'id','') || '/avatar')
                ELSE elem->'from'->'avatar' END)
            ELSE elem END ORDER BY ord)
          FROM jsonb_array_elements(data->'${k}') WITH ORDINALITY AS t(elem,ord)), '[]'::jsonb)`;
        await pgPool.query(`UPDATE app_state SET data = data || jsonb_build_object(${keys.map(strip).join(',')})
          WHERE id=1 AND pg_column_size(data) > 20000000`);
      } catch (e) { console.error('pg pre-strip skipped:', e.message); }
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
    } catch (e) { console.error('DATABASE_URL error, serving from data.json until DB recovers:', e.message); pgPool = null; saveHealth.consecutiveFailures++; saveHealth.lastFailureAt=Date.now(); saveHealth.lastError=String(e.message||e).slice(0,300); saveHealth.pending=true; }
  }
  try {
    if (fs.existsSync(DB_FILE)) db = Object.assign(freshDb(), JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  } catch (e) { console.error('data.json load error', e.message); }
}
let saveTimer = null, saveInFlight = false, saveAgain = false, lastDbBytes = 0, saveDirtySince = 0;
// v3.10.72: صحة الحفظ — فشل الحفظ ما يضيعش التغييرات: الطابور يفضل «متسخ»
// ويعيد المحاولة بتراجع أسي مع اهتزاز، وآخر حالة ظاهرة في /api/health
const saveHealth = { mode: process.env.DATABASE_URL ? 'postgres' : 'file',
  configured: !!process.env.DATABASE_URL, pending: false, inFlight: false,
  attempts: 0, consecutiveFailures: 0, lastAttemptAt: 0, lastSuccessAt: 0,
  lastFailureAt: 0, lastError: '', lastDurationMs: 0, lastBytes: 0,
  nextRetryAt: 0, generation: 0, savedGeneration: 0,
  lastPoolError: '', lastPoolErrorAt: 0 };
function saveRetryDelayMs(failures) {
  const base = Math.min(60000, 1000 * Math.pow(2, Math.min(6, Math.max(0, failures - 1))));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}
function scheduleSave(delayMs) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(runSave, Math.max(25, delayMs));
  if (saveTimer.unref) saveTimer.unref();
}
// v3.10.41 ضغط عالي: تجميع الحفظ — تحت الزحمة ما نكتبش القاعدة كل رسالة،
// نستنى هدوء 1.5 ثانية وبحد أقصى 5 ثواني من أول تغيير عشان البيانات ما تتأخرش
function save() {
  const now = Date.now();
  saveHealth.generation++; saveHealth.pending = true;
  if (!saveDirtySince) saveDirtySince = now;
  if (saveInFlight) { saveAgain = true; return; }
  // لو في إعادة محاولة مجدولة بعد فشل، ما نقدمهاش كل رسالة ونخنق القاعدة
  if (saveHealth.nextRetryAt > now) return;
  scheduleSave(Math.max(50, Math.min(1500, saveDirtySince + 5000 - now)));
}
async function runSave() {
  if (saveInFlight) { saveAgain = true; return; }
  saveInFlight = true; saveHealth.inFlight = true; saveHealth.nextRetryAt = 0;
  const generation = saveHealth.generation;
  const started = Date.now();
  saveHealth.attempts++; saveHealth.lastAttemptAt = started;
  try {
    let payload = JSON.stringify(db);
    // حمولة ضخمة (صور مدمجة مكررة) هي أشهر سبب بطء/فشل حفظ الصف الواحد:
    // نضّف واقصّ قبل الإرسال بدل ما نبعت عشرات الميجا كل مرة
    if (payload.length > 8 * 1024 * 1024) {
      try { pruneDb(); } catch (e) { console.error('prune before save skipped:', e.message); }
      payload = JSON.stringify(db);
    }
    lastDbBytes = payload.length; saveHealth.lastBytes = payload.length;
    if (saveHealth.configured) await ensurePgPool();
    if (pgPool) {
      await pgPool.query(
        'INSERT INTO app_state(id,data) VALUES(1,$1::jsonb) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data',
        [payload]);
    } else if (saveHealth.configured) {
      // DATABASE_URL مضبوطة بس الاتصال وقع وقت الإقلاع: ما نكتبش فوق data.json
      // القديمة ونعتبرها نجاح — نفضل معلّقين ونعيد المحاولة ونبين في الصحة
      throw new Error('postgres configured but pool unavailable');
    } else {
      await fs.promises.writeFile(DB_FILE + '.tmp', payload);
      await fs.promises.rename(DB_FILE + '.tmp', DB_FILE);
    }
    saveHealth.savedGeneration = Math.max(saveHealth.savedGeneration, generation);
    saveHealth.lastSuccessAt = Date.now(); saveHealth.lastError = '';
    saveHealth.consecutiveFailures = 0;
    if (saveHealth.generation === generation) { saveHealth.pending = false; saveDirtySince = 0; }
  } catch (e) {
    saveHealth.consecutiveFailures++; saveHealth.lastFailureAt = Date.now();
    saveHealth.lastError = String(e && e.message || e).slice(0, 300);
    saveHealth.pending = true;
    const delay = saveRetryDelayMs(saveHealth.consecutiveFailures);
    saveHealth.nextRetryAt = Date.now() + delay;
    console.error('DB save failed (attempt ' + saveHealth.consecutiveFailures +
      ', retry in ' + Math.round(delay / 1000) + 's):', saveHealth.lastError);
    scheduleSave(delay);
  } finally {
    saveHealth.lastDurationMs = Date.now() - started;
    saveInFlight = false; saveHealth.inFlight = false;
  }
  if (saveAgain || saveHealth.generation > generation) {
    saveAgain = false;
    if (!saveHealth.nextRetryAt) scheduleSave(250);
  }
}
function dbHealth() {
  const degraded = saveHealth.consecutiveFailures > 0 || saveHealth.pending;
  return { ok: !degraded, status: degraded ? 'degraded' : 'ok',
    version: SITE_VERSION, uptimeSec: Math.floor(process.uptime()),
    db: { mode: saveHealth.mode, configured: saveHealth.configured,
      pool: pgPool ? { total: pgPool.totalCount, idle: pgPool.idleCount,
        waiting: pgPool.waitingCount } : null,
      pending: saveHealth.pending, inFlight: saveHealth.inFlight,
      attempts: saveHealth.attempts,
      consecutiveFailures: saveHealth.consecutiveFailures,
      lastAttemptAt: saveHealth.lastAttemptAt || null,
      lastSuccessAt: saveHealth.lastSuccessAt || null,
      lastFailureAt: saveHealth.lastFailureAt || null,
      lastError: saveHealth.lastError || null,
      lastDurationMs: saveHealth.lastDurationMs, lastBytes: saveHealth.lastBytes,
      nextRetryAt: saveHealth.nextRetryAt || null,
      generation: saveHealth.generation, savedGeneration: saveHealth.savedGeneration,
      lastPoolError: saveHealth.lastPoolError || null,
      lastPoolErrorAt: saveHealth.lastPoolErrorAt || null } };
}


// v3.10.9: تنضيف الذاكرة — شيل نسخ الصور المكررة جوه الرسائل والمنشورات القديمة
// وقص المجموعات لحدود ثابتة عشان قاعدة البيانات ما تكبرش لحد ما تخنق السيرفر
function stripEmbedded(list) {
  for (const item of list || []) {
    const f = item && item.from;
    if (f) {
      if (f.avatar && String(f.avatar).startsWith('data:')) {
        const owner = db.users.find(u => u.id === f.id);
        f.avatar = owner ? imgUrl(owner, 'avatar') : '';
      }
      if (f.cover && String(f.cover).startsWith('data:')) {
        const owner = db.users.find(u => u.id === f.id);
        f.cover = owner ? imgUrl(owner, 'cover') : '';
      }
      delete f.inventory; delete f.neonOwned; delete f.achievements;
    }
    if (item && Array.isArray(item.comments)) stripEmbedded(item.comments);
  }
}
function pruneDb() {
  const cap = (k, n) => { if (Array.isArray(db[k]) && db[k].length > n) db[k] = db[k].slice(-n); };
  cap('messages', 2000); cap('privates', 2000); cap('notifications', 3000);
  cap('modLog', 1000); cap('saraha', 3000); cap('giftLog', 1000);
  cap('gameLog', 500); cap('recentJoiners', 100); cap('songs', 200);
  cap('reports', 500); cap('imageQueue', 100); cap('wallPosts', 500);
  cap('newsPosts', 200); cap('reels', 200); cap('tiktoks', 300); cap('tiktokLives', 100); cap('socialStreams', 150);
  if(db.security){db.security.alerts=(db.security.alerts||[]).slice(-1000);db.security.bans=(db.security.bans||[]).slice(-2000);}
  db.sessions = (db.sessions || []).filter(x => x.expires > Date.now());
  db.talkRequests = (db.talkRequests || []).filter(t => Date.now() - (t.ts || 0) < 7 * 24 * 3600 * 1000);
  const storyCut = Date.now() - 24 * 3600 * 1000;
  db.stories = (db.stories || []).filter(x => x.ts > storyCut).slice(-200);
  for (const k of ['messages','privates','stories','newsPosts','wallPosts','reels','tiktoks','imageQueue'])
    stripEmbedded(db[k]);
}

// v3.10.41: فهرس أعضاء بالـ id بدل البحث الخطي في كل رسالة/حضور
let _userIdx = { ref: null, len: -1, map: new Map() };
function userById(id) {
  if (!id) return null;
  if (_userIdx.ref !== db.users || _userIdx.len !== db.users.length) {
    _userIdx = { ref: db.users, len: db.users.length, map: new Map(db.users.map(u => [u.id, u])) };
  }
  return _userIdx.map.get(id) || null;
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
    bio: '', country: '', displayCountryCode: '', hideCountry: false, city: '', statusText: '', email: '', age: null, gender: '',
    showLastSeen: true, showFriends: true, showGifts: true, acceptWhisper: true, acceptCalls: true, acceptFriendReq: true, notifEnabled: true, acceptSaraha: true,
    nameColor: '', fontColor: '', fontSize: 16, publicZoom: 100, publicFont: 'Cairo', publicFontSize: 15, hidden: false,
    privateMode: 'all', autoWelcome: '', sounds: true, dark: ACCOUNT_THEMES_DARK.includes(accountThemeDefault()), entranceFx: true, entranceSound: true, entranceOn: true, voiceCard: '', voiceCardDur: 0, theme: accountThemeDefault(), whisperMode: 'all', invisibleUntil: 0, dailyStats: null, exchangeDay: '', exchangeToday: 0,
    ip: '', countryCode: '', device: '', lastSeen: Date.now(),
    streak: 0, lastLoginDay: '', achievements: [], weeklyPoints: 0, weekKey: '',
    dailyChallenge: null, stats: { quizWins: 0, songs: 0, rpsWins: 0, logins: 0 },
    gems: 5, cover: '', avatarPos:{x:50,y:35,zoom:1}, coverPos:{x:50,y:50,zoom:1}, profileSong: null, likes: [], inventory: [], equipped: {}, premiumUntil: 0, vipUntil: 0, vipSource: '', nameStyle:{font:'Cairo',color:'',color2:'',gradient:false,glow:false,bold:true,decoration:'none'}, nameStyleUnlocked:false, neonOwned:[], profileBg:'', profileBgCustom:'', profileBgPos:{x:50,y:50,zoom:1}, profileBgOwned:[], profileBgUploadUnlocked:false, title: '', favStickers: [], recentStickers: [], hiddenMsgs: [],
  };
}
const MALIK_GOLD_CAP = 1000000; // حد أقصى لمنحة دهب واحدة من المالك
function isMalik(u) { return !!u && u.rank === 'malik'; }
// كنز المالك لا ينتهي: رصيده ∞ دايما، ما بيتصرفش منه ولا بيخلص
function goldOf(u) { return isMalik(u) ? '∞' : (u.gold || 0); }
function canAfford(u, price) { return isMalik(u) || (u.gold || 0) >= price; }
function spendGold(u, price) { if (!isMalik(u)) u.gold = (u.gold || 0) - price; }
function gemsOf(u){return isMalik(u)?'∞':(u.gems||0)}
function canAffordGems(u,price){return isMalik(u)||(u.gems||0)>=price}
function spendGems(u,price){if(!isMalik(u))u.gems=(u.gems||0)-price}
function perksSettings(){const st=ownerSettings();
  st.perks=Object.assign({enabled:true,priceGold:500,priceGems:40,durationDays:30,quizBonusPct:50,dailyBoostGold:25},st.perks||{});
  st.nameStyles=Object.assign({enabled:true,priceGold:300,priceGems:25,freeForVip:true,allowFonts:true,allowGradient:true,allowGlow:true,allowBold:true,allowDecorations:true,neonEnabled:true,neonAllowAnimated:true,neonFree:["neon-pink", "neon-cyan", "neon-lime", "neon-yellow", "neon-purple", "neon-orange", "neon-red", "neon-blue"],neonPrices:{"neon-mint": 120, "neon-magenta": 120, "neon-violet": 150, "neon-teal": 150, "neon-gold": 200, "neon-rose": 200, "neon-sky": 200, "neon-green": 200, "neon-sunset": 350, "neon-ocean": 350, "neon-candy": 400, "neon-fire": 400, "neon-galaxy": 450, "neon-rainbow": 500, "neon-royal": 600, "neon-ice": 450, "neon-lava": 500, "neon-aurora": 550, "neon-diamond": 700, "neon-flashoo": 1000}},st.nameStyles||{});
  st.perks.items=Object.assign({vipBadge:true,nameGlow:true,exclusiveStickers:true,pinMessage:true,noSlowMode:true,songPriority:true,quizBonus:true,dailyBoost:true,vipEntrance:true},st.perks.items||{});
  return st.perks;}
function isVip(u){return !!u&&(isMalik(u)||(perksSettings().enabled&&Math.max(u.premiumUntil||0,u.vipUntil||0)>Date.now()))}
function isPremium(u){return isVip(u)}
function perkOn(u,item){return isMalik(u)||(isVip(u)&&perksSettings().items[item]!==false)}
const ENTRANCE_STYLES=['royal','fire','neon','diamond','lion','tank','tiger','plane','wolf','eagle','horse','rocket','dragon','car'];
const ENTRANCE_META={malik:{icon:'👑',label:'👑 مالك الموقع وصل 👑'},royal:{icon:'👑',label:'👑 دخول ملكي'},fire:{icon:'🔥',label:'🔥 دخول ناري'},neon:{icon:'💜',label:'💜 دخول نيون'},diamond:{icon:'💎',label:'💎 دخول ماسي'},lion:{icon:'🦁',label:'🦁 دخول الأسد'},tank:{icon:'🛡️',label:'🛡️ دخول الدبابة'},tiger:{icon:'🐯',label:'🐯 دخول النمر'},plane:{icon:'✈️',label:'✈️ دخول الطيارة'},wolf:{icon:'🐺',label:'🐺 دخول الديب'},eagle:{icon:'🦅',label:'🦅 دخول الصقر'},horse:{icon:'🐴',label:'🐴 دخول الحصان'},rocket:{icon:'🚀',label:'🚀 دخول الصاروخ'},dragon:{icon:'🐉',label:'🐉 دخول التنين'},car:{icon:'🏎️',label:'🏎️ دخول العربية'}};
function entranceSettings(){const st=ownerSettings();
  st.entrance=Object.assign({enabled:true,sound:true,hologram:true,volume:80,cooldownSec:90,prices:{royal:800,fire:600,neon:500,diamond:1000,lion:300,tank:400,tiger:300,plane:350,wolf:250,eagle:350,horse:250,rocket:500,dragon:700,car:400}},st.entrance||{});
  st.entrance.prices=Object.assign({royal:800,fire:600,neon:500,diamond:1000},st.entrance.prices||{});
  st.entrance.hologram=st.entrance.hologram!==false;
  st.entrance.volume=Math.min(100,Math.max(0,Math.floor(Number(st.entrance.volume??80)||0)));
  // 🎬 v3.10.70 إتاحة الهولوغرام للكل بتحكم المالك: كل تأثير مجاني افتراضيا، والمالك يخليه بسعر/VIP/رتبة أو يقفله
  st.entrance.access=st.entrance.access&&typeof st.entrance.access==='object'?st.entrance.access:{};
  for(const k of ENTRANCE_STYLES){
    const a=st.entrance.access[k]&&typeof st.entrance.access[k]==='object'?st.entrance.access[k]:{};
    st.entrance.access[k]={enabled:a.enabled!==false,
      mode:['free','price','vip','rank'].includes(a.mode)?a.mode:'free',
      price:Math.min(1000000,Math.max(0,Math.floor(Number(a.price!==undefined?a.price:(st.entrance.prices[k]||0))||0))),
      minPower:Math.min(100,Math.max(0,Math.floor(Number(a.minPower)||0)))};
    st.entrance.prices[k]=st.entrance.access[k].mode==='price'?st.entrance.access[k].price:0;
  }
  return st.entrance;}
function holoAccess(u,style){
  if(style==='malik')return isMalik(u);
  const a=entranceSettings().access[style];
  if(!a||a.enabled===false)return false;
  if(isMalik(u))return true;
  if(!u)return a.mode==='free';
  if(a.mode==='free')return true;
  if(a.mode==='vip')return isVip(u)||rankOf(u).power>=50;
  if(a.mode==='rank')return rankOf(u).power>=(a.minPower||0);
  if(a.mode==='price')return (u.inventory||[]).includes('entrance-'+style);
  return false;
}
function holoFallback(u){
  for(const k of ['neon','royal','fire','diamond','lion','car','dragon','rocket','plane','tank','tiger','wolf','eagle','horse'])
    if(holoAccess(u,k))return k;
  return '';
}
function holoAccessLabel(style){
  const a=entranceSettings().access[style]; if(!a)return '';
  if(a.enabled===false)return 'مقفول من المالك';
  if(a.mode==='free')return 'مجاني للكل';
  if(a.mode==='price')return a.price+' دهب';
  if(a.mode==='vip')return 'VIP بس';
  return 'رتبة قوة '+a.minPower+'+';
}
function entranceStyleFor(u){
  if(!u||u.entranceOn===false)return '';
  if(isMalik(u))return 'malik';
  const eq=u.equipped&&u.equipped.entrance;
  const chosen=eq?String(eq).replace(/^entrance[-_]/,''):'';
  if(chosen&&ENTRANCE_STYLES.includes(chosen)&&holoAccess(u,chosen))return chosen;
  const p=rankOf(u).power;
  let auto='neon';
  if(p>=100)auto='royal'; else if(p>=99)auto='fire'; else if(p>=80)auto='neon';
  else if(p>=50)auto='diamond';
  else if(perkOn(u,'vipEntrance')&&isVip(u))auto='diamond';
  if(holoAccess(u,auto))return auto;
  return holoFallback(u); // الكل ليه هولوغرام متاح، حتى الزائر
}
function funSettings(){const st=ownerSettings();
  st.images=Object.assign({maxKb:650,moderation:false},st.images||{});
  st.images.maxKb=Math.min(10240,Math.max(50,Math.floor(Number(st.images.maxKb)||650)));
  st.images.moderation=!!st.images.moderation;
  st.fun=Object.assign({battles:true,reactions:true,voiceCard:true,dailyTitles:true,radioPoints:true,roast:true,art:true,summary:true,exchange:true,secretGifts:true,groupGifts:true,soundboard:true,efehat:true,efehatCooldownSec:8,efehatPriceGold:0,comics:true,comicsCooldownSec:5,comicsPriceGold:0,groupGiftMultiplier:3,soundboardCooldownSec:10,soundboardPriceGold:0,invisiblePriceGold:400,battlePoints:50,radioRequestPoints:10,radioListenPoints:2,exchangePointsPerGold:10,exchangePointsPerGem:100,exchangeDailyCap:500,liveSupport:true,liveHearts:true,liveHeartCooldownSec:2,giftHologram:true,giftHologramSound:true,giftHologramCooldownSec:3},st.fun||{});
  const f=st.fun;
  f.giftPrices=Object.assign({rose:5,balloon:20,cake:30,heart:10,crown:50,diamond:100,car:200,rocket:300,palace:500},f.giftPrices||{});
  for(const k of Object.keys(f.giftPrices))f.giftPrices[k]=Math.min(1000000,Math.max(0,Math.floor(Number(f.giftPrices[k])||0)));
  f.groupGiftMultiplier=Math.min(100,Math.max(1,Number(f.groupGiftMultiplier)||3));
  f.soundboardCooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(f.soundboardCooldownSec)||0)));
  f.soundboardPriceGold=Math.min(1000000,Math.max(0,Math.floor(Number(f.soundboardPriceGold)||0)));
  f.efehatCooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(f.efehatCooldownSec??8)||0)));
  f.efehatPriceGold=Math.min(1000000,Math.max(0,Math.floor(Number(f.efehatPriceGold)||0)));
  f.comicsCooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(f.comicsCooldownSec??5)||0)));
  f.comicsPriceGold=Math.min(1000000,Math.max(0,Math.floor(Number(f.comicsPriceGold)||0)));
  f.liveHeartCooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(f.liveHeartCooldownSec??2)||0)));
  f.giftHologram=f.giftHologram!==false;f.giftHologramSound=f.giftHologramSound!==false;
  f.giftHologramCooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(f.giftHologramCooldownSec??3)||0)));
  f.liveSupportPrices=Object.assign({rose:1,heart:5,cake:30,crown:100,diamond:300,car:500,plane:800,lion:1000,palace:1000,rocket:500,universe:10000},f.liveSupportPrices||{});
  for(const k of Object.keys(f.liveSupportPrices))f.liveSupportPrices[k]=Math.min(1000000,Math.max(0,Math.floor(Number(f.liveSupportPrices[k])||0)));
  return st.fun;}
function imageSettings(){const st=ownerSettings();
  st.images=Object.assign({maxKb:650,moderation:false},st.images||{});
  st.images.maxKb=Math.min(10240,Math.max(50,Math.floor(Number(st.images.maxKb)||650)));
  st.images.moderation=!!st.images.moderation;
  return st.images;}
function imageMaxBytes(){return imageSettings().maxKb*1024}
function imageModerationOn(u){return imageSettings().moderation&&!isMalik(u)}
function dailyStatsOf(u){const d=dayKey();
  if(!u.dailyStats||u.dailyStats.day!==d)
    u.dailyStats={day:d,msgs:0,reactionsGot:0,laughGot:0,fireGot:0,songs:0,quizWins:0,battlesWon:0,rhymeWins:0,pointsToday:0,radioPoints:0};
  return u.dailyStats;}
function bumpDaily(u,k,n){if(!u||u.rank==='guest')return;const d=dailyStatsOf(u);d[k]=(d[k]||0)+(n||1);}
// لقب يومي مؤقت من تفاعل العضو النهارده (بيتصفر كل يوم)
function dailyTitle(u){
  if(!u||u.rank==='guest'||funSettings().dailyTitles===false)return '';
  const d=(u.dailyStats&&u.dailyStats.day===dayKey())?u.dailyStats:null; if(!d)return '';
  if(d.rhymeWins>=1)return '🎤 ملك القافية';
  if(d.battlesWon>=2)return '⚔️ بطل المعارك';
  if(d.laughGot>=5)return '😂 ملك الضحك';
  if(d.fireGot>=5)return '🔥 أسطورة النار';
  if(d.quizWins>=2||d.pointsToday>=100)return '🎯 صياد النقاط';
  if(d.songs>=3)return '🎵 مذيع الغرفة';
  if(d.msgs>=30)return '🌙 نجم السهرة';
  if(d.reactionsGot>=5)return '👑 محبوب الغرفة';
  return '';
}
const NAME_FONTS=['Cairo','Tajawal','Amiri','Aref Ruqaa','El Messiri','Lemonada','Marhey','Reem Kufi','Scheherazade New','Changa'];
const NEON_COLORS=[
 {id:'neon-pink',name:'وردي نيون',color:'#ff2fb3',color2:'#ff8ae2',animated:false,price:0},
 {id:'neon-cyan',name:'سماوي نيون',color:'#00e5ff',color2:'#7df9ff',animated:false,price:0},
 {id:'neon-lime',name:'ليموني نيون',color:'#76ff03',color2:'#ccff90',animated:false,price:0},
 {id:'neon-yellow',name:'أصفر نيون',color:'#ffee00',color2:'#fff59d',animated:false,price:0},
 {id:'neon-purple',name:'بنفسجي نيون',color:'#d500f9',color2:'#7c4dff',animated:false,price:0},
 {id:'neon-orange',name:'برتقالي نيون',color:'#ff6d00',color2:'#ffab40',animated:false,price:0},
 {id:'neon-red',name:'أحمر نيون',color:'#ff1744',color2:'#ff8a80',animated:false,price:0},
 {id:'neon-blue',name:'أزرق نيون',color:'#2979ff',color2:'#40c4ff',animated:false,price:0},
 {id:'neon-mint',name:'نعناعي نيون',color:'#00e676',color2:'#64ffda',animated:false,price:120},
 {id:'neon-magenta',name:'ماجنتا نيون',color:'#f500a5',color2:'#ea80fc',animated:false,price:120},
 {id:'neon-violet',name:'فيوليت نيون',color:'#651fff',color2:'#b388ff',animated:false,price:150},
 {id:'neon-teal',name:'فيروزي نيون',color:'#00bfa5',color2:'#18ffff',animated:false,price:150},
 {id:'neon-gold',name:'دهبي نيون',color:'#ffc400',color2:'#ffff00',animated:false,price:200},
 {id:'neon-rose',name:'روز نيون',color:'#ff4081',color2:'#ff80ab',animated:false,price:200},
 {id:'neon-sky',name:'سماء نيون',color:'#00b0ff',color2:'#84ffff',animated:false,price:200},
 {id:'neon-green',name:'أخضر نيون',color:'#00c853',color2:'#69f0ae',animated:false,price:200},
 {id:'neon-sunset',name:'غروب متحرك',color:'#ff6d00',color2:'#d500f9',animated:true,price:350},
 {id:'neon-ocean',name:'محيط متحرك',color:'#00e5ff',color2:'#2979ff',animated:true,price:350},
 {id:'neon-candy',name:'حلوى متحركة',color:'#ff2fb3',color2:'#00e5ff',animated:true,price:400},
 {id:'neon-fire',name:'نار متحركة',color:'#ff1744',color2:'#ffee00',animated:true,price:400},
 {id:'neon-galaxy',name:'مجرة متحركة',color:'#651fff',color2:'#00e5ff',animated:true,price:450},
 {id:'neon-rainbow',name:'قوس قزح متحرك',color:'#ff1744',color2:'#00e676',animated:true,price:500},
 {id:'neon-royal',name:'ملكي متحرك',color:'#ffc400',color2:'#d500f9',animated:true,price:600},
 {id:'neon-ice',name:'جليد متحرك',color:'#84ffff',color2:'#2979ff',animated:true,price:450},
 {id:'neon-lava',name:'لافا متحركة',color:'#ff3d00',color2:'#ffee00',animated:true,price:500},
 {id:'neon-aurora',name:'شفق متحرك',color:'#00e676',color2:'#d500f9',animated:true,price:550},
 {id:'neon-diamond',name:'ماسي متحرك',color:'#e1f5fe',color2:'#00b0ff',animated:true,price:700},
 {id:'neon-flashoo',name:'فلاشوو الأسطوري',color:'#ffd54f',color2:'#ff2fb3',animated:true,price:1000}
];
const BASE_NEON_BY_ID=Object.fromEntries(NEON_COLORS.map(x=>[x.id,x]));
const NAME_DECORATIONS=['none','stars','crown','hearts','sparkles','brackets','wave','flowers'];
function nameStyleSettings(){const st=ownerSettings();
  st.nameStyles=Object.assign({enabled:true,priceGold:300,priceGems:25,freeForVip:true,allowFonts:true,allowGradient:true,allowGlow:true,allowBold:true,allowDecorations:true,neonEnabled:true,neonAllowAnimated:true,neonFree:["neon-pink", "neon-cyan", "neon-lime", "neon-yellow", "neon-purple", "neon-orange", "neon-red", "neon-blue"],neonPrices:{"neon-mint": 120, "neon-magenta": 120, "neon-violet": 150, "neon-teal": 150, "neon-gold": 200, "neon-rose": 200, "neon-sky": 200, "neon-green": 200, "neon-sunset": 350, "neon-ocean": 350, "neon-candy": 400, "neon-fire": 400, "neon-galaxy": 450, "neon-rainbow": 500, "neon-royal": 600, "neon-ice": 450, "neon-lava": 500, "neon-aurora": 550, "neon-diamond": 700, "neon-flashoo": 1000}},st.nameStyles||{});
  const ns=st.nameStyles;
  ns.neonFree=Array.isArray(ns.neonFree)?[...new Set(ns.neonFree.filter(id=>neonById(id)))]:["neon-pink", "neon-cyan", "neon-lime", "neon-yellow", "neon-purple", "neon-orange", "neon-red", "neon-blue"];
  ns.neonPrices=Object.assign({},{"neon-mint": 120, "neon-magenta": 120, "neon-violet": 150, "neon-teal": 150, "neon-gold": 200, "neon-rose": 200, "neon-sky": 200, "neon-green": 200, "neon-sunset": 350, "neon-ocean": 350, "neon-candy": 400, "neon-fire": 400, "neon-galaxy": 450, "neon-rainbow": 500, "neon-royal": 600, "neon-ice": 450, "neon-lava": 500, "neon-aurora": 550, "neon-diamond": 700, "neon-flashoo": 1000},ns.neonPrices||{});
  for(const id of Object.keys(ns.neonPrices)){if(!neonById(id))delete ns.neonPrices[id];
    else ns.neonPrices[id]=Math.min(1000000,Math.max(0,Math.floor(Number(ns.neonPrices[id])||0)));}
  return ns;}
function neonPrice(id){const ns=nameStyleSettings();return ns.neonFree.includes(id)?0:(ns.neonPrices[id]??neonById(id).price);}
function neonEntitled(u,id){return !!neonById(id)&&!catalogDisabled('neon',id)&&(isMalik(u)||(u.neonOwned||[]).includes(id)||neonPrice(id)===0);}
function neonCatalogView(u){const ns=nameStyleSettings();
  return neonColors().map(x=>({...x,price:neonPrice(x.id),free:neonPrice(x.id)===0,
    owned:neonEntitled(u,x.id),enabled:ns.neonEnabled!==false}));}

const PROFILE_BGS=[
 {id:'bg-royal',name:'ملكي دهبي 👑',css:'linear-gradient(135deg,#120d00,#5c4300 45%,#b8860b 75%,#ffd54f)',price:0},
 {id:'bg-night',name:'ليل هادي 🌙',css:'linear-gradient(160deg,#050816,#14213d 55%,#3a506b)',price:0},
 {id:'bg-ocean',name:'محيط 🌊',css:'linear-gradient(150deg,#012a4a,#014f86 50%,#00b4d8)',price:0},
 {id:'bg-rose',name:'وردي 🌸',css:'linear-gradient(150deg,#590d22,#a4133c 55%,#ff8fab)',price:0},
 {id:'bg-forest',name:'غابة 🌿',css:'linear-gradient(150deg,#081c15,#1b4332 55%,#40916c)',price:0},
 {id:'bg-sunset',name:'غروب 🌅',css:'linear-gradient(150deg,#370617,#9d0208 45%,#faa307)',price:0},
 {id:'bg-neon',name:'نيون 💜',css:'linear-gradient(135deg,#0d0221,#3a0ca3 45%,#d500f9 75%,#00e5ff)',price:250},
 {id:'bg-galaxy',name:'مجرة ✨',css:'radial-gradient(circle at 25% 20%,#7b2cbf,transparent 35%),radial-gradient(circle at 80% 75%,#00b4d8,transparent 35%),linear-gradient(150deg,#03071e,#240046)',price:350},
 {id:'bg-fire',name:'ناري 🔥',css:'linear-gradient(150deg,#160300,#7f1d1d 45%,#ea580c 75%,#facc15)',price:350},
 {id:'bg-diamond',name:'ماسي 💎',css:'linear-gradient(135deg,#082f49,#0369a1 45%,#7dd3fc 75%,#f0f9ff)',price:500},
 {id:'bg-candy',name:'حلوى 🍬',css:'linear-gradient(135deg,#ff2fb3,#ff8ae2 45%,#00e5ff)',price:300},
 {id:'bg-ice',name:'جليد ❄️',css:'linear-gradient(150deg,#0c4a6e,#0284c7 50%,#bae6fd)',price:300},
 {id:'bg-lava',name:'لافا 🌋',css:'radial-gradient(circle at 70% 85%,#facc15,transparent 30%),linear-gradient(160deg,#09090b,#7f1d1d 60%,#ea580c)',price:450},
 {id:'bg-aurora',name:'شفق 🌌',css:'linear-gradient(140deg,#022c22,#065f46 35%,#7c3aed 70%,#06b6d4)',price:450},
 {id:'bg-rainbow',name:'قوس قزح 🌈',css:'linear-gradient(120deg,#ef4444,#f59e0b 25%,#22c55e 50%,#06b6d4 75%,#8b5cf6)',price:600},
 {id:'bg-flashoo',name:'فلاشوو الأسطوري ⚡',css:'linear-gradient(130deg,#000,#7a1200 30%,#b8860b 52%,#ffd54f 65%,#d500f9 85%,#00e5ff)',price:1000}
];
const BASE_PROFILE_BG_BY_ID=Object.fromEntries(PROFILE_BGS.map(x=>[x.id,x]));
function profileBgSettings(){const st=ownerSettings();
  const def={enabled:true,uploadEnabled:true,uploadPriceGold:500,uploadFreeForVip:true,free:["bg-royal","bg-night","bg-ocean","bg-rose","bg-forest","bg-sunset"],disabled:[],prices:{"bg-neon":250,"bg-galaxy":350,"bg-fire":350,"bg-diamond":500,"bg-candy":300,"bg-ice":300,"bg-lava":450,"bg-aurora":450,"bg-rainbow":600,"bg-flashoo":1000}};
  st.profileBackgrounds=Object.assign({},def,st.profileBackgrounds||{});const b=st.profileBackgrounds;
  b.enabled=b.enabled!==false;b.uploadEnabled=b.uploadEnabled!==false;b.uploadFreeForVip=b.uploadFreeForVip!==false;
  b.uploadPriceGold=Math.min(1000000,Math.max(0,Math.floor(Number(b.uploadPriceGold)||0)));
  b.free=Array.isArray(b.free)?[...new Set(b.free.filter(id=>profileBgById(id)))]:def.free;
  b.disabled=Array.isArray(b.disabled)?[...new Set(b.disabled.filter(id=>profileBgById(id)))]:[];
  b.prices=Object.assign({},def.prices,b.prices||{});
  for(const id of Object.keys(b.prices)){if(!profileBgById(id))delete b.prices[id];
    else b.prices[id]=Math.min(1000000,Math.max(0,Math.floor(Number(b.prices[id])||0)));}
  return b;}
function profileBgPrice(id){const b=profileBgSettings();return b.free.includes(id)?0:(b.prices[id]??profileBgById(id).price);}
function profileBgAvailable(id){const b=profileBgSettings();return !!profileBgById(id)&&!b.disabled.includes(id)&&!catalogDisabled('backgrounds',id);}
function profileBgEntitled(u,id){return profileBgAvailable(id)&&(isMalik(u)||(u.profileBgOwned||[]).includes(id)||profileBgPrice(id)===0);}
function profileBgUploadEntitled(u){const b=profileBgSettings();
  return isMalik(u)||!!u.profileBgUploadUnlocked||(b.uploadFreeForVip&&isVip(u))||b.uploadPriceGold===0;}
function profileBgCatalogView(u){const b=profileBgSettings();
  return profileBgs().map(x=>({...x,price:profileBgPrice(x.id),free:profileBgPrice(x.id)===0,
    available:profileBgAvailable(x.id),owned:profileBgEntitled(u,x.id),enabled:b.enabled}));}
// v3.10.15: الغلاف والخلفية صورة واحدة محفوظة مرة واحدة في cover
function unifiedProfileImage(u){return (u&&(u.cover||u.profileBgCustom))||''}
function setUnifiedProfileImage(u,a){u.cover=a||'';u.profileBgCustom='';u.profileBg=a?'custom':'';
  if(a)u.profileBgUploadUnlocked=true;
  u.coverPos={x:50,y:50,zoom:1};u.profileBgPos={x:50,y:50,zoom:1};}
function effectiveProfileBg(u){const b=profileBgSettings();
  if(!u||u.rank==='guest')return '';
  if(!b.enabled&&!isMalik(u))return '';
  if(u.profileBg==='custom')return unifiedProfileImage(u)?'custom':'';
  return profileBgEntitled(u,u.profileBg)?u.profileBg:'';}
function cleanNameStyle(v){
  v=v||{};const hex=x=>/^#[0-9a-f]{6}$/i.test(String(x||''))?String(x):'';
  return {font:NAME_FONTS.includes(v.font)?v.font:'Cairo',color:hex(v.color),color2:hex(v.color2),
    gradient:!!v.gradient,glow:!!v.glow,bold:v.bold!==false,
    decoration:NAME_DECORATIONS.includes(v.decoration)?v.decoration:'none',
    neonId:neonById(v.neonId)?v.neonId:'',neonAnimated:false};}
function nameStyleUnlocked(u){const ns=nameStyleSettings();
  return isMalik(u)||!!u.nameStyleUnlocked||(ns.freeForVip&&isVip(u));}
function effectiveNameStyle(u){
  const st=cleanNameStyle(u&&u.nameStyle);const ns=nameStyleSettings();
  if(!ns.enabled&&!isMalik(u))return cleanNameStyle({});
  if(!ns.allowFonts)st.font='Cairo';
  if(!ns.allowGradient)st.gradient=false;
  if(!ns.allowGlow)st.glow=false;
  if(!ns.allowBold)st.bold=true;
  if(!ns.allowDecorations)st.decoration='none';
  if(st.neonId){
    if(ns.neonEnabled===false&&!isMalik(u))st.neonId='';
    else if(!neonEntitled(u,st.neonId))st.neonId='';
    else{const nc=neonById(st.neonId);st.color=nc.color;st.color2=nc.color2;
      st.gradient=true;st.glow=true;st.neonAnimated=!!nc.animated&&ns.neonAllowAnimated!==false;}
  }
  return st;}
function level(u) { return Math.min(100, Math.floor(Math.sqrt((u.points || 0) / 10)) + 1); }
function rankDisplay(u) {
  const r=rankOf(u);
  if (u.rank === 'malik') return '👑 مالك الموقع';
  if (r.rankNo) return r.label + ' · رتبة ' + r.rankNo;
  if (u.rank === 'guest') return 'زائر';
  return 'عضو · مستوى ' + level(u);
}

// ===== v3.10.14 أوامر النظام كلها في لوحة تحكم المالك =====
const CATALOG_KINDS=['stickers','gifts','sounds','efehat','comics','animatedFaces','cinemaStickers','uploadedStickers','backgrounds','neon','shop'];
function systemSettings(){const st=ownerSettings();
  st.system=st.system||{};const y=st.system;
  y.features=(y.features&&typeof y.features==='object')?y.features:{};
  y.catalogs=y.catalogs||{};y.removed=y.removed||{};y.disabled=y.disabled||{};
  for(const k of CATALOG_KINDS){
    if(!Array.isArray(y.catalogs[k]))y.catalogs[k]=[];
    if(!Array.isArray(y.removed[k]))y.removed[k]=[];
    if(!Array.isArray(y.disabled[k]))y.disabled[k]=[];
  }
  y.prices=y.prices||{};y.prices.shop=(y.prices.shop&&typeof y.prices.shop==='object')?y.prices.shop:{};
  y.edits=(y.edits&&typeof y.edits==='object')?y.edits:{};
  y.deletedItems=(y.deletedItems&&typeof y.deletedItems==='object')?y.deletedItems:{};
  for(const k of ['efehat','comics','animatedFaces','cinemaStickers','uploadedStickers']){
    if(!y.edits[k]||typeof y.edits[k]!=='object'||Array.isArray(y.edits[k]))y.edits[k]={};
    if(!Array.isArray(y.deletedItems[k]))y.deletedItems[k]=[];
  }
  return y;}
function catalogRemoved(kind,id){return systemSettings().removed[kind].includes(String(id));}
function catalogDisabled(kind,id){return systemSettings().disabled[kind].includes(String(id));}
function customCatalog(kind){return systemSettings().catalogs[kind]||[];}
function catalogEdit(kind,id){const y=systemSettings();return (y.edits[kind]&&y.edits[kind][String(id)])||null;}
function applyCatalogEdit(kind,item){const e=catalogEdit(kind,item&&item.id);return e?{...item,...e,id:item.id,custom:!!item.custom}:item;}
function canEditDeleteCatalog(u,kind){return !!u&&((kind==='efehat'||kind==='comics'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')?(u.rank==='malik'||u.rank==='owner'):u.rank==='malik');}
function canAddCatalog(u,kind){return !!u&&((kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')?(u.rank==='malik'||u.rank==='owner'):u.rank==='malik');}
function neonColors(){return [...NEON_COLORS,...customCatalog('neon')]
  .filter(x=>!catalogRemoved('neon',x.id)&&!catalogDisabled('neon',x.id));}
function neonById(id){id=String(id||'');if(catalogRemoved('neon',id))return null;
  return BASE_NEON_BY_ID[id]||customCatalog('neon').find(x=>x.id===id)||null;}
function profileBgs(){return [...PROFILE_BGS,...customCatalog('backgrounds')]
  .filter(x=>!catalogRemoved('backgrounds',x.id)&&!catalogDisabled('backgrounds',x.id));}
function profileBgById(id){id=String(id||'');if(catalogRemoved('backgrounds',id))return null;
  return BASE_PROFILE_BG_BY_ID[id]||customCatalog('backgrounds').find(x=>x.id===id)||null;}
function allStickers(){return [...STICKERS,...customCatalog('stickers')]
  .filter(x=>!catalogRemoved('stickers',x.id)&&!catalogDisabled('stickers',x.id))
  .concat(animatedFacesCatalog()).concat(cinemaStickersCatalog()).concat(uploadedStickersCatalog());}
function stickerById(id){id=String(id||'');
  if(catalogRemoved('stickers',id)||catalogDisabled('stickers',id))return null;
  return STICKER_BY_ID.get(id)||customCatalog('stickers').find(x=>x.id===id)||animatedFaceById(id)||cinemaStickerById(id)||uploadedStickerById(id)||null;}
function shopItems(){const prices=systemSettings().prices.shop;
  return [...SHOP,...customCatalog('shop')]
    .filter(x=>!catalogRemoved('shop',x.id)&&!catalogDisabled('shop',x.id))
    .map(x=>prices[x.id]?{...x,...prices[x.id]}:x);}
function giftCatalog(){const out={};
  for(const [id,g] of Object.entries(GIFTS))
    if(!catalogRemoved('gifts',id)&&!catalogDisabled('gifts',id))out[id]={id,...g};
  for(const g of customCatalog('gifts'))
    if(!catalogRemoved('gifts',g.id)&&!catalogDisabled('gifts',g.id))out[g.id]={...g};
  return out;}
function giftById(id){return giftCatalog()[String(id||'')]||null;}
function soundCatalog(){const out={};
  for(const [id,g] of Object.entries(SOUNDBOARD))
    if(!catalogRemoved('sounds',id)&&!catalogDisabled('sounds',id))out[id]={id,...g,tone:id};
  for(const g of customCatalog('sounds'))
    if(!catalogRemoved('sounds',g.id)&&!catalogDisabled('sounds',g.id))out[g.id]={...g};
  return out;}
function soundById(id){return soundCatalog()[String(id||'')]||null;}
// 🎭 إفيهات مصنفة: عبارات مصرية أصلية مولّدة هنا، مافيش أي مقطع فيلم أو صوت فنان.
// المالك بس يقدر يرفع MP3 بتاعه من أوامر النظام (ملفات ليه حق استخدامها).
const EFEHAT_CATS=["قصف جبهة", "صدمة", "ترحيب", "ضحك", "انسحاب", "حب", "سلام"];
const EFEHAT=[{"id": "ef0-1", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "الكلام خلص والجبهة وقعت يا بطل", "text": "الكلام خلص والجبهة وقعت يا بطل"}, {"id": "ef0-2", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "دي مش قفشة دي ضربة قاضية", "text": "دي مش قفشة دي ضربة قاضية"}, {"id": "ef0-3", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "ردك وصل بس متأخر أوي", "text": "ردك وصل بس متأخر أوي"}, {"id": "ef0-4", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "الجبهة بتستغيث حد يلحقها", "text": "الجبهة بتستغيث حد يلحقها"}, {"id": "ef0-5", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "كلامك تقيل بس دماغك خفيفة", "text": "كلامك تقيل بس دماغك خفيفة"}, {"id": "ef0-6", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "القصف اشتغل والهدوء انتهى", "text": "القصف اشتغل والهدوء انتهى"}, {"id": "ef0-7", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "دي آخر محاولة قبل ما نسكتك", "text": "دي آخر محاولة قبل ما نسكتك"}, {"id": "ef0-8", "cat": "قصف جبهة", "icon": "💥", "tone": "drumroll", "name": "صوت الجبهة وصل لآخر الشارع", "text": "صوت الجبهة وصل لآخر الشارع"}, {"id": "ef1-1", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "إيه اللي حصل ده يا جدعان", "text": "إيه اللي حصل ده يا جدعان"}, {"id": "ef1-2", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "أنا مصدوم ومش مصدق عينيا", "text": "أنا مصدوم ومش مصدق عينيا"}, {"id": "ef1-3", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "الخبر نزل عليا زي الصاعقة", "text": "الخبر نزل عليا زي الصاعقة"}, {"id": "ef1-4", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "وقف كل حاجة وفهمني بالراحة", "text": "وقف كل حاجة وفهمني بالراحة"}, {"id": "ef1-5", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "دي مفاجأة ولا كاميرا خفية", "text": "دي مفاجأة ولا كاميرا خفية"}, {"id": "ef1-6", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "قلبي وقع في رجليا", "text": "قلبي وقع في رجليا"}, {"id": "ef1-7", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "مش معقول اللي سمعته ده", "text": "مش معقول اللي سمعته ده"}, {"id": "ef1-8", "cat": "صدمة", "icon": "😱", "tone": "shock", "name": "الصدمة خدت مني الكلام", "text": "الصدمة خدت مني الكلام"}, {"id": "ef2-1", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "نورت الدنيا كلها يا غالي", "text": "نورت الدنيا كلها يا غالي"}, {"id": "ef2-2", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "أهلا بيك في بيتك ومكانك", "text": "أهلا بيك في بيتك ومكانك"}, {"id": "ef2-3", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "القعدة كملت بيك يا بطل", "text": "القعدة كملت بيك يا بطل"}, {"id": "ef2-4", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "وحشتنا والله يا نجم السهرة", "text": "وحشتنا والله يا نجم السهرة"}, {"id": "ef2-5", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "خطوة عزيزة ووشك منور", "text": "خطوة عزيزة ووشك منور"}, {"id": "ef2-6", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "تعالى اقعد جنبنا الحكاية تبدأ", "text": "تعالى اقعد جنبنا الحكاية تبدأ"}, {"id": "ef2-7", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "يا مرحب باللي جايب الفرحة معاه", "text": "يا مرحب باللي جايب الفرحة معاه"}, {"id": "ef2-8", "cat": "ترحيب", "icon": "👋", "tone": "fanfare", "name": "وجودك عامل بهجة في المكان", "text": "وجودك عامل بهجة في المكان"}, {"id": "ef3-1", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "الضحك غلبني ومش قادر أبطل", "text": "الضحك غلبني ومش قادر أبطل"}, {"id": "ef3-2", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "دي قفشة تدرس في الجامعات", "text": "دي قفشة تدرس في الجامعات"}, {"id": "ef3-3", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "بطني وجعتني من كتر الضحك", "text": "بطني وجعتني من كتر الضحك"}, {"id": "ef3-4", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "ارحمني شوية يا نجم الكوميديا", "text": "ارحمني شوية يا نجم الكوميديا"}, {"id": "ef3-5", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "الكلمة دي قتلتني ضحك", "text": "الكلمة دي قتلتني ضحك"}, {"id": "ef3-6", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "أنا واقع على الأرض من الضحك", "text": "أنا واقع على الأرض من الضحك"}, {"id": "ef3-7", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "دي مش نكتة دي قنبلة ضحك", "text": "دي مش نكتة دي قنبلة ضحك"}, {"id": "ef3-8", "cat": "ضحك", "icon": "😂", "tone": "laugh", "name": "كفاية كده هعيط من الضحك", "text": "كفاية كده هعيط من الضحك"}, {"id": "ef4-1", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "أنا ماشي وسايبلكم الساحة", "text": "أنا ماشي وسايبلكم الساحة"}, {"id": "ef4-2", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "الانسحاب دلوقتي أشرف حل", "text": "الانسحاب دلوقتي أشرف حل"}, {"id": "ef4-3", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "خلاص أنا بره اللعبة دي", "text": "خلاص أنا بره اللعبة دي"}, {"id": "ef4-4", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "سلام مؤقت وهرجع أقوى", "text": "سلام مؤقت وهرجع أقوى"}, {"id": "ef4-5", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "كفاية كلام أنا انسحبت", "text": "كفاية كلام أنا انسحبت"}, {"id": "ef4-6", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "الباب ورايا والهدوء قدامي", "text": "الباب ورايا والهدوء قدامي"}, {"id": "ef4-7", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "أنا خلصت دوري هنا", "text": "أنا خلصت دوري هنا"}, {"id": "ef4-8", "cat": "انسحاب", "icon": "🚪", "tone": "sad", "name": "انسحاب تكتيكي يا جماعة", "text": "انسحاب تكتيكي يا جماعة"}, {"id": "ef5-1", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "قلبي اختارك من غير ما يستأذن", "text": "قلبي اختارك من غير ما يستأذن"}, {"id": "ef5-2", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "وجودك جنبي أحلى من الدنيا", "text": "وجودك جنبي أحلى من الدنيا"}, {"id": "ef5-3", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "عيني ما بتشوفش غيرك", "text": "عيني ما بتشوفش غيرك"}, {"id": "ef5-4", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "حبك ساكن قلبي ومتربع", "text": "حبك ساكن قلبي ومتربع"}, {"id": "ef5-5", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "انت الحكاية وكل الحكايات", "text": "انت الحكاية وكل الحكايات"}, {"id": "ef5-6", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "ضحكتك بتخطف قلبي كل مرة", "text": "ضحكتك بتخطف قلبي كل مرة"}, {"id": "ef5-7", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "معاك العمر ليه طعم تاني", "text": "معاك العمر ليه طعم تاني"}, {"id": "ef5-8", "cat": "حب", "icon": "❤️", "tone": "heartbeat", "name": "قلبي بينده عليك دايما", "text": "قلبي بينده عليك دايما"}, {"id": "ef6-1", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "سلام على الناس الحلوة كلها", "text": "سلام على الناس الحلوة كلها"}, {"id": "ef6-2", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "أشوفكم على خير يا حبايب", "text": "أشوفكم على خير يا حبايب"}, {"id": "ef6-3", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "تصبحوا على ألف خير", "text": "تصبحوا على ألف خير"}, {"id": "ef6-4", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "سلامي يوصل لكل الغاليين", "text": "سلامي يوصل لكل الغاليين"}, {"id": "ef6-5", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "خلاص أنا ماشي دعواتكم", "text": "خلاص أنا ماشي دعواتكم"}, {"id": "ef6-6", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "سلام ومحبة لآخر العمر", "text": "سلام ومحبة لآخر العمر"}, {"id": "ef6-7", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "نتقابل قريب على خير", "text": "نتقابل قريب على خير"}, {"id": "ef6-8", "cat": "سلام", "icon": "🕊️", "tone": "yaSalam", "name": "سلام يا أجمل صحبة", "text": "سلام يا أجمل صحبة"}];
const EFEHAT_MAX_BYTES=512*1024;
function efehatCatalog(){const out={};
  for(const g of EFEHAT)
    if(!catalogRemoved('efehat',g.id)&&!catalogDisabled('efehat',g.id))out[g.id]=applyCatalogEdit('efehat',{...g});
  for(const g of customCatalog('efehat'))
    if(!catalogRemoved('efehat',g.id)&&!catalogDisabled('efehat',g.id)){
      const x=applyCatalogEdit('efehat',{...g});
      out[g.id]={...x,audio:x.audioUrl||(x.audio?'/api/efehat/'+g.id+'/audio':'')};}
  return out;}
function efehatById(id){return efehatCatalog()[String(id||'')]||null;}
const efehatLast=new Map(); // userId -> ts (تهدئة ضد الإزعاج)

// 🗯️ كومكس مصري مضحك: مشاهد وكلام أصلي مرسوم SVG/CSS في الواجهة،
// مافيش أي صورة فنان أو لقطة فيلم أو مسرحية. الكتالوج بيتحمل عند فتح اللوحة بس عشان النت الضعيف.
const COMICS_CATS=["قصف وردح خفيف","صدمة ودهشة","ضحك وقفشات","ترحيب وسلام","حب ودلع","انسحاب وهروب"];
const COMICS_SAVED_CAT='من النت';
const COMICS_CAT_ICONS={"قصف وردح خفيف":"💥","صدمة ودهشة":"😱","ضحك وقفشات":"😂","ترحيب وسلام":"👋","حب ودلع":"❤️","انسحاب وهروب":"🚪"};
const COMICS_SCENES=['burst','shock','laugh','wave','love','run','facepalm','thumbs','sleep','dance','angry','wink'];
const COMICS_CHARACTERS=['boy','girl','cat','robot','penguin','king'];
const COMICS_PROPS=['tea','phone','heart','star','door','mic','ball','money'];
const COMICS_PALETTES=['sunny','candy','mint','sky','royal','fire'];
const COMICS_CAPTIONS={
"قصف وردح خفيف":["الجبهة وقعت ومحتاجة إسعاف","دي قفشة ولا ضربة جزاء","كلامك وصل بس الرد تاه","استنى أجيب كرسي وأتفرج","القصف شغال والهدوء في إجازة","ردك محتاج تحديث نظام","دي آخر جولة قبل الصمت","صوت الجبهة سمعه آخر الشارع"],
"صدمة ودهشة":["إيه ده يا جدعان","أنا شفت اللي شفته بجد","الصدمة خدت مني الكلام","وقف المشهد وفهمني","دي مفاجأة ولا كاميرا خفية","قلبي عمل إعادة تشغيل","مش معقول اللي حصل","عينيا مش مصدقة لحد دلوقتي"],
"ضحك وقفشات":["بطني وجعتني من الضحك","دي قفشة تتدرس في الجامعة","ارحمني أنا مش قادر أبطل","الكلمة دي قنبلة ضحك","أنا واقع على الأرض","ضحكتي سبقت كلامي","كفاية هعيط من الضحك","دي نكتة ولا سحر أسود"],
"ترحيب وسلام":["نورت القعدة يا غالي","أهلا بيك في بيتك","القعدة كملت بيك","وحشتنا يا نجم السهرة","خطوة عزيزة ووشك منور","تعالى الحكاية هتبدأ","يا مرحب بالفرحة كلها","سلام على الناس الحلوة"],
"حب ودلع":["قلبي اختارك من غير استئذان","ضحكتك خطفت قلبي","وجودك جنبي أحلى دنيا","عيني ما بتشوفش غيرك","انت الحكاية وكل الحكايات","حبك ساكن قلبي ومتربع","معاك العمر ليه طعم تاني","قلبي بينده عليك دايما"],
"انسحاب وهروب":["أنا ماشي وسايبلكم الساحة","انسحاب تكتيكي يا جماعة","الباب ورايا والهدوء قدامي","خلاص أنا بره اللعبة","سلام مؤقت وهرجع أقوى","كفاية كلام أنا انسحبت","أنا خلصت دوري هنا","الهروب نص الجدعنة دلوقتي"]};
const COMICS=COMICS_CATS.flatMap((cat,ci)=>COMICS_CAPTIONS[cat].map((caption,i)=>({
  id:'cm'+ci+'-'+(i+1),cat,icon:COMICS_CAT_ICONS[cat],name:caption,text:caption,caption,
  scene:COMICS_SCENES[(ci*3+i)%COMICS_SCENES.length],
  character:COMICS_CHARACTERS[(ci+i)%COMICS_CHARACTERS.length],
  prop:COMICS_PROPS[(ci*2+i)%COMICS_PROPS.length],
  palette:COMICS_PALETTES[(ci+i)%COMICS_PALETTES.length],custom:false})));
function comicsCatalog(){const out={};
  for(const g of COMICS)
    if(!catalogRemoved('comics',g.id)&&!catalogDisabled('comics',g.id))out[g.id]=applyCatalogEdit('comics',{...g});
  for(const g of customCatalog('comics'))
    if(!catalogRemoved('comics',g.id)&&!catalogDisabled('comics',g.id))out[g.id]=applyCatalogEdit('comics',{...g});
  return out;}
function comicById(id){return comicsCatalog()[String(id||'')]||null;}
function comicsVersion(){return crypto.createHash('sha1')
  .update(JSON.stringify(Object.values(comicsCatalog()))).digest('hex').slice(0,16);}
const comicsLast=new Map(); // userId -> ts (تهدئة ضد الإزعاج)

// 😍 أداة الفيسات المتحركة فاضية من v3.10.32: مافيش عناصر جاهزة، المالك والأونر يضيفوا من عندهم برابط/رفع بس.
const ANIMATED_FACE_CATS=['ضحك','حب ودلع','صدمة ودهشة','كسوف وخجل','نوم وكسل','احتفال وفرحة'];
const ANIMATED_FACE_ICONS={'ضحك':'😂','حب ودلع':'😍','صدمة ودهشة':'😱','كسوف وخجل':'🥺','نوم وكسل':'😴','احتفال وفرحة':'🥳'};
const ANIMATED_FACES=[]; // v3.10.32: اتشالت الفيسات الجاهزة، الأداة فاضية لإضافة المالك والأونر من عندهم
const ANIMATED_FACE_MAX_BYTES=512*1024;
function safeAnimatedFace(x){const y={...x};const uploaded=!!y.imageData;delete y.imageData;
  if(uploaded){y.image='/api/animated-faces/'+y.id+'/image';y.content=y.image;y.type='image';}
  else if(y.imageUrl){y.image=y.imageUrl;y.content=y.imageUrl;y.type='image';}
  return y;}
function animatedFacesCatalog(){const out=[];
  for(const g of ANIMATED_FACES)
    if(!catalogRemoved('animatedFaces',g.id)&&!catalogDisabled('animatedFaces',g.id))
      out.push(safeAnimatedFace(applyCatalogEdit('animatedFaces',{...g})));
  for(const g of customCatalog('animatedFaces'))
    if(!catalogRemoved('animatedFaces',g.id)&&!catalogDisabled('animatedFaces',g.id))
      out.push(safeAnimatedFace(applyCatalogEdit('animatedFaces',{...g})));
  return out;}
function animatedFaceById(id){id=String(id||'');
  return animatedFacesCatalog().find(x=>x.id===id)||null;}
function animatedFacesVersion(){return crypto.createHash('sha1')
  .update(JSON.stringify(animatedFacesCatalog())).digest('hex').slice(0,16);}
function cleanAnimatedFaceMedia(raw,current){
  raw=raw||{};current=current||{};
  let imageData=current.imageData||'',imageUrl=current.imageUrl||'',source=current.source||'',sizeBytes=Number(current.sizeBytes)||0;
  if(raw.removeImage){imageData='';imageUrl='';source='';sizeBytes=0;}
  else if(raw.image){
    const m=String(raw.image).match(/^data:image\/(gif|png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/);
    if(!m)return{error:'الصورة لازم تكون GIF أو PNG أو JPG أو WebP بس 😍'};
    const buf=Buffer.from(m[2],'base64');
    if(!buf.length||buf.length>ANIMATED_FACE_MAX_BYTES)
      return{error:'الصورة أكبر من 512 كيلوبايت، صغّرها الأول عشان الشات يفضل خفيف 😍'};
    const gif=buf.length>6&&buf.toString('ascii',0,6).startsWith('GIF8');
    const png=buf.length>8&&buf[0]===0x89&&buf[1]===0x50&&buf[2]===0x4e&&buf[3]===0x47;
    const jpg=buf.length>3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff;
    const webp=buf.length>12&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP';
    const ok=(m[1]==='gif'&&gif)||(m[1]==='png'&&png)||(m[1]==='jpeg'&&jpg)||(m[1]==='webp'&&webp);
    if(!ok)return{error:'الملف ده مش صورة حقيقية من النوع المكتوب 😍'};
    imageData='data:image/'+m[1]+';base64,'+buf.toString('base64');
    imageUrl='';source='phone';sizeBytes=buf.length;
  }else if(Object.prototype.hasOwnProperty.call(raw,'imageUrl')){
    const v=String(raw.imageUrl||'').trim();
    if(!v){if(imageUrl){imageUrl='';if(!imageData){source='';sizeBytes=0;}}}
    else{
      let u;try{u=new URL(v)}catch(e){return{error:'الرابط مش صحيح، الصق رابط صورة أو GIF مباشر يبدأ بـ https 😍'}}
      if(u.protocol!=='https:'||u.username||u.password||v.length>1000||
         !/\.(gif|png|jpe?g|webp)$/i.test(u.pathname))
        return{error:'لازم رابط صورة مباشر https وينتهي بـ gif أو png أو jpg أو webp، من غير صفحة وسيطة 😍'};
      imageUrl=u.href;imageData='';source='url';sizeBytes=0;
    }
  }
  return{imageData,imageUrl,source,sizeBytes};}

// 🎬 أداة قفشات السينما فاضية من v3.10.32: مافيش عناصر جاهزة، المالك والأونر يضيفوا من عندهم برابط/رفع بس.
const CINEMA_CATS=['قفشات','ردود سريعة','قصف جبهة','صدمة','ضحك','انسحاب'];
const CINEMA_ICONS={'قفشات':'🎬','ردود سريعة':'⚡','قصف جبهة':'💥','صدمة':'😱','ضحك':'😂','انسحاب':'🚪'};
const CINEMA_STICKERS=[]; // v3.10.32: اتشالت قفشات السينما الجاهزة، الأداة فاضية لإضافة المالك والأونر من عندهم
function safeCinemaSticker(x){const y={...x};const uploaded=!!y.imageData;delete y.imageData;
  if(uploaded){y.image='/api/cinema-stickers/'+y.id+'/image';y.content=y.image;y.type='image';}
  else if(y.imageUrl){y.image=y.imageUrl;y.content=y.imageUrl;y.type='image';}
  return y;}
function cinemaStickersCatalog(){const out=[];
  for(const g of CINEMA_STICKERS)
    if(!catalogRemoved('cinemaStickers',g.id)&&!catalogDisabled('cinemaStickers',g.id))
      out.push(safeCinemaSticker(applyCatalogEdit('cinemaStickers',{...g})));
  for(const g of customCatalog('cinemaStickers'))
    if(!catalogRemoved('cinemaStickers',g.id)&&!catalogDisabled('cinemaStickers',g.id))
      out.push(safeCinemaSticker(applyCatalogEdit('cinemaStickers',{...g})));
  return out;}
function cinemaStickerById(id){id=String(id||'');
  return cinemaStickersCatalog().find(x=>x.id===id)||null;}
function cinemaStickersVersion(){return crypto.createHash('sha1')
  .update(JSON.stringify(cinemaStickersCatalog())).digest('hex').slice(0,16);}

// 📱 v3.10.37 استيكرات المالك والأونر المرفوعة من الهاتف: قسم مستقل واضح في لوحة الإيموشنات.
const UPLOADED_STICKER_CATS=['استيكراتي','ضحك','حب ودلع','قفشات','ترحيب','صدمة','احتفال','شخصيات'];
const UPLOADED_STICKER_ICONS={'استيكراتي':'📱','ضحك':'😂','حب ودلع':'😍','قفشات':'🎬','ترحيب':'👋','صدمة':'😱','احتفال':'🥳','شخصيات':'👑'};
function safeUploadedSticker(x){const y={...x};const uploaded=!!y.imageData;delete y.imageData;
  if(uploaded){y.image='/api/uploaded-stickers/'+y.id+'/image';y.content=y.image;y.type='image';}
  else if(y.imageUrl){y.image=y.imageUrl;y.content=y.imageUrl;y.type='image';}
  y.kind='uploadedStickers';return y;}
function uploadedStickersCatalog(){const out=[];
  for(const g of customCatalog('uploadedStickers'))
    if(!catalogRemoved('uploadedStickers',g.id)&&!catalogDisabled('uploadedStickers',g.id))
      out.push(safeUploadedSticker(applyCatalogEdit('uploadedStickers',{...g})));
  return out;}
function uploadedStickerById(id){id=String(id||'');
  return uploadedStickersCatalog().find(x=>x.id===id)||null;}
function uploadedStickersVersion(){return crypto.createHash('sha1')
  .update(JSON.stringify(uploadedStickersCatalog())).digest('hex').slice(0,16);}

// 🌐 v3.10.32 بحث صور/كومكس على النت من مصادر مرخصة بس:
// Wikimedia Commons + Openverse (CC BY / CC BY-SA / CC0 / Public domain).
// مافيش سحب لقطات أفلام أو حزم فنانين من مواقع غير مرخصة، وكل نتيجة شايلة مصدرها وترخيصها وصاحبها.
const externalComicCache=new Map(); // resultId -> {item,expires}
const externalComicSearchCache=new Map(); // query|cursor -> {ts,data}
const externalComicRate=new Map(); // userId -> [timestamps]
function stripHtmlText(v){
  return String(v||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ')
    .replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
    .replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\s+/g,' ').trim();
}
function cleanExternalUrl(v,hosts){
  try{
    const u=new URL(String(v||''));
    if(u.protocol!=='https:'||u.username||u.password)return '';
    if(hosts&&!hosts.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))return '';
    u.search='';u.hash='';return u.href;
  }catch(e){return '';}
}
function allowedFreeLicense(v){
  const x=String(v||'').trim().toLowerCase().replace(/_/g,' ');
  return x==='public domain'||x==='cc0'||x==='pdm'||/^cc by(?:-sa)?(?: \d(?:\.\d)?)?$/.test(x)||
    x==='by'||x==='by-sa';
}
function externalComicId(source,sourceId,imageUrl){
  return 'ext-'+crypto.createHash('sha1').update(source+'|'+sourceId+'|'+imageUrl).digest('hex').slice(0,20);
}
function rememberExternalComic(item){
  const now=Date.now();
  for(const [id,x] of externalComicCache)if(x.expires<now)externalComicCache.delete(id);
  externalComicCache.set(item.id,{item,expires:now+30*60*1000});
  while(externalComicCache.size>1000)externalComicCache.delete(externalComicCache.keys().next().value);
  return item;
}
function externalComicById(id){
  const x=externalComicCache.get(String(id||''));
  if(!x||x.expires<Date.now()){externalComicCache.delete(String(id||''));return null;}
  return x.item;
}
function comicSearchVariants(q){
  q=String(q||'').replace(/\s+/g,' ').trim().slice(0,80);
  const out=[];const add=v=>{v=String(v||'').replace(/\s+/g,' ').trim();if(v&&!out.includes(v))out.push(v);};
  const norm=q.replace(/[إأآ]/g,'ا').replace(/ة/g,'ه');
  const aliases={'عادل امام':'Adel Imam','عادل إمام':'Adel Imam','محمد هنيدي':'Mohamed Henedy',
    'احمد حلمي':'Ahmed Helmy','أحمد حلمي':'Ahmed Helmy','كريم عبد العزيز':'Karim Abdel Aziz'};
  // الاسم الإنجليزي المعروف أدق في ويكيميديا من «امام» اللي ممكن تجيب صور «أمام» حاجة
  if(aliases[q])add(aliases[q]);if(aliases[norm])add(aliases[norm]);
  add(q);
  // بحث ويكيميديا حساس للهمزة أحيانا: «عادل امام» لازم توصل لـ«عادل إمام»
  add(q.replace(/امام/g,'إمام').replace(/احمد/g,'أحمد').replace(/ابراهيم/g,'إبراهيم')
    .replace(/اسماعيل/g,'إسماعيل').replace(/ايهاب/g,'إيهاب'));
  add(q.replace(/Emam/gi,'Imam'));
  return out.slice(0,4);
}
async function fetchJsonWithTimeout(url,ms){
  const ctrl=new AbortController();const to=setTimeout(()=>ctrl.abort(),ms||7000);
  try{
    const r=await fetch(url,{headers:{'User-Agent':'FlashooChat/3.10.29 (standalone Arabic chat; licensed image search)',
      'Accept':'application/json'},signal:ctrl.signal});
    if(!r.ok){const e=new Error('http '+r.status);e.status=r.status;throw e;}
    return await r.json();
  }finally{clearTimeout(to);}
}
function parseWikimediaComicPages(data,variant){
  const pages=Object.values((data&&data.query&&data.query.pages)||{})
    .sort((a,b)=>(a.index||0)-(b.index||0));
  const items=[];
  for(const page of pages){
    const ii=(page.imageinfo||[])[0]||{};const md=ii.extmetadata||{};
    const license=stripHtmlText(md.LicenseShortName&&md.LicenseShortName.value);
    if(!allowedFreeLicense(license))continue;
    if(!['image/jpeg','image/png','image/gif','image/webp'].includes(ii.mime))continue;
    if((ii.width||0)<100||(ii.height||0)<80||(ii.size||0)>12*1024*1024)continue;
    const imageUrl=cleanExternalUrl(ii.thumburl||ii.url,['wikimedia.org']);
    const sourcePage=cleanExternalUrl(ii.descriptionurl,['wikimedia.org']);
    if(!imageUrl||!sourcePage)continue;
    const title=String(page.title||'').replace(/^File:/,'').replace(/\.[a-z0-9]{2,5}$/i,'')
      .replace(/_/g,' ').trim().slice(0,100)||variant;
    const artist=stripHtmlText((md.Attribution&&md.Attribution.value)||(md.Artist&&md.Artist.value)).slice(0,120);
    const item=rememberExternalComic({id:externalComicId('wikimedia',page.pageid,imageUrl),
      title,caption:title,cat:COMICS_SAVED_CAT,icon:'🌐',imageUrl,thumbUrl:imageUrl,
      source:'Wikimedia Commons',sourceId:String(page.pageid||''),sourcePage,
      license,licenseUrl:cleanExternalUrl(md.LicenseUrl&&md.LicenseUrl.value),
      artist,width:ii.width||0,height:ii.height||0,external:true,query:variant});
    if(!items.some(x=>x.id===item.id||x.sourcePage===item.sourcePage))items.push(item);
  }
  return {items,rawCount:pages.length};
}
async function fetchWikimediaComics(params){
  let lastError=null;
  for(let attempt=0;attempt<4;attempt++){
    try{
      const data=await fetchJsonWithTimeout('https://commons.wikimedia.org/w/api.php?'+params.toString(),8000);
      if(data&&data.error){
        const e=new Error(data.error.info||data.error.code||'wikimedia error');e.code=data.error.code;throw e;
      }
      return {data,error:null};
    }catch(e){
      lastError=e;
      if(attempt<3&&(e.code==='cirrussearch-too-busy-error'||e.status===429||e.name==='AbortError'))
        await new Promise(r=>setTimeout(r,450*(attempt+1)*(attempt+1)));
      else break;
    }
  }
  return {data:null,error:lastError};
}
async function searchWikimediaCategoryComics(variants,category,continueToken,limit){
  const candidates=[];
  const add=v=>{v=String(v||'').replace(/\s+/g,' ').trim();if(v&&v.length>=2&&!candidates.includes(v))candidates.push(v);};
  if(category)add(category);
  else for(const v of variants){
    add(v);add(v.replace(/Emam/gi,'Imam'));
    add(v.replace(/\b\w/g,c=>c.toUpperCase()));
  }
  let lastError=null;
  for(const candidate of candidates.slice(0,6)){
    const params=new URLSearchParams({action:'query',format:'json',generator:'categorymembers',
      gcmtitle:'Category:'+candidate,gcmtype:'file',
      gcmlimit:String(Math.min(50,Math.max(20,limit*3))),
      prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'480'});
    if(continueToken)params.set('gcmcontinue',continueToken);
    const got=await fetchWikimediaComics(params);
    if(!got.data){lastError=got.error;continue;}
    const parsed=parseWikimediaComicPages(got.data,candidate);
    const nextContinue=got.data.continue&&got.data.continue.gcmcontinue
      ?String(got.data.continue.gcmcontinue):'';
    if(parsed.items.length||nextContinue)
      return {items:parsed.items,nextOffset:null,nextContinue,category:candidate,
        mode:'category',rawCount:parsed.rawCount,variant:candidate,error:null};
  }
  return {items:[],nextOffset:null,nextContinue:'',category:'',mode:'category',
    rawCount:0,variant:variants[0]||'',error:lastError};
}
async function searchWikimediaComics(variants,cursor,limit){
  cursor=cursor||{};
  if(cursor.wikiMode==='category'&&cursor.wikiCategory)
    return searchWikimediaCategoryComics(variants,cursor.wikiCategory,cursor.wikiContinue||'',limit);
  // تصنيف Commons المضبوط أسرع وأثبت من بحث Cirrus لما يكون الاسم معروفا،
  // زي Category:Adel Imam، وبيفضل مرخص وبالمصدر زي البحث العادي.
  const category=await searchWikimediaCategoryComics(variants,'','',limit);
  if(category.items.length>=limit||category.nextContinue)return category;
  let lastError=category.error||null;
  for(const variant of variants){
    const params=new URLSearchParams({action:'query',format:'json',generator:'search',
      gsrsearch:variant+' filetype:bitmap',gsrnamespace:'6',gsrlimit:String(Math.min(50,Math.max(20,limit*3))),
      gsroffset:String(cursor.wikiOffset||0),prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'480'});
    const got=await fetchWikimediaComics(params);
    if(!got.data){lastError=got.error;continue;}
    const parsed=parseWikimediaComicPages(got.data,variant);
    const items=[...category.items];
    for(const item of parsed.items)
      if(!items.some(x=>x.id===item.id||x.sourcePage===item.sourcePage))items.push(item);
    const nextOffset=got.data.continue&&Number.isFinite(Number(got.data.continue.gsroffset))
      ?Number(got.data.continue.gsroffset):null;
    if(items.length||nextOffset!==null||(cursor.wikiOffset||0)>0)
      return {items,nextOffset,nextContinue:'',category:'',mode:'search',
        rawCount:parsed.rawCount,variant,error:null};
  }
  if(category.items.length)return category;
  return {items:[],nextOffset:null,nextContinue:'',category:'',mode:'search',
    rawCount:0,variant:variants[0]||'',error:lastError};
}
async function searchOpenverseComics(q,page,limit){
  const params=new URLSearchParams({q,page:String(page||1),page_size:String(Math.min(20,limit)),
    license:'by,by-sa,cc0,pdm',mature:'false'});
  const data=await fetchJsonWithTimeout('https://api.openverse.org/v1/images/?'+params.toString(),7000);
  const items=[];
  for(const x of (data.results||[])){
    const license=String(x.license||'').toLowerCase();
    if(!allowedFreeLicense(license))continue;
    const imageUrl=cleanExternalUrl(x.thumbnail||x.url);
    const sourcePage=cleanExternalUrl(x.foreign_landing_url);
    if(!imageUrl||!sourcePage)continue;
    const title=stripHtmlText(x.title).slice(0,100)||q;
    const licenseLabel=(license==='pdm'?'Public domain':license==='cc0'?'CC0':
      'CC '+license.toUpperCase()+(x.license_version?' '+x.license_version:''));
    const item=rememberExternalComic({id:externalComicId('openverse',x.id,imageUrl),
      title,caption:title,cat:COMICS_SAVED_CAT,icon:'🌐',imageUrl,thumbUrl:imageUrl,
      source:'Openverse'+(x.source?' · '+stripHtmlText(x.source).slice(0,40):''),
      sourceId:String(x.id||''),sourcePage,license:licenseLabel,
      licenseUrl:cleanExternalUrl(x.license_url),artist:stripHtmlText(x.creator).slice(0,120),
      width:Number(x.width)||0,height:Number(x.height)||0,external:true,query:q});
    if(!items.some(y=>y.id===item.id))items.push(item);
  }
  return {items,nextPage:data.next?(page||1)+1:null,total:Number(data.result_count)||0};
}
function encodeComicCursor(v){return Buffer.from(JSON.stringify(v)).toString('base64url');}
function decodeComicCursor(v){
  try{const x=JSON.parse(Buffer.from(String(v||''),'base64url').toString('utf8'));
    return {wikiOffset:Math.max(0,Math.floor(Number(x.wikiOffset)||0)),
      wikiDone:!!x.wikiDone,openPage:Math.max(1,Math.floor(Number(x.openPage)||1)),
      openDone:!!x.openDone,wikiMode:x.wikiMode==='category'?'category':'search',
      wikiCategory:String(x.wikiCategory||'').slice(0,120),wikiContinue:String(x.wikiContinue||'').slice(0,500),
      buffer:Array.isArray(x.buffer)?x.buffer.filter(v=>typeof v==='string').slice(0,50):[]};}
  catch(e){return {wikiOffset:0,wikiDone:false,openPage:1,openDone:false,wikiMode:'search',wikiCategory:'',wikiContinue:'',buffer:[]};}
}
async function searchExternalComics(q,cursorText,limit){
  const variants=comicSearchVariants(q);
  const cursor=decodeComicCursor(cursorText);
  const cacheKey=q.toLowerCase()+'|'+(cursorText||'start')+'|'+limit;
  const cached=externalComicSearchCache.get(cacheKey);
  if(cached&&Date.now()-cached.ts<5*60*1000)return cached.data;
  const items=[];const sources=[];let wikiError=null,openError=null;
  // نتائج اتفلترت من الصفحة اللي فاتت ولسه ما اتعرضتش: كمل بيها قبل طلب جديد
  const buffered=(cursor.buffer||[]).map(id=>externalComicById(id)).filter(Boolean);
  cursor.buffer=[];
  for(const item of buffered){
    if(items.length<limit){if(!items.some(x=>x.sourcePage===item.sourcePage))items.push(item);}
    else cursor.buffer.push(item.id);
  }
  if(items.length)sources.push(items[0].source.split(' · ')[0]);
  if(items.length<limit&&!cursor.wikiDone){
    const wiki=await searchWikimediaComics(variants,cursor,limit);
    wikiError=wiki.error;
    for(const item of wiki.items){
      if(items.length<limit){if(!items.some(x=>x.sourcePage===item.sourcePage))items.push(item);}
      else if(!cursor.buffer.includes(item.id))cursor.buffer.push(item.id);
    }
    if(wiki.items.length&&!sources.includes('Wikimedia Commons'))sources.push('Wikimedia Commons');
    if(wiki.mode==='category'){
      cursor.wikiMode='category';cursor.wikiCategory=wiki.category||'';
      cursor.wikiContinue=wiki.nextContinue||'';cursor.wikiDone=!wiki.nextContinue;
    }else{
      cursor.wikiMode='search';cursor.wikiCategory='';cursor.wikiContinue='';
      if(wiki.nextOffset===null)cursor.wikiDone=true;else cursor.wikiOffset=wiki.nextOffset;
    }
  }
  // Openverse تكملة مرخصة لو ويكيميديا جابت أقل من صفحة، وفشله ما يبوظش نتائج ويكيميديا
  if(items.length<limit&&!cursor.openDone){
    try{
      const open=await searchOpenverseComics(variants[0],cursor.openPage,limit-items.length);
      for(const item of open.items)if(!items.some(x=>x.sourcePage===item.sourcePage||x.imageUrl===item.imageUrl))items.push(item);
      if(open.items.length)sources.push('Openverse');
      if(open.nextPage===null)cursor.openDone=true;else cursor.openPage=open.nextPage;
    }catch(e){openError=e;cursor.openDone=true;}
  }
  if(!items.length&&wikiError&&openError)throw wikiError;
  const data={query:q,variants,items:items.slice(0,limit),sources,
    nextCursor:(cursor.buffer.length||!cursor.wikiDone||!cursor.openDone)?encodeComicCursor(cursor):'',
    note:'النتائج من مصادر مرخصة بس، ومش كل صور النت أو لقطات الأفلام متاحة قانونيا هنا.'};
  externalComicSearchCache.set(cacheKey,{ts:Date.now(),data});
  while(externalComicSearchCache.size>100)externalComicSearchCache.delete(externalComicSearchCache.keys().next().value);
  return data;
}
function comicMessageData(cm){
  return {comicId:cm.id,cat:cm.cat,icon:cm.icon,caption:cm.caption||cm.text||cm.name,
    scene:cm.scene,character:cm.character,prop:cm.prop,palette:cm.palette,
    external:!!cm.external,imageUrl:cm.imageUrl||'',thumbUrl:cm.thumbUrl||cm.imageUrl||'',
    title:cm.title||'',source:cm.source||'',sourcePage:cm.sourcePage||'',
    license:cm.license||'',licenseUrl:cm.licenseUrl||'',artist:cm.artist||''};
}

const SYSTEM_FEATURES=[
 {id:'guests',label:'👤 دخول الزوار',group:'الدخول والموقع',get:()=>ownerSettings().allowGuests!==false,set:v=>ownerSettings().allowGuests=v},
 {id:'registration',label:'📝 تسجيل عضويات جديدة',group:'الدخول والموقع',get:()=>ownerSettings().allowRegistration!==false,set:v=>ownerSettings().allowRegistration=v},
 {id:'maintenance',label:'🛠️ وضع الصيانة',group:'الدخول والموقع',get:()=>!!ownerSettings().maintenance.enabled,set:v=>ownerSettings().maintenance.enabled=v},
 {id:'milo',label:'🤖 ميلو في الغرف',group:'الدخول والموقع',get:()=>ownerSettings().miloEnabled!==false,set:v=>ownerSettings().miloEnabled=v},
 {id:'ai',label:'🧠 ذكاء ميلو الخارجي/المحلي',group:'الدخول والموقع',get:()=>aiSettings().enabled!==false,set:v=>aiSettings().enabled=v},
 {id:'welcomeVideo',label:'🕌 فيديو الترحيب',group:'الدخول والموقع',get:()=>!!(ownerSettings().welcomeVideo||{}).enabled,set:v=>{const st=ownerSettings();st.welcomeVideo=st.welcomeVideo||{};st.welcomeVideo.enabled=v;}},
 {id:'dhikrBar',label:'✨ شريط الذكر الذهبي',group:'الدخول والموقع',get:()=>dhikrSettings().enabled!==false,set:v=>dhikrSettings().enabled=v},
 {id:'live',label:'🔴 البث الصوتي والفيديو',group:'التواصل',get:()=>ownerSettings().features.live!==false,set:v=>ownerSettings().features.live=v},
 {id:'calls',label:'📞 المكالمات',group:'التواصل',get:()=>ownerSettings().features.calls!==false,set:v=>ownerSettings().features.calls=v},
 {id:'privateChat',label:'💬 الرسائل الخاصة',group:'التواصل',extra:true},
 {id:'whisper',label:'🤫 الهمس',group:'التواصل',extra:true},
 {id:'saraha',label:'💌 رسالة الصراحة',group:'التواصل',extra:true},
 {id:'random',label:'🎲 شريك عشوائي',group:'التواصل',extra:true},
 {id:'stories',label:'⭕ القصص',group:'المحتوى',extra:true},
 {id:'news',label:'📰 الأخبار',group:'المحتوى',extra:true},
 {id:'reels',label:'🎬 الريلز',group:'المحتوى',extra:true},
 {id:'wall',label:'🧱 حائط الأصدقاء',group:'المحتوى',extra:true},
 {id:'tiktok',label:'🎵 التيك توك',group:'المحتوى',get:()=>ownerSettings().features.tiktok!==false,set:v=>ownerSettings().features.tiktok=v},
 {id:'tiktokLive',label:'🔴 بث تيك توك مباشر',group:'المحتوى',get:()=>ownerSettings().features.tiktokLive!==false,set:v=>ownerSettings().features.tiktokLive=v},
 {id:'facebookLive',label:'📘 فيسبوك لايف وفيديو',group:'المحتوى',get:()=>ownerSettings().features.facebookLive!==false,set:v=>ownerSettings().features.facebookLive=v},
 {id:'instagramLive',label:'📸 إنستجرام لايف وريلز',group:'المحتوى',get:()=>ownerSettings().features.instagramLive!==false,set:v=>ownerSettings().features.instagramLive=v},
 {id:'youtubeSocial',label:'📺 يوتيوب في البث والسوشيال',group:'المحتوى',get:()=>ownerSettings().features.youtubeSocial!==false,set:v=>ownerSettings().features.youtubeSocial=v},
 {id:'songs',label:'🎧 طلبات الأغاني',group:'المحتوى',extra:true},
 {id:'radio',label:'📻 راديو الغرفة',group:'المحتوى',extra:true},
 {id:'stickers',label:'😀 الملصقات',group:'المحتوى',extra:true},
 {id:'gifts',label:'🎁 الهدايا',group:'المرح والمتجر',extra:true},
 {id:'shop',label:'🛍️ المتجر',group:'المرح والمتجر',get:()=>ownerSettings().features.shop!==false,set:v=>ownerSettings().features.shop=v},
 {id:'perks',label:'💎 مميزات VIP',group:'المرح والمتجر',get:()=>perksSettings().enabled!==false,set:v=>perksSettings().enabled=v},
 {id:'entrance',label:'👑 تأثيرات الدخول الملكية',group:'المرح والمتجر',get:()=>entranceSettings().enabled!==false,set:v=>entranceSettings().enabled=v},
 {id:'nameStyles',label:'🎨 تشكيل النيم',group:'المرح والمتجر',get:()=>nameStyleSettings().enabled!==false,set:v=>nameStyleSettings().enabled=v},
 {id:'neon',label:'🌈 ألوان النيون',group:'المرح والمتجر',get:()=>nameStyleSettings().neonEnabled!==false,set:v=>nameStyleSettings().neonEnabled=v},
 {id:'backgrounds',label:'🖼️ خلفيات البروفايل',group:'المرح والمتجر',get:()=>profileBgSettings().enabled!==false,set:v=>profileBgSettings().enabled=v},
 {id:'games',label:'🎮 الألعاب والمسابقات',group:'الألعاب',get:()=>ownerSettings().features.games!==false,set:v=>ownerSettings().features.games=v},
 {id:'quiz',label:'🏆 مسابقات الأسئلة',group:'الألعاب',get:()=>quizSettings().enabled!==false,set:v=>quizSettings().enabled=v},
 {id:'ludo',label:'🎲 اللودو',group:'الألعاب',get:()=>ownerSettings().features.ludo!==false,set:v=>ownerSettings().features.ludo=v},
 {id:'xo',label:'❌⭕ إكس أو',group:'الألعاب',get:()=>ownerSettings().features.xo!==false,set:v=>ownerSettings().features.xo=v},
 {id:'detection',label:'🔎 كشف الإدارة',group:'الأمان',get:()=>detectionSettings().enabled!==false,set:v=>detectionSettings().enabled=v},
 {id:'vpn',label:'🛡️ حظر VPN فورا',group:'الأمان',get:()=>vpnSettings().enabled!==false,set:v=>vpnSettings().enabled=v},
];
for(const k of ['battles','reactions','voiceCard','dailyTitles','radioPoints','roast','art','summary','exchange','secretGifts','groupGifts','soundboard','efehat','comics','liveSupport','liveHearts']){
  const labels={battles:'⚔️ المعارك',reactions:'🔥 التفاعلات',voiceCard:'🎙️ بطاقة صوت البروفايل',dailyTitles:'🏷️ الألقاب اليومية',radioPoints:'📻 نقاط الراديو',roast:'💥 القصف الخفيف',art:'🎨 الملصق الفوري',summary:'⏰ ايه اللي فاتني',exchange:'🔁 استبدال النقاط',secretGifts:'🔒 رسالة الهدية المخفية',groupGifts:'🎉 الهدايا الجماعية',soundboard:'🎛️ المؤثرات الصوتية',efehat:'🎭 الإفيهات',comics:'🗯️ الكومكس المصري',liveSupport:'🎁 دعم البث',liveHearts:'❤️ قلوب البث'};
  SYSTEM_FEATURES.push({id:'fun:'+k,label:labels[k],group:'المرح والمتجر',
    get:()=>funSettings()[k]!==false,set:v=>funSettings()[k]=v});
}
function systemFeatureDef(id){return SYSTEM_FEATURES.find(x=>x.id===String(id||''))||null;}
function systemFeatureOn(id,u){
  if(isMalik(u))return true;
  const d=systemFeatureDef(id);if(!d)return true;
  if(d.extra)return systemSettings().features[d.id]!==false;
  try{return d.get()!==false;}catch(e){return true;}
}
function systemFeatureView(){return SYSTEM_FEATURES.map(d=>({id:d.id,label:d.label,group:d.group,
  enabled:d.extra?systemSettings().features[d.id]!==false:(()=>{try{return d.get()!==false}catch(e){return true}})()}));}
function setSystemFeature(id,enabled){
  const d=systemFeatureDef(id);if(!d)return null;
  if(d.extra)systemSettings().features[d.id]=!!enabled;else d.set(!!enabled);
  return {id:d.id,label:d.label,enabled:!!enabled};
}
function publicCatalogs(){const y=systemSettings();
  const catalogs={...y.catalogs,efehat:(y.catalogs.efehat||[]).map(g=>({...g,
    audio:g.audioUrl||(g.audio?'/api/efehat/'+g.id+'/audio':'')}))};
  delete catalogs.comics; // الكومكس بيتحمل لوحده عند فتح اللوحة، مش مع كل إعدادات
  delete catalogs.animatedFaces; // الفيسات بتتحمل من /api/stickers عند فتح اللوحة بس
  delete catalogs.cinemaStickers; // قفشات السينما بتتحمل من /api/stickers عند فتح اللوحة بس
  delete catalogs.uploadedStickers; // الاستيكرات المرفوعة بتتحمل من /api/stickers عند فتح اللوحة بس
  return {features:systemFeatureView(),catalogs,removed:y.removed,disabled:y.disabled,
    edits:{efehat:y.edits.efehat||{}},comicsVersion:comicsVersion(),
    animatedFacesVersion:animatedFacesVersion(),cinemaStickersVersion:cinemaStickersVersion(),uploadedStickersVersion:uploadedStickersVersion()};}
function safeDeletedItems(y,kind){return (y.deletedItems[kind]||[]).map(g=>{
  const x={...g,audio:g.audio?'/api/efehat/'+g.id+'/audio':''};
  if(kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers'){delete x.imageData;
    if(g.imageData)x.image=(kind==='cinemaStickers'?'/api/cinema-stickers/':kind==='uploadedStickers'?'/api/uploaded-stickers/':'/api/animated-faces/')+g.id+'/image';}
  return x;});}
function safeCatalogEdits(y){const out={};
  for(const [kind,items] of Object.entries(y.edits||{})){out[kind]={};
    for(const [id,g] of Object.entries(items||{})){const x={...g};
      if(kind==='efehat'&&x.audio)x.audio='/api/efehat/'+id+'/audio';
      if(kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers'){
        if(x.imageData)x.image=(kind==='cinemaStickers'?'/api/cinema-stickers/':kind==='uploadedStickers'?'/api/uploaded-stickers/':'/api/animated-faces/')+id+'/image';
        delete x.imageData;}
      out[kind][id]=x;}}
  return out;}
function systemAdminView(limited){const y=systemSettings();
  if(limited)return {limited:true,features:[],
    catalogs:{efehat:Object.values(efehatCatalog()),comics:Object.values(comicsCatalog()),animatedFaces:animatedFacesCatalog(),cinemaStickers:cinemaStickersCatalog(),uploadedStickers:uploadedStickersCatalog()},
    custom:{efehat:(y.catalogs.efehat||[]).map(g=>({...g,audio:g.audioUrl||(g.audio?'/api/efehat/'+g.id+'/audio':'')})),comics:y.catalogs.comics||[],animatedFaces:(y.catalogs.animatedFaces||[]).map(safeAnimatedFace),cinemaStickers:(y.catalogs.cinemaStickers||[]).map(safeCinemaSticker),uploadedStickers:(y.catalogs.uploadedStickers||[]).map(safeUploadedSticker)},
    removed:{efehat:y.removed.efehat,comics:y.removed.comics,animatedFaces:y.removed.animatedFaces,cinemaStickers:y.removed.cinemaStickers,uploadedStickers:y.removed.uploadedStickers},
    disabled:{efehat:y.disabled.efehat,comics:y.disabled.comics,animatedFaces:y.disabled.animatedFaces,cinemaStickers:y.disabled.cinemaStickers,uploadedStickers:y.disabled.uploadedStickers},
    edits:safeCatalogEdits(y),deletedItems:{efehat:safeDeletedItems(y,'efehat'),comics:safeDeletedItems(y,'comics'),animatedFaces:safeDeletedItems(y,'animatedFaces'),cinemaStickers:safeDeletedItems(y,'cinemaStickers'),uploadedStickers:safeDeletedItems(y,'uploadedStickers')}};
  return {
  features:systemFeatureView(),
  catalogs:{stickers:customCatalog('stickers'),stickerTotal:allStickers().length,
    gifts:Object.values(giftCatalog()).map(g=>({...g,price:giftPrice(g.id)})),
    sounds:Object.values(soundCatalog()),efehat:Object.values(efehatCatalog()),comics:Object.values(comicsCatalog()),animatedFaces:animatedFacesCatalog(),cinemaStickers:cinemaStickersCatalog(),uploadedStickers:uploadedStickersCatalog(),
    backgrounds:profileBgs().map(x=>({...x,price:profileBgPrice(x.id)})),
    neon:neonColors().map(x=>({...x,price:neonPrice(x.id)})),
    shop:shopItems()},
  custom:{...y.catalogs,efehat:(y.catalogs.efehat||[]).map(g=>({...g,audio:g.audioUrl||(g.audio?'/api/efehat/'+g.id+'/audio':'')})),
    animatedFaces:(y.catalogs.animatedFaces||[]).map(safeAnimatedFace),cinemaStickers:(y.catalogs.cinemaStickers||[]).map(safeCinemaSticker),uploadedStickers:(y.catalogs.uploadedStickers||[]).map(safeUploadedSticker)},removed:y.removed,disabled:y.disabled,
  edits:safeCatalogEdits(y),deletedItems:{efehat:safeDeletedItems(y,'efehat'),comics:safeDeletedItems(y,'comics'),animatedFaces:safeDeletedItems(y,'animatedFaces'),cinemaStickers:safeDeletedItems(y,'cinemaStickers'),uploadedStickers:safeDeletedItems(y,'uploadedStickers')}};}
function cleanCatalogItem(kind,raw){
  raw=raw||{};const name=String(raw.name||'').trim().slice(0,60);
  if(!name)return{error:'اكتب اسم العنصر'};
  const price=Math.min(1000000,Math.max(0,Math.floor(Number(raw.price)||0)));
  const icon=String(raw.icon||'🎁').trim().slice(0,8)||'🎁';
  const hex=(v,d)=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v):d;
  let id=String(raw.id||'').trim().toLowerCase();
  if(id&&!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))return{error:'المعرف لازم حروف إنجليزي صغيرة وأرقام وشرطة بس'};
  if(!id)id='cust-'+kind.slice(0,3)+'-'+crypto.randomBytes(4).toString('hex');
  const exists=kind==='stickers'?!!stickerById(id)||customCatalog(kind).some(x=>x.id===id)
    :kind==='gifts'?!!giftById(id):kind==='sounds'?!!soundById(id):kind==='efehat'?!!efehatById(id):kind==='comics'?!!comicById(id)
    :kind==='animatedFaces'?!!animatedFaceById(id)||customCatalog(kind).some(x=>x.id===id):kind==='cinemaStickers'?!!cinemaStickerById(id)||customCatalog(kind).some(x=>x.id===id):kind==='uploadedStickers'?!!uploadedStickerById(id)||customCatalog(kind).some(x=>x.id===id):kind==='backgrounds'?!!profileBgById(id):kind==='neon'?!!neonById(id)
    :shopItems().some(x=>x.id===id)||customCatalog(kind).some(x=>x.id===id);
  if(exists||catalogRemoved(kind,id))return{error:'المعرف ده مستخدم أو محذوف قبل كده، اختار معرف تاني'};
  if(kind==='stickers'){
    const content=String(raw.content||'').trim().slice(0,80);
    if(!content)return{error:'اكتب محتوى الملصق إيموجي أو عبارة'};
    const cat=['وجوه','عربية','احتفال','تيجان','حب','رقص'].includes(raw.cat)?raw.cat:'وجوه';
    const type=['emoji','banner','wide'].includes(raw.type)?raw.type:(content.length>4?'banner':'emoji');
    return{item:{id,tab:cat,cat,name,content,type,span:type==='banner'?'full':type==='wide'?3:1,
      anim:Math.floor(Math.random()*6),premium:!!raw.premium,custom:true}};
  }
  if(kind==='gifts')return{item:{id,name,icon,price,custom:true}};
  if(kind==='sounds'){
    const tone=SOUNDBOARD[raw.tone]?String(raw.tone):'clap';
    return{item:{id,name,icon,tone,custom:true}};
  }
  if(kind==='efehat'){
    const cat=EFEHAT_CATS.includes(raw.cat)?raw.cat:'ضحك';
    const tone=SOUNDBOARD[raw.tone]?String(raw.tone):'laugh';
    let audio='',audioUrl='';
    if(raw.audioUrl){
      let u;try{u=new URL(String(raw.audioUrl).trim())}catch(e){return{error:'الرابط مش صحيح، الصق رابط MP3 مباشر يبدأ بـ https وينتهي بـ .mp3 📁'}}
      const host=u.hostname.toLowerCase();
      if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'||host.endsWith('.youtu.be'))
        return{error:'رابط يوتيوب مش MP3 مباشر ومش بنحوّله، الصق رابط ملف .mp3 مباشر بس 📁'};
      if(u.protocol!=='https:'||u.username||u.password||!/\.mp3$/i.test(u.pathname)||String(raw.audioUrl).length>1000)
        return{error:'لازم رابط MP3 مباشر: يبدأ بـ https وينتهي بـ .mp3، من غير صفحة وسيطة 📁'};
      audioUrl=u.href;
    }
    if(raw.audio){
      const m=String(raw.audio).match(/^data:audio\/(mpeg|mp3);base64,([A-Za-z0-9+/=\s]+)$/);
      if(!m)return{error:'الإفيه الصوتي لازم يكون ملف MP3 بس 🎭'};
      const buf=Buffer.from(m[2],'base64');
      if(buf.length>EFEHAT_MAX_BYTES)return{error:'ملف الإفيه أكبر من 512 كيلوبايت، صغّره أو قصّه الأول 🎭'};
      const isMp3=buf.length>3&&((buf[0]===0x49&&buf[1]===0x44&&buf[2]===0x33)||(buf[0]===0xff&&(buf[1]&0xe0)===0xe0));
      if(!isMp3)return{error:'الملف ده مش MP3 حقيقي 🎭'};
      audio='data:audio/mpeg;base64,'+buf.toString('base64');
    }
    return{item:{id,name,icon:(audioUrl||audio)?'📁':icon,cat,text:name,tone,audio,audioUrl,folder:!!(audioUrl||audio),source:audio?'phone':audioUrl?'url':'',sizeBytes:audio?Buffer.from(audio.split(',')[1]||'','base64').length:0,custom:true}};
  }
  if(kind==='comics'){
    const cat=[...COMICS_CATS,COMICS_SAVED_CAT].includes(raw.cat)?raw.cat:'ضحك وقفشات';
    const caption=String(raw.caption||raw.text||name).trim().slice(0,90)||name;
    const scene=COMICS_SCENES.includes(raw.scene)?raw.scene:'laugh';
    const character=COMICS_CHARACTERS.includes(raw.character)?raw.character:'boy';
    const prop=COMICS_PROPS.includes(raw.prop)?raw.prop:'star';
    const palette=COMICS_PALETTES.includes(raw.palette)?raw.palette:'sunny';
    return{item:{id,name:caption,text:caption,caption,icon:COMICS_CAT_ICONS[cat]||'🗯️',
      cat,scene,character,prop,palette,custom:true}};
  }
  if(kind==='animatedFaces'){
    const subcat=ANIMATED_FACE_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):'ضحك';
    const media=cleanAnimatedFaceMedia(raw,{});
    if(media.error)return media;
    const variant=Math.min(100000,Math.max(0,Math.floor(Number(raw.variant)||0)));
    const ci=ANIMATED_FACE_CATS.indexOf(subcat);
    const hasImage=!!(media.imageData||media.imageUrl);
    return{item:{id,tab:'فيسات متحركة',cat:'فيسات متحركة',subcat,name,
      icon:ANIMATED_FACE_ICONS[subcat]||'😍',
      content:hasImage?(media.imageUrl||'/api/animated-faces/'+id+'/image'):'scene|faceanim|'+variant+'|'+ci,
      type:hasImage?'image':'scene',span:1,anim:variant%6,premium:!!raw.premium,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,custom:true}};
  }
  if(kind==='cinemaStickers'){
    const subcat=CINEMA_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):'قفشات';
    const media=cleanAnimatedFaceMedia(raw,{});
    if(media.error)return media;
    const variant=Math.min(100000,Math.max(0,Math.floor(Number(raw.variant)||0)));
    const ci=CINEMA_CATS.indexOf(subcat);
    const hasImage=!!(media.imageData||media.imageUrl);
    return{item:{id,tab:'قفشات سينما',cat:'قفشات سينما',subcat,name,text:name,phrase:name,
      icon:CINEMA_ICONS[subcat]||'🎬',
      content:hasImage?(media.imageUrl||'/api/cinema-stickers/'+id+'/image'):'scene|cinema|'+variant+'|'+ci+'|'+encodeURIComponent(name),
      type:hasImage?'image':'scene',span:3,anim:variant%6,premium:!!raw.premium,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,custom:true}};
  }
  if(kind==='uploadedStickers'){
    const subcat=UPLOADED_STICKER_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):'استيكراتي';
    const media=cleanAnimatedFaceMedia(raw,{});
    if(media.error)return media;
    if(!media.imageData&&!media.imageUrl)return{error:'اختار صورة الاستيكر من الهاتف أو الصق رابط صورة مباشر 📱'};
    return{item:{id,tab:'استيكراتي',cat:'استيكراتي',subcat,name,kind:'uploadedStickers',
      icon:UPLOADED_STICKER_ICONS[subcat]||'📱',
      content:media.imageUrl||'/api/uploaded-stickers/'+id+'/image',
      type:'image',span:3,anim:0,premium:!!raw.premium,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,custom:true}};
  }
  if(kind==='backgrounds'){
    const c1=hex(raw.color,'#120d00'),c2=hex(raw.color2,'#ffd54f');
    return{item:{id,name,price,custom:true,
      css:'linear-gradient(135deg,'+c1+','+c2+')'}};
  }
  if(kind==='neon')return{item:{id,name,price,custom:true,
    color:hex(raw.color,'#ff2fb3'),color2:hex(raw.color2,'#00e5ff'),animated:!!raw.animated}};
  if(kind==='shop'){
    const itemKind=['title','frame','nameColor','glow'].includes(raw.kind)?raw.kind:'title';
    const gold=Math.min(1000000,Math.max(0,Math.floor(Number(raw.gold??price)||0)));
    const gems=Math.min(100000,Math.max(0,Math.floor(Number(raw.gems)||0)));
    return{item:{id,name,icon,kind:itemKind,custom:true,
      ...(gems?{gems}:{gold}),value:String(raw.value||name).trim().slice(0,40)}};
  }
  return{error:'نوع كتالوج غلط'};
}
function cleanCatalogEdit(kind,current,raw){
  raw=raw||{};current=current||{};
  const name=String(raw.name??raw.caption??raw.text??current.name??'').trim().slice(0,90);
  if(!name)return{error:kind==='comics'?'اكتب كلام الكومكس':kind==='animatedFaces'?'اكتب اسم الفيس المتحرك':kind==='cinemaStickers'?'اكتب عبارة قفشة السينما':kind==='uploadedStickers'?'اكتب اسم الاستيكر':'اكتب اسم أو عبارة الإفيه'};
  const icon=String(raw.icon??current.icon??(kind==='comics'?'🗯️':'🎭')).trim().slice(0,8)||(kind==='comics'?'🗯️':'🎭');
  if(kind==='efehat'){
    const cat=EFEHAT_CATS.includes(raw.cat)?raw.cat:(EFEHAT_CATS.includes(current.cat)?current.cat:'ضحك');
    const tone=SOUNDBOARD[raw.tone]?String(raw.tone):(SOUNDBOARD[current.tone]?current.tone:'laugh');
    let audio=current.audio||'',audioUrl=current.audioUrl||'',folder=!!current.folder,
      source=current.source||'',sizeBytes=Number(current.sizeBytes)||0;
    if(raw.removeAudio){audio='';audioUrl='';folder=false;source='';sizeBytes=0;}
    else if(raw.audio){
      const m=String(raw.audio).match(/^data:audio\/(mpeg|mp3);base64,([A-Za-z0-9+/=\s]+)$/);
      if(!m)return{error:'الإفيه الصوتي لازم يكون ملف MP3 بس 🎭'};
      const buf=Buffer.from(m[2],'base64');
      if(buf.length>EFEHAT_MAX_BYTES)return{error:'ملف الإفيه أكبر من 512 كيلوبايت، صغّره أو قصّه الأول 🎭'};
      const isMp3=buf.length>3&&((buf[0]===0x49&&buf[1]===0x44&&buf[2]===0x33)||(buf[0]===0xff&&(buf[1]&0xe0)===0xe0));
      if(!isMp3)return{error:'الملف ده مش MP3 حقيقي 🎭'};
      audio='data:audio/mpeg;base64,'+buf.toString('base64');audioUrl='';folder=true;source='phone';sizeBytes=buf.length;
    }else if(Object.prototype.hasOwnProperty.call(raw,'audioUrl')){
      const v=String(raw.audioUrl||'').trim();
      if(!v){if(audioUrl){audioUrl='';if(!audio){folder=false;source='';sizeBytes=0;}}}
      else{
        let u;try{u=new URL(v)}catch(e){return{error:'الرابط مش صحيح، الصق رابط MP3 مباشر يبدأ بـ https وينتهي بـ .mp3 📁'}}
        const host=u.hostname.toLowerCase();
        if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'||host.endsWith('.youtu.be'))
          return{error:'رابط يوتيوب مش MP3 مباشر ومش بنحوّله، الصق رابط ملف .mp3 مباشر بس 📁'};
        if(u.protocol!=='https:'||u.username||u.password||!/\.mp3$/i.test(u.pathname)||v.length>1000)
          return{error:'لازم رابط MP3 مباشر: يبدأ بـ https وينتهي بـ .mp3، من غير صفحة وسيطة 📁'};
        audioUrl=u.href;audio='';folder=true;source='url';sizeBytes=0;
      }
    }
    return{item:{...current,id:current.id,name,text:name,icon:folder?'📁':icon,cat,tone,audio,audioUrl,folder,source,sizeBytes,custom:!!current.custom,edited:true}};
  }
  if(kind==='comics'){
    const cat=[...COMICS_CATS,COMICS_SAVED_CAT].includes(raw.cat)?raw.cat:([...COMICS_CATS,COMICS_SAVED_CAT].includes(current.cat)?current.cat:'ضحك وقفشات');
    const scene=COMICS_SCENES.includes(raw.scene)?raw.scene:(COMICS_SCENES.includes(current.scene)?current.scene:'laugh');
    const character=COMICS_CHARACTERS.includes(raw.character)?raw.character:(COMICS_CHARACTERS.includes(current.character)?current.character:'boy');
    const prop=COMICS_PROPS.includes(raw.prop)?raw.prop:(COMICS_PROPS.includes(current.prop)?current.prop:'star');
    const palette=COMICS_PALETTES.includes(raw.palette)?raw.palette:(COMICS_PALETTES.includes(current.palette)?current.palette:'sunny');
    return{item:{...current,id:current.id,name,text:name,caption:name,icon:COMICS_CAT_ICONS[cat]||icon,cat,scene,character,prop,palette,custom:!!current.custom,edited:true}};
  }
  if(kind==='animatedFaces'){
    const subcat=ANIMATED_FACE_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):
      (ANIMATED_FACE_CATS.includes(current.subcat)?current.subcat:'ضحك');
    const media=cleanAnimatedFaceMedia(raw,current);
    if(media.error)return media;
    const variant=Math.min(100000,Math.max(0,Math.floor(Number(raw.variant??current.anim)||0)));
    const ci=ANIMATED_FACE_CATS.indexOf(subcat);
    const hasImage=!!(media.imageData||media.imageUrl);
    return{item:{...current,id:current.id,tab:'فيسات متحركة',cat:'فيسات متحركة',subcat,name,
      icon:ANIMATED_FACE_ICONS[subcat]||'😍',
      content:hasImage?(media.imageUrl||'/api/animated-faces/'+current.id+'/image'):'scene|faceanim|'+variant+'|'+ci,
      type:hasImage?'image':'scene',span:1,anim:variant%6,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,
      custom:!!current.custom,edited:true}};
  }
  if(kind==='cinemaStickers'){
    const subcat=CINEMA_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):
      (CINEMA_CATS.includes(current.subcat)?current.subcat:'قفشات');
    const media=cleanAnimatedFaceMedia(raw,current);
    if(media.error)return media;
    const variant=Math.min(100000,Math.max(0,Math.floor(Number(raw.variant??current.anim)||0)));
    const ci=CINEMA_CATS.indexOf(subcat);
    const hasImage=!!(media.imageData||media.imageUrl);
    return{item:{...current,id:current.id,tab:'قفشات سينما',cat:'قفشات سينما',subcat,name,text:name,phrase:name,
      icon:CINEMA_ICONS[subcat]||'🎬',
      content:hasImage?(media.imageUrl||'/api/cinema-stickers/'+current.id+'/image'):'scene|cinema|'+variant+'|'+ci+'|'+encodeURIComponent(name),
      type:hasImage?'image':'scene',span:3,anim:variant%6,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,
      custom:!!current.custom,edited:true}};
  }
  if(kind==='uploadedStickers'){
    const subcat=UPLOADED_STICKER_CATS.includes(raw.subcat||raw.cat)?(raw.subcat||raw.cat):
      (UPLOADED_STICKER_CATS.includes(current.subcat)?current.subcat:'استيكراتي');
    const media=cleanAnimatedFaceMedia(raw,current);
    if(media.error)return media;
    if(!media.imageData&&!media.imageUrl)return{error:'الاستيكر لازم يفضل له صورة، اختار صورة من الهاتف أو رابط مباشر 📱'};
    return{item:{...current,id:current.id,tab:'استيكراتي',cat:'استيكراتي',subcat,name,kind:'uploadedStickers',
      icon:UPLOADED_STICKER_ICONS[subcat]||'📱',
      content:media.imageUrl||'/api/uploaded-stickers/'+current.id+'/image',
      type:'image',span:3,anim:0,
      imageData:media.imageData,imageUrl:media.imageUrl,source:media.source,sizeBytes:media.sizeBytes,
      custom:!!current.custom,edited:true}};
  }
  return{error:'التعديل متاح للإفيهات والكومكس والفيسات المتحركة وقفشات السينما والاستيكرات المرفوعة بس'};
}
// v3.10.16: دولة العرض اختيار العضو، منفصلة عن دولة الاتصال اللي الإدارة بتشوفها في الكشف
const COUNTRY_CODES=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' '));
function validCountryCode(v){const c=String(v||'').trim().toUpperCase();return COUNTRY_CODES.has(c)?c:''}
function displayCountryOf(u){
  if(!u||u.hideCountry)return {code:'',name:'',flag:'',hidden:!!(u&&u.hideCountry)};
  const chosen=validCountryCode(u.displayCountryCode);
  const detected=validCountryCode(u.countryCode);
  const code=chosen||detected;
  const name=chosen?countryNameAr(chosen):(String(u.country||'').trim()||countryNameAr(detected));
  return {code,name,flag:flagEmoji(code),hidden:false};
}
function setDisplayCountry(u,raw){
  const v=String(raw??'').trim().toUpperCase();
  if(!v||v==='AUTO'){u.displayCountryCode='';u.country='';return true}
  const code=validCountryCode(v); if(!code)return false;
  u.displayCountryCode=code; u.country=countryNameAr(code); return true;
}
function flagEmoji(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0)));
}
function ytIdOf(v){
  const t=String(v||'').trim();
  if(/^[\w-]{11}$/.test(t))return t;
  const m=t.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/|v\/)|music\.youtube\.com\/watch\?[^#]*v=|youtu\.be\/)([\w-]{6,20})/);
  return m?m[1]:'';
}
function cleanImgPos(v,defY){const p=(v&&typeof v==='object')?v:{};const cl=(n,d,lo,hi)=>{n=Number(n);return Number.isFinite(n)?Math.min(hi,Math.max(lo,Math.round(n*100)/100)):d};
  return {x:cl(p.x,50,0,100),y:cl(p.y,defY,0,100),zoom:cl(p.zoom,1,1,3)}}
// v3.10.9: الصور الشخصية والغلاف بتتقدم من رابط خفيف بدل ما تتكرر base64
// في كل رسالة وقائمة متواجدين وبروفايل — ده كان بيخنق ذاكرة الاستضافة المجانية
function imgUrl(u, kind) {
  const v = u && (kind==='avatar'?u.avatar:unifiedProfileImage(u));
  if (!v) return '';
  if (!String(v).startsWith('data:')) return v;
  let h = v.length;
  for (let i = 0; i < v.length; i += 9973) h = (h * 31 + v.charCodeAt(i)) >>> 0;
  return '/api/img/' + u.id + '/' + kind + '?v=' + h.toString(36);
}
function publicUser(u) {
  const dc=displayCountryOf(u);
  return { id: u.id, nick: u.nick, kind:u.rank==='guest'?'guest':'member', isGuest:u.rank==='guest', rank: RANKS[u.rank]?u.rank:'member', rankLabel: rankOf(u).label,
    rankNo: rankOf(u).rankNo, rankPower: rankOf(u).power,
    rankDisplay: rankDisplay(u), badge: rankOf(u).badge,
    color: u.nameColor || u.color || rankOf(u).color,
    points: u.points || 0, gold: goldOf(u), goldInfinite: isMalik(u),
    goldLabel: isMalik(u) ? '∞ كنز لا ينتهي' : String(u.gold || 0), level: level(u), avatar: imgUrl(u,'avatar'), avatarPos: cleanImgPos(u.avatarPos,35), coverPos: cleanImgPos(u.coverPos,50),
    bio: u.bio || '', country: dc.name, city: dc.hidden?'':(u.city || ''), countryCode: dc.code, hideCountry: !!u.hideCountry,
    lastSeen: u.showLastSeen===false?null:(u.lastSeen||null),
    flag: dc.flag, statusText: u.statusText || '',
    fontColor: u.fontColor || '', fontSize: u.fontSize || 16, theme: validAccountTheme(u.theme)||accountThemeDefault(), dark: ACCOUNT_THEMES_DARK.includes(validAccountTheme(u.theme)||accountThemeDefault()),
    achievements: u.achievements || [], streak: u.streak || 0,
    gems: gemsOf(u), gemsInfinite: isMalik(u), gemsLabel: isMalik(u)?'∞ كنز لا ينتهي':String(u.gems||0),
    cover: unifiedProfileImage(u)?imgUrl({id:u.id,cover:unifiedProfileImage(u)},'cover'):'', profileBg: effectiveProfileBg(u), profileBgCustom: effectiveProfileBg(u)==='custom'?imgUrl({id:u.id,cover:unifiedProfileImage(u)},'cover'):'', profileBgPos: cleanImgPos(u.profileBgPos,50), profileBgOwned:u.profileBgOwned||[], profileBgUploadUnlocked:profileBgUploadEntitled(u), profileSong: u.profileSong||null, likesCount:(u.likes||[]).length,
    equipped: u.equipped||{}, entranceStyle: entranceStyleFor(u), dailyTitle: dailyTitle(u), invisible: (u.invisibleUntil||0)>Date.now(), inventory: u.inventory||[], title: u.title||'', premium: isPremium(u), vip:isVip(u), vipUntil:Math.max(u.premiumUntil||0,u.vipUntil||0), nameStyle:effectiveNameStyle(u), nameStyleUnlocked:nameStyleUnlocked(u), neonOwned:u.neonOwned||[], age: u.age||null, gender: u.gender||'', banned:!!u.banned||(u.securityBannedUntil||0)>Date.now(), muted:(u.mutedUntil||0)>Date.now(), banInfo:banInfoFor(u) };
}
function privateUser(u) {
  return { ...publicUser(u), reportsOpen:RANKS[u.rank]&&RANKS[u.rank].power>=80?(db.reports||[]).filter(r=>!r.resolved).length:0, email: u.email || '', displayCountryCode: validCountryCode(u.displayCountryCode), detectedCountryCode: validCountryCode(u.countryCode), detectedCountry: countryNameAr(u.countryCode), hideCountry: !!u.hideCountry, city: u.city || '', prayerEnabled:u.prayerEnabled!==false, prayerCity:u.prayerCity||'', prayerCountryCode:validCountryCode(u.prayerCountryCode), prayerTimezone:validTimezone(u.prayerTimezone), prayerMethod:Math.floor(Number(u.prayerMethod)||0), nameColor: u.nameColor || '',
    hidden: !!u.hidden, privateMode: u.privateMode || 'all',
    autoWelcome: u.autoWelcome || '', sounds: u.sounds !== false, dark: !!u.dark,
    showLastSeen: u.showLastSeen!==false, showFriends: u.showFriends!==false, showGifts: u.showGifts!==false,
    acceptWhisper: u.acceptWhisper!==false, acceptCalls: u.acceptCalls!==false,
    acceptFriendReq: u.acceptFriendReq!==false, notifEnabled: u.notifEnabled!==false, acceptSaraha: u.acceptSaraha!==false,
    publicZoom: Math.min(160,Math.max(70,Math.round((Number(u.publicZoom)||100)/5)*5)), publicFont: NAME_FONTS.includes(u.publicFont)?u.publicFont:'Cairo', publicFontSize: Math.min(22,Math.max(12,Number(u.publicFontSize)||15)), dailyChallenge: u.dailyChallenge || null, stats: u.stats || {}, weeklyPoints: u.weeklyPoints || 0,
    theme: validAccountTheme(u.theme)||accountThemeDefault(), whisperMode: u.whisperMode||'all', invisibleUntil: u.invisibleUntil||0, voiceCard: u.voiceCard||'', voiceCardDur: u.voiceCardDur||0, dailyTitle: dailyTitle(u), entranceFx: u.entranceFx!==false, entranceSound: u.entranceSound!==false, entranceOn: u.entranceOn!==false, inventory: u.inventory||[], favStickers:u.favStickers||[], recentStickers:u.recentStickers||[], premiumUntil:u.premiumUntil||0, vipUntil:u.vipUntil||0, vipSource:u.vipSource||'', hiddenMsgs:u.hiddenMsgs||[], detectionAccess:canDetection(u), blockedIds:(db.blocks||[]).filter(x=>x.a===u.id).map(x=>x.b), forcedIgnoreIds:forcedIgnoreIdsFor(u.id), neonOwned:u.neonOwned||[], ownerRecovery:u.rank==='malik'?ownerRecoveryStatus(u):null };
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
  story_star:{icon:'📸',name:'نجم القصص'}, battle_winner:{icon:'⚔️',name:'بطل المعارك'}, rhyme_king:{icon:'🎤',name:'ملك القافية'}, shopper:{icon:'🛍️',name:'متسوق فلاشوو'}, social:{icon:'🤝',name:'اجتماعي'}, liked:{icon:'❤️',name:'محبوب'},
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
  u.points=(u.points||0)+n; u.weeklyPoints=(u.weeklyPoints||0)+n; if(n>0)bumpDaily(u,'pointsToday',n);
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
  let bonus=5+Math.min(20,(u.streak-1)*2);
  const vipBoost=perkOn(u,'dailyBoost')&&!isMalik(u)?(perksSettings().dailyBoostGold||0):0;
  bonus+=vipBoost;
  if(!isMalik(u)){u.gold=(u.gold||0)+bonus;u.gems=(u.gems||0)+2+(vipBoost?5:0);}
  const idx=Math.abs([...today].reduce((a,c)=>a+c.charCodeAt(0),0))%CHALLENGES.length;
  u.dailyChallenge={day:today,...CHALLENGES[idx],done:false};
  grantAchievement(u,'first_login');
  if(u.streak>=7)grantAchievement(u,'streak7');
  notify(u.id,'daily', isMalik(u) ? '👑 كنزك ∞ لا ينتهي · سلسلة '+u.streak+' يوم · تحدي اليوم: '+u.dailyChallenge.label : '🎁 مكافأة دخول اليوم '+bonus+' دهب'+(vipBoost?' (منها '+vipBoost+' مميزات VIP 💎)':'')+' · سلسلة '+u.streak+' يوم · تحدي اليوم: '+u.dailyChallenge.label);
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
function issueToken(userId,info) {
  const t = crypto.randomBytes(32).toString('hex');
  sessions.set(t, userId);
  if (!String(userId).startsWith('guest-')) {
    db.sessions = (db.sessions||[]).filter(x=>x.expires>Date.now());
    db.sessions.push({ id:crypto.randomUUID(),hash: tokenHash(t), userId, created: Date.now(),
      lastUsed:Date.now(),expires: Date.now()+30*24*3600*1000,
      ip:(info&&info.ip)||'',fingerprint:(info&&info.fingerprint)||'',
      device:(info&&info.device)||'',countryCode:(info&&info.countryCode)||'',region:(info&&info.region)||'' });
    const mine=db.sessions.filter(x=>x.userId===userId).sort((a,b)=>(a.created||0)-(b.created||0));
    if(mine.length>5){const drop=new Set(mine.slice(0,mine.length-5).map(x=>x.hash));
      db.sessions=db.sessions.filter(x=>!drop.has(x.hash));}
    save();
  }
  return t;
}
function revokeAllSessions(userId,exceptToken){
  const keep=exceptToken?tokenHash(exceptToken):'';
  db.sessions=(db.sessions||[]).filter(x=>x.userId!==userId||x.hash===keep);
  for(const [t,id] of [...sessions])if(id===userId&&tokenHash(t)!==keep)sessions.delete(t);
}
function refreshBanExpiry(u){
  if(u&&u.banned&&u.banExpires&&u.banExpires<=Date.now()){try{expireTimedBans()}catch(e){}}
  return u;
}
function modDurationLabel(min){min=Math.floor(Number(min)||0);
  if(!min)return 'دائم';if(min<60)return min+' دقيقة';
  if(min<1440)return Math.round(min/60*10)/10+' ساعة';return Math.round(min/1440*10)/10+' يوم';}
function moderationNotice(actor,targetNick,action,minutes,reason){
  const icons={mute:'🔇',unmute:'🔊',kick:'👢',ban:'🚫',unban:'✅'};
  const verbs={mute:'كتم',unmute:'فك كتم',kick:'طرد',ban:'حظر',unban:'فك حظر'};
  let text=(icons[action]||'🛡️')+' '+actor.nick+' '+verbs[action]+' '+targetNick;
  if(action==='mute')text+=' لمدة '+modDurationLabel(minutes);
  if(action==='ban')text+=' ('+modDurationLabel(minutes)+')';
  if(reason)text+=' · السبب: '+reason;
  broadcastAll({type:'system',room:'',moderation:action,text,ts:Date.now()});
  return text;
}
function userByToken(t) {
  if (!t) return null;
  let id = sessions.get(t);
  if (!id) {
    const rec = (db.sessions||[]).find(x=>x.hash===tokenHash(t) && x.expires>Date.now());
    if (rec) { id = rec.userId; sessions.set(t,id);
      if(Date.now()-(rec.lastUsed||0)>60000){rec.lastUsed=Date.now();save();} }
  }
  if (!id) return null;
  const u = refreshBanExpiry(userById(id) || guests.get(id) || null);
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
function parseClient(ua){
  ua=String(ua||'');
  const os=/Android/i.test(ua)?'أندرويد':/iPhone/i.test(ua)?'آيفون':/iPad/i.test(ua)?'آيباد'
    :/Windows/i.test(ua)?'ويندوز':/Macintosh/i.test(ua)?'ماك':/Linux/i.test(ua)?'لينكس':'غير معروف';
  const browser=/Edg\//i.test(ua)?'Edge':/OPR\//i.test(ua)?'Opera':/Chrome\//i.test(ua)?'Chrome'
    :/Firefox\//i.test(ua)?'Firefox':/Safari\//i.test(ua)?'Safari':'غير معروف';
  const deviceType=/iPad|Tablet/i.test(ua)?'تابلت':/Android|iPhone|Mobile/i.test(ua)?'موبايل'
    :/Windows|Macintosh|Linux/i.test(ua)?'كمبيوتر':'غير معروف';
  return {os,browser,deviceType,device:deviceType+' · '+os+' · '+browser};
}
function normIp(ip){
  ip=String(ip||'').trim().replace(/^\[|\]$/g,'');
  if(ip.toLowerCase().startsWith('::ffff:'))ip=ip.slice(7);
  return ip.slice(0,64);
}
function isPublicIp(ip){
  ip=normIp(ip); if(!ip)return false;
  const m=ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if(m){const a=+m[1],b=+m[2];
    if(a===0||a===10||a===127||a>=224)return false;
    if(a===172&&b>=16&&b<=31)return false;
    if(a===192&&b===168)return false;
    if(a===169&&b===254)return false;
    if(a===100&&b>=64&&b<=127)return false;
    return true;}
  const low=ip.toLowerCase();
  if(low==='::1'||low.startsWith('fe8')||low.startsWith('fe9')||low.startsWith('fea')||low.startsWith('feb')
    ||low.startsWith('fc')||low.startsWith('fd'))return false;
  return low.includes(':');
}
function countryNameAr(cc){
  cc=String(cc||'').toUpperCase();
  if(!/^[A-Z]{2}$/.test(cc))return '';
  if(cc==='PS')return 'فلسطين';
  try{return new Intl.DisplayNames(['ar'],{type:'region'}).of(cc)||cc}catch(e){return cc}
}
function detectionSettings(){
  const st=ownerSettings();
  st.detection=Object.assign({enabled:true,minPower:90,geoIp:true,retentionDays:180},st.detection||{});
  if(![80,90,99,100,1000].includes(st.detection.minPower))st.detection.minPower=90;
  st.detection.retentionDays=Math.min(730,Math.max(30,Number(st.detection.retentionDays)||180));
  return st.detection;
}
function vpnSettings(){
  const st=ownerSettings();
  st.vpn=Object.assign({enabled:true,blockHosting:true,dalouaaExempt:true,dalouaaUserId:''},st.vpn||{});
  st.vpn.enabled=st.vpn.enabled!==false;
  st.vpn.blockHosting=st.vpn.blockHosting!==false;
  st.vpn.dalouaaExempt=st.vpn.dalouaaExempt!==false;
  st.vpn.dalouaaUserId=String(st.vpn.dalouaaUserId||'');
  return st.vpn;
}
// v3.10.51: استثناء VPN لعضوية «ددلع» المسجلة بس (مش زائر بنفس الاسم)،
// وبيتربط بمعرف العضوية أول دخول موثق عشان ما يتنقلش لحساب تاني بنفس الاسم.
// المالك مستثنى دايما. المالك يقدر يقفل الاستثناء أو يفك الربط من اللوحة.
function isVpnExempt(person,bind){
  if(!person)return false;
  if(person.rank==='malik')return true;
  const v=vpnSettings();
  if(!v.dalouaaExempt||person.nick!=='ددلع'||person.rank==='guest'||!person.id)return false;
  if(!db.users.some(u=>u.id===person.id))return false;
  if(v.dalouaaUserId&&v.dalouaaUserId!==person.id)return false;
  if(bind&&!v.dalouaaUserId){
    v.dalouaaUserId=person.id;
    modLog({nick:'السيستم'},'vpnExemptBind','ربط استثناء VPN بعضوية ددلع المسجلة');
    save();
  }
  return true;
}
function clearVpnBanForExempt(u){
  if(!u||!isVpnExempt(u,true))return false;
  if(u.vpnBan&&u.banKind!=='manual'&&u.banKind!=='security'){
    u.banned=false;delete u.vpnBan;delete u.banKind;
    modLog({nick:'السيستم'},'vpnExemptBypass','ددلع دخلت رغم حظر VPN سابق على حسابها أو الآي بي، والحظر فضل شغال على غيرها');
    save();return true;
  }
  return false;
}
function isVpnishBan(b){
  if(!b)return false;
  const type=banTypeById(b.typeId);
  if(type&&type.autoTriggers&&type.autoTriggers.includes('vpn'))return true;
  const txt=[b.typeName,b.reason,...(b.evidence||[])].join(' ');
  return /vpn|proxy|tor|بروكسي/i.test(txt);
}
function flagSettings(){
  const st=ownerSettings();
  st.flags=Object.assign({public:false,list:true},st.flags||{});
  st.flags.public=!!st.flags.public;
  st.flags.list=st.flags.list!==false;
  return st.flags;
}
function canDetection(u){
  if(!u)return false;
  if(isMalik(u))return true;
  const d=detectionSettings();
  return d.enabled!==false && RANKS[u.rank] && RANKS[u.rank].power>=d.minPower;
}
function clientInfo(req){
  const h=(req&&req.headers)||{};
  const q=(req&&req.query)||{};
  const body=(req&&req.body&&req.body.clientInfo)||{};
  const xff=String(h['x-forwarded-for']||'').split(',')[0].trim();
  const ip=normIp(xff||h['x-real-ip']||(req&&req.socket&&req.socket.remoteAddress)||'');
  let cc=String(h['cf-ipcountry']||h['x-country']||h['x-vercel-ip-country']||'').toUpperCase().slice(0,2);
  const tor=cc==='T1';
  if(!/^[A-Z]{2}$/.test(cc)||cc==='XX'||cc==='T1')cc='';
  const proxyHeaders=['via','x-proxy-id','x-bluecoat-via','proxy-connection','x-forwarded-server']
    .filter(k=>h[k]);
  const ua=String(h['user-agent']||'').slice(0,300);
  const pc=parseClient(ua);
  const tzRaw=String(h['x-client-timezone']||q.tz||body.timezone||'').slice(0,60);
  const timezone=/^[A-Za-z0-9_+\-\/]+$/.test(tzRaw)?tzRaw:'';
  const langRaw=String(h['x-client-language']||q.lang||body.language||h['accept-language']||'')
    .split(',')[0].trim().slice(0,35);
  const language=/^[A-Za-z0-9\-]+$/.test(langRaw)?langRaw:'';
  let signals={};
  try{const raw=h['x-client-signals']||q.sig||body.signals||'';
    signals=typeof raw==='string'?JSON.parse(decodeURIComponent(raw)):raw;}catch(e){signals={};}
  if(!signals||typeof signals!=='object'||Array.isArray(signals))signals={};
  const sigNum=(v,max)=>Math.min(max,Math.max(0,Number(v)||0));
  signals={webdriver:!!signals.webdriver,platform:String(signals.platform||'').slice(0,40),
    screen:String(signals.screen||'').slice(0,24),touch:sigNum(signals.touch,10),
    cores:sigNum(signals.cores,64),memory:sigNum(signals.memory,64),
    colorDepth:sigNum(signals.colorDepth,64),pixelRatio:Math.min(5,Math.max(0,Number(signals.pixelRatio)||0)),
    languages:sigNum(signals.languages,20)};
  const deviceKey=crypto.createHash('sha256')
    .update([ip,ua,timezone,language].join('|')).digest('hex').slice(0,16);
  // بصمة جهاز خفيفة الخصوصية: إشارات مجمعة ومهشرة، من غير آي بي عشان تغيير الشبكة ما يهربش من حظر الجهاز
  const fingerprint=crypto.createHash('sha256').update([
    pc.os,pc.browser,pc.deviceType,signals.platform,signals.screen,signals.touch,
    signals.cores,signals.memory,signals.colorDepth,signals.pixelRatio,timezone,language
  ].join('|')).digest('hex').slice(0,24);
  const geoRec=ip&&db.geoCache?db.geoCache[ip]:null;
  if(!cc&&geoRec&&geoRec.countryCode)cc=geoRec.countryCode;
  return {ip,countryCode:cc,countryName:countryNameAr(cc),region:(geoRec&&(geoRec.regionName||geoRec.region))||'',city:(geoRec&&geoRec.city)||'',signals,fingerprint,
    countrySource:cc?'ترويسة الاستضافة':(!ip?'غير متاح — السيرفر ما استلمش آي بي'
      :(!isPublicIp(ip)?'غير متاح — الآي بي محلي/خاص':'غير متاح لسه')),
    userAgent:ua,...pc,timezone,language,deviceKey,tor,proxyHeaders};
}
function captureConn(u, req) {
  if (!u || (u.rank === 'guest' && !u.id)) return null;
  const info=clientInfo(req);
  u.ip=info.ip;
  if(info.countryCode)u.countryCode=info.countryCode;
  u.device=info.device; u.deviceKey=info.deviceKey; u.fingerprint=info.fingerprint;
  if(info.region)u.region=info.region; if(info.city)u.city=info.city;
  u.lastSeen=Date.now();
  return info;
}
const geoPending=new Set();
function geoLookup(ip){
  ip=normIp(ip);
  const d=detectionSettings();
  if(process.env.GEOIP_ENABLED==='false'||(!d.geoIp&&!vpnSettings().enabled)||!isPublicIp(ip)||geoPending.has(ip))return;
  db.geoCache=db.geoCache||{};
  const cached=db.geoCache[ip];
  if(cached&&Date.now()-(cached.ts||0)<30*86400000&&cached.proxy!==undefined){applyGeo(ip,cached);return;}
  geoPending.add(ip);
  const ctrl=new AbortController(); const timer=setTimeout(()=>ctrl.abort(),2500);
  // GeoIP مجاني من غير مفتاح: بنبعت الآي بي العام بس عشان نعرف الدولة، والمصدر بيظهر في الكشف
  fetch('http://ip-api.com/json/'+encodeURIComponent(ip)+'?fields=status,country,countryCode,regionName,city,proxy,hosting,isp,org,as',
    {signal:ctrl.signal,headers:{'User-Agent':'flashoo-chat/3.10.3'}})
    .then(r=>r.json()).then(j=>{
      if(j&&j.status==='success'&&/^[A-Z]{2}$/.test(String(j.countryCode||''))){
        const rec={countryCode:String(j.countryCode).toUpperCase(),
          countryName:countryNameAr(j.countryCode)||String(j.country||''),
          regionName:String(j.regionName||'').slice(0,80),city:String(j.city||'').slice(0,80),proxy:!!j.proxy,hosting:!!j.hosting,isp:String(j.isp||'').slice(0,80),
          org:String(j.org||'').slice(0,80),as:String(j.as||'').slice(0,80),
          source:'GeoIP مجاني (ip-api.com)',ts:Date.now()};
        db.geoCache[ip]=rec;
        const keys=Object.keys(db.geoCache);
        if(keys.length>2000)keys.slice(0,keys.length-2000).forEach(k=>delete db.geoCache[k]);
        applyGeo(ip,rec); save();
      }
    }).catch(()=>{}).finally(()=>{clearTimeout(timer);geoPending.delete(ip);});
}
function applyGeo(ip,rec){
  for(const r of (db.detection||[]))for(const dev of (r.devices||[]))
    if(dev.ip===ip){
      if(!dev.countryCode){dev.countryCode=rec.countryCode; dev.countryName=rec.countryName;
        dev.countrySource=rec.source||'GeoIP مجاني (ip-api.com)';}
      if(rec.regionName)dev.region=rec.regionName; if(rec.city)dev.city=rec.city;
      if(rec.proxy||rec.hosting)dev.vpnSource='GeoIP مجاني (ip-api.com)'+(rec.proxy?' · proxy':'')+(rec.hosting?' · hosting':'');
    }
  enforceVpnByIp(ip,rec); enforceSecurityByIp(ip,rec);
}

// 🛡️ حظر VPN/Proxy فورا (بإشارة حقيقية بس): Tor من ترويسة الاستضافة،
// ترويسات بروكسي وصلت فعلا، أو proxy/hosting من GeoIP المجاني للآي بي العام.
// الكشف مش كامل أبدا وممكن يغلط، فالحظر متسجل والمالك يقدر يفكه ويقفل الميزة.
const VPN_BAN_MSG='🚫 اتحظرت من السيستم لأن الاتصال ظهر إنه VPN أو بروكسي. اقفل الـVPN وكلم الإدارة لو ده غلط عشان تفك الحظر';
function vpnSignal(info){
  if(!info)return null;
  if(info.tor)return {source:'ترويسة الاستضافة',reason:'Tor (T1)'};
  if(info.proxyHeaders&&info.proxyHeaders.length)
    return {source:'ترويسات وصلت للسيرفر',reason:'proxy headers: '+info.proxyHeaders.join(', ')};
  const rec=info.ip&&db.geoCache?db.geoCache[info.ip]:null;
  if(rec&&(rec.proxy||(rec.hosting&&vpnSettings().blockHosting)))
    return {source:'GeoIP مجاني (ip-api.com)',
      reason:(rec.proxy?'proxy':'')+(rec.proxy&&rec.hosting?' + ':'')+(rec.hosting?'hosting/داتا سنتر':'')
        +(rec.isp?' · '+rec.isp:'')};
  return null;
}
function activeVpnBan(ip,userId){
  return (db.vpnBans||[]).find(b=>b.active!==false&&
    ((userId&&b.userId===userId)||(ip&&b.ip===ip)))||null;
}
function banForVpn(person,info,sig){
  if(!person||isVpnExempt(person))return null;
  db.vpnBans=db.vpnBans||[]; db.vpnLog=db.vpnLog||[];
  const kind=person.rank==='guest'?'guest':'member';
  let ban=activeVpnBan(info&&info.ip,kind==='member'?person.id:'');
  if(!ban){
    ban={id:crypto.randomUUID(),kind,userId:kind==='member'?person.id:'',
      nick:person.nick,ip:(info&&info.ip)||person.ip||'',
      deviceKey:(info&&info.deviceKey)||person.deviceKey||'',
      source:sig.source,reason:sig.reason,ts:Date.now(),active:true};
    db.vpnBans.push(ban); if(db.vpnBans.length>1000)db.vpnBans=db.vpnBans.slice(-1000);
  }
  const log={id:crypto.randomUUID(),banId:ban.id,kind,userId:ban.userId,nick:person.nick,
    ip:ban.ip,source:sig.source,reason:sig.reason,ts:Date.now()};
  db.vpnLog.push(log); if(db.vpnLog.length>1000)db.vpnLog=db.vpnLog.slice(-1000);
  if(kind==='member'){person.banned=true;person.banKind='vpn';person.bannedAt=log.ts;person.vpnBan={ts:log.ts,source:sig.source,reason:sig.reason};}
  else{
    db.guestBans=db.guestBans||[];
    if(!db.guestBans.some(b=>b.reason==='vpn'&&(b.ip===ban.ip||b.nick===person.nick)))
      db.guestBans.push({id:crypto.randomUUID(),nick:person.nick,ip:ban.ip,
        deviceKey:ban.deviceKey,by:'السيستم',reason:'vpn',ts:Date.now()});
  }
  modLog({nick:'السيستم'},'vpnBan',person.nick+' · '+sig.source+' · '+sig.reason);
  save();
  if(person.id)kickUser(person.id,VPN_BAN_MSG);
  return ban;
}
// بيرجع رسالة الحظر لو الشخص/الآي بي محظور VPN أو الإشارة ظهرت دلوقتي، وإلا ''
function vpnBlock(person,info){
  if(!vpnSettings().enabled||!person)return '';
  if(isVpnExempt(person,true)){clearVpnBanForExempt(person);return '';}
  if(activeVpnBan(info&&info.ip,person.rank==='guest'?'':person.id)){
    // حظر قديم: طبّقه على العضو/الزائر الحالي كمان عشان ما يرجعش باسم جديد
    banForVpn(person,info,{source:'حظر VPN سابق',reason:'نفس الآي بي أو العضوية'});
    return VPN_BAN_MSG;
  }
  const sig=vpnSignal(info);
  if(!sig)return '';
  banForVpn(person,info,sig);
  return VPN_BAN_MSG;
}
function enforceVpnByIp(ip,rec){
  if(!vpnSettings().enabled||!rec||!(rec.proxy||(rec.hosting&&vpnSettings().blockHosting)))return;
  const sig={source:'GeoIP مجاني (ip-api.com)',
    reason:(rec.proxy?'proxy':'')+(rec.proxy&&rec.hosting?' + ':'')+(rec.hosting?'hosting/داتا سنتر':'')
      +(rec.isp?' · '+rec.isp:'')};
  const people=new Map();
  for(const c of clients)if(c.user&&c.user.ip===ip)people.set(c.user.id,c.user);
  for(const u of db.users)if(u.ip===ip&&!u.banned)people.set(u.id,u);
  for(const g of guests.values())if(g.ip===ip)people.set(g.id,g);
  for(const person of people.values())
    if(!isVpnExempt(person))banForVpn(person,{ip,deviceKey:person.deviceKey||''},sig);
}
// ===== v3.10.49 أقوى حماية عملية: محرك مخاطر محلي + أنواع حظر للإدارة =====
// الذكاء هنا قواعد وإشارات سلوكية محلية سريعة، مش ادعاء كشف برامج تجسس على جهاز العضو
// ولا ضمان استحالة الدخول. الهدف طبقات: حساب + آي بي + بصمة جهاز + دولة/منطقة عند تفعيلها.
const SECURITY_SCOPES=['account','ip','device','country','region'];
const SECURITY_TRIGGERS=['insult','bot','payload','credential','spam','vpn','manual'];
const SECURITY_SCOPE_LABEL={account:'الحساب',ip:'الآي بي',device:'بصمة الجهاز',country:'الدولة',region:'المنطقة'};
const DEFAULT_BAN_TYPES=[
 {id:'insult-escalation',name:'شتيمة وإساءة متكررة',icon:'🤬',reason:'إساءة لفظية متكررة',scopes:['account','ip','device'],durationMin:0,enabled:true,autoTriggers:['insult'],minPower:80,system:true},
 {id:'bot-attack',name:'بوت أو محاولة اختراق',icon:'🤖',reason:'أتمتة أو حمولة هجوم مشبوهة',scopes:['account','ip','device'],durationMin:0,enabled:true,autoTriggers:['bot','payload'],minPower:80,system:true},
 {id:'credential-stuffing',name:'محاولات دخول مشبوهة',icon:'🔐',reason:'محاولات كلمات سر متكررة',scopes:['ip','device'],durationMin:1440,enabled:true,autoTriggers:['credential'],minPower:90,system:true},
 {id:'spam-flood',name:'إغراق وروابط ضارة',icon:'🌊',reason:'إغراق أو سبام أو روابط مشبوهة',scopes:['account','ip','device'],durationMin:10080,enabled:true,autoTriggers:['spam'],minPower:80,system:true},
 {id:'region-country',name:'حظر دولة أو منطقة',icon:'🌍',reason:'حظر جغرافي بقرار الإدارة',scopes:['country','region'],durationMin:0,enabled:false,autoTriggers:[],minPower:100,system:true},
 {id:'manual-layered',name:'حظر إداري طبقي',icon:'🚫',reason:'حظر بقرار الإدارة',scopes:['account','ip','device'],durationMin:0,enabled:true,autoTriggers:['manual'],minPower:80,system:true},
];
function securitySettings(){
  const st=ownerSettings();
  st.security=Object.assign({enabled:true,preset:'maximum',warnAt:20,muteAt:40,tempBanAt:60,permBanAt:85,
    muteMin:30,tempBanMin:10080,loginFailLimit:5,authLimit:20,apiLimit:300,messageLimit:24},st.security||{});
  const x=st.security; x.enabled=x.enabled!==false;
  if(!['maximum','strong','balanced','custom'].includes(x.preset))x.preset='maximum';
  for(const k of ['warnAt','muteAt','tempBanAt','permBanAt'])x[k]=Math.min(200,Math.max(1,Math.floor(Number(x[k])||20)));
  x.muteMin=Math.min(10080,Math.max(1,Math.floor(Number(x.muteMin)||30)));
  x.tempBanMin=Math.min(525600,Math.max(10,Math.floor(Number(x.tempBanMin)||10080)));
  x.loginFailLimit=Math.min(50,Math.max(2,Math.floor(Number(x.loginFailLimit)||5)));
  x.authLimit=Math.min(200,Math.max(5,Math.floor(Number(x.authLimit)||20)));
  x.apiLimit=Math.min(3000,Math.max(60,Math.floor(Number(x.apiLimit)||300)));
  x.messageLimit=Math.min(120,Math.max(6,Math.floor(Number(x.messageLimit)||24)));
  return x;
}
function applySecurityPreset(name){
  const x=securitySettings();
  const presets={
    maximum:{warnAt:20,muteAt:40,tempBanAt:60,permBanAt:85,muteMin:30,tempBanMin:10080,loginFailLimit:5,authLimit:20,apiLimit:300,messageLimit:24},
    strong:{warnAt:25,muteAt:50,tempBanAt:75,permBanAt:100,muteMin:15,tempBanMin:1440,loginFailLimit:8,authLimit:30,apiLimit:450,messageLimit:36},
    balanced:{warnAt:35,muteAt:65,tempBanAt:90,permBanAt:120,muteMin:10,tempBanMin:720,loginFailLimit:12,authLimit:50,apiLimit:700,messageLimit:60}};
  if(presets[name])Object.assign(x,presets[name],{preset:name,enabled:true});
  return x;
}
function cleanBanType(v,base){
  v=v||{}; base=base||{};
  const scopes=(Array.isArray(v.scopes)?v.scopes:base.scopes||['account'])
    .filter(x=>SECURITY_SCOPES.includes(x));
  const triggers=(Array.isArray(v.autoTriggers)?v.autoTriggers:base.autoTriggers||[])
    .filter(x=>SECURITY_TRIGGERS.includes(x));
  let minPower=[80,90,99,100,1000].includes(Number(v.minPower))?Number(v.minPower):(base.minPower||80);
  if(scopes.includes('country')||scopes.includes('region'))minPower=Math.max(90,minPower);
  return {id:String(base.id||v.id||('ban-'+crypto.randomBytes(5).toString('hex'))).slice(0,60),
    name:String(v.name??base.name??'نوع حظر').trim().slice(0,60)||'نوع حظر',
    icon:String(v.icon??base.icon??'🚫').trim().slice(0,8)||'🚫',
    reason:String(v.reason??base.reason??'مخالفة قواعد الشات').trim().slice(0,160),
    scopes:[...new Set(scopes.length?scopes:['account'])],
    durationMin:Math.min(525600,Math.max(0,Math.floor(Number(v.durationMin??base.durationMin??0)||0))),
    enabled:(v.enabled!==undefined?!!v.enabled:base.enabled!==false),
    autoTriggers:[...new Set(triggers)],minPower,system:!!base.system,
    createdBy:base.createdBy||v.createdBy||'',createdAt:base.createdAt||v.createdAt||Date.now(),
    updatedBy:v.updatedBy||base.updatedBy||'',updatedAt:Date.now()};
}
function securityStore(){
  db.security=db.security||{};
  const st=db.security;
  if(!Array.isArray(st.banTypes))st.banTypes=DEFAULT_BAN_TYPES.map(x=>cleanBanType(x,x));
  else{
    for(const d of DEFAULT_BAN_TYPES)if(!st.banTypes.some(x=>x.id===d.id))st.banTypes.push(cleanBanType(d,d));
    st.banTypes=st.banTypes.map(x=>cleanBanType(x,x));
  }
  if(!Array.isArray(st.bans))st.bans=[];
  if(!Array.isArray(st.alerts))st.alerts=[];
  if(!st.risks||typeof st.risks!=='object'||Array.isArray(st.risks))st.risks={};
  if(!Array.isArray(st.whitelist))st.whitelist=[];
  const now=Date.now();
  for(const b of st.bans)if(b.active!==false&&b.expires&&b.expires<=now)b.active=false;
  return st;
}
function banTypeById(id){return securityStore().banTypes.find(x=>x.id===String(id||''))||null}
function banTypeForTrigger(trigger){
  return securityStore().banTypes.find(x=>x.enabled&&x.autoTriggers.includes(trigger))||null;
}
function securityIdentity(person,info){
  person=person||{}; info=info||{};
  const geo=info.ip&&db.geoCache?db.geoCache[info.ip]:null;
  return {userId:person.rank==='guest'?'':(person.id||''),nick:person.nick||'',
    ip:info.ip||person.ip||'',fingerprint:info.fingerprint||person.fingerprint||'',
    deviceKey:info.deviceKey||person.deviceKey||'',
    countryCode:String(info.countryCode||person.countryCode||(geo&&geo.countryCode)||'').toUpperCase(),
    region:String(info.region||person.region||(geo&&(geo.regionName||geo.region))||info.timezone||''),
    timezone:info.timezone||''};
}
function securityWhitelisted(person,info){
  const idn=securityIdentity(person,info);
  return securityStore().whitelist.some(w=>w.active!==false&&(
    (w.kind==='account'&&((idn.userId&&w.value===idn.userId)||(idn.nick&&w.value===idn.nick)))||
    (w.kind==='ip'&&idn.ip&&w.value===idn.ip)||
    (w.kind==='device'&&idn.fingerprint&&w.value===idn.fingerprint)));
}
function securityBanMatch(person,info){
  if(!securitySettings().enabled||!person||person.rank==='malik')return null;
  if(securityWhitelisted(person,info))return null;
  const idn=securityIdentity(person,info),now=Date.now();
  const exempt=isVpnExempt(person);
  return securityStore().bans.find(b=>{
    if(b.active===false||(b.expires&&b.expires<=now))return false;
    if(exempt&&isVpnishBan(b))return false;
    const type=banTypeById(b.typeId); if(type&&!type.enabled)return false;
    const v=b.values||{};
    return (b.scopes.includes('account')&&((v.userId&&idn.userId&&v.userId===idn.userId)||
      (v.nick&&idn.nick&&v.nick===idn.nick&&(!v.userId||!idn.userId))))||
      (b.scopes.includes('ip')&&v.ip&&idn.ip&&v.ip===idn.ip)||
      (b.scopes.includes('device')&&v.fingerprint&&idn.fingerprint&&v.fingerprint===idn.fingerprint)||
      (b.scopes.includes('country')&&v.countryCode&&idn.countryCode&&v.countryCode===idn.countryCode)||
      (b.scopes.includes('region')&&v.region&&idn.region&&
        String(v.region).toLowerCase()===String(idn.region).toLowerCase());
  })||null;
}
function securityBanMessage(ban){
  if(!ban)return '';
  const until=ban.expires?' لحد '+new Date(ban.expires).toLocaleString('ar-EG'):'';
  return 'لقد تم حظرك · 🛡️ الحماية منعت الدخول: '+(ban.typeName||'حظر أمني')+' — '+(ban.reason||'مخالفة قواعد الشات')+until+
    '. لو ده غلط كلم الإدارة تراجع التنبيه وتفك الحظر أو تضيفك للقائمة البيضاء';
}
function securityAlert(kind,person,info,score,reasons,action){
  const st=securityStore(),idn=securityIdentity(person,info);
  const alert={id:crypto.randomUUID(),kind,nick:idn.nick||'غير معروف',userId:idn.userId,
    ip:idn.ip,fingerprint:idn.fingerprint,countryCode:idn.countryCode,region:idn.region,
    score:Math.round(score||0),reasons:(reasons||[]).slice(0,12),action:action||'تنبيه',
    resolved:false,ts:Date.now()};
  st.alerts.push(alert); if(st.alerts.length>1000)st.alerts=st.alerts.slice(-1000);
  for(const c of clients)if(c.user&&RANKS[c.user.rank]&&RANKS[c.user.rank].power>=80)
    send(c,{type:'securityAlert',alert});
  save(); return alert;
}
function createSecurityBan(actor,type,person,info,opts){
  opts=opts||{}; if(!type||!person||person.rank==='malik')return null;
  const st=securityStore(),idn=securityIdentity(person,info);
  const scopes=(opts.scopes||type.scopes).filter(x=>SECURITY_SCOPES.includes(x));
  const values={userId:idn.userId,nick:idn.nick,ip:idn.ip,fingerprint:idn.fingerprint,
    countryCode:opts.countryCode||idn.countryCode,region:opts.region||idn.region};
  const durationMin=opts.durationMin!==undefined?opts.durationMin:type.durationMin;
  const existing=st.bans.find(b=>b.active!==false&&b.typeId===type.id&&
    ((values.userId&&b.values.userId===values.userId)||(values.ip&&b.values.ip===values.ip&&b.scopes.includes('ip'))||
     (values.fingerprint&&b.values.fingerprint===values.fingerprint&&b.scopes.includes('device'))||
     (scopes.includes('country')&&b.scopes.includes('country')&&b.values.countryCode===values.countryCode)||
     (scopes.includes('region')&&b.scopes.includes('region')&&b.values.region===values.region)));
  const ban=existing||{id:crypto.randomUUID(),typeId:type.id,ts:Date.now()};
  Object.assign(ban,{typeName:type.name,icon:type.icon,scopes,values,
    reason:String(opts.reason||type.reason||'مخالفة قواعد الشات').slice(0,200),
    evidence:(opts.evidence||[]).slice(0,12),score:Math.round(opts.score||0),
    by:actor?actor.nick:'السيستم',active:true,
    expires:durationMin>0?Date.now()+durationMin*60000:0,updatedAt:Date.now()});
  if(!existing)st.bans.push(ban);
  if(st.bans.length>2000)st.bans=st.bans.slice(-2000);
  const target=values.userId?db.users.find(u=>u.id===values.userId):null;
  if(target&&scopes.includes('account')){
    if(!ban.expires){target.banned=true;target.banKind='security';target.bannedAt=Date.now();target.banReason=ban.reason;}
    target.securityBannedUntil=ban.expires||0; target.banBy=ban.by; target.banExpires=ban.expires||0;
    revokeAllSessions(target.id);
  }
  if(person.id)kickUser(person.id,securityBanMessage(ban),
    banPayload(person,ban.reason,ban.expires?Math.max(1,Math.ceil((ban.expires-Date.now())/60000)):0,ban.by));
  // أي جلسة تانية بنفس الآي بي أو بصمة الجهاز أو الدولة/المنطقة تخرج فورا
  for(const c of [...clients]){
    if(!c.user||c.user.rank==='malik'||c.user.id===person.id)continue;
    const cInfo={ip:c.user.ip,fingerprint:c.user.fingerprint,countryCode:c.user.countryCode,region:c.user.region};
    if(!(isVpnExempt(c.user)&&isVpnishBan(ban))&&securityBanMatch(c.user,cInfo))kickUser(c.user.id,securityBanMessage(ban),banPayload(c.user,ban.reason,ban.expires?Math.max(1,Math.ceil((ban.expires-Date.now())/60000)):0,ban.by));
  }
  modLog(actor||{nick:'السيستم'},'securityBan',type.name+' · '+(idn.nick||values.countryCode||values.region||values.ip)+' · '+scopes.map(x=>SECURITY_SCOPE_LABEL[x]).join('+'));
  securityAlert('ban',person,info,opts.score||100,opts.evidence||[type.reason],
    'حظر '+scopes.map(x=>SECURITY_SCOPE_LABEL[x]).join(' + ')+(ban.expires?' مؤقت':' دائم'));
  save(); broadcastPresence();
  return ban;
}
function deactivateSecurityBansForUser(userId,actor){
  let n=0; for(const b of securityStore().bans)
    if(b.active!==false&&b.values&&b.values.userId===userId){b.active=false;b.unbannedAt=Date.now();b.unbannedBy=actor?actor.nick:'';n++;}
  const u=db.users.find(x=>x.id===userId); if(u)u.securityBannedUntil=0;
  return n;
}
// v3.10.68 فك حظر موحّد: زرار واحد يفك كل طبقات الحظر عن نفس الشخص
// (حساب العضوية + الحظر الأمني حساب/IP/بصمة جهاز + VPN + حظر الزائر)
function unbanAllLayers(actor,identity){
  identity=identity||{};
  const user=identity.userId?db.users.find(u=>u.id===identity.userId):null;
  const nick=String(identity.nick||(user&&user.nick)||'').trim();
  const ips=new Set([identity.ip,user&&user.ip].filter(Boolean));
  const fps=new Set([identity.fingerprint,user&&user.fingerprint].filter(Boolean));
  const cleared={account:0,security:0,vpn:0,guest:0};
  for(const b of securityStore().bans){
    if(b.active===false)continue;
    const v=b.values||{};
    const hit=(identity.banId&&b.id===identity.banId)||
      (identity.userId&&v.userId===identity.userId)||
      (v.ip&&ips.has(v.ip)&&b.scopes&&b.scopes.includes('ip')&&(!v.userId||!identity.userId||v.userId===identity.userId))||
      (v.fingerprint&&fps.has(v.fingerprint)&&b.scopes&&b.scopes.includes('device')&&(!v.userId||!identity.userId||v.userId===identity.userId));
    if(hit){b.active=false;b.unbannedAt=Date.now();b.unbannedBy=actor?actor.nick:'';
      if(v.ip)ips.add(v.ip); if(v.fingerprint)fps.add(v.fingerprint); cleared.security++;}
  }
  for(const b of (db.vpnBans||[])){
    if(b.active===false)continue;
    if((identity.banId&&b.id===identity.banId)||(identity.userId&&b.userId===identity.userId)||
       (b.ip&&ips.has(b.ip))||(nick&&b.nick===nick)){
      b.active=false;b.unbannedAt=Date.now();b.unbannedBy=actor?actor.nick:'';
      if(b.ip)ips.add(b.ip); cleared.vpn++;}
  }
  const before=(db.guestBans||[]).length;
  db.guestBans=(db.guestBans||[]).filter(b=>!(
    (identity.banId&&b.id===identity.banId)||(nick&&b.nick===nick)||(b.ip&&ips.has(b.ip))));
  cleared.guest=before-db.guestBans.length;
  if(user&&(user.banned||user.vpnBan||user.securityBannedUntil)){
    user.banned=false;user.banExpires=0;user.securityBannedUntil=0;
    delete user.vpnBan;delete user.banKind;delete user.banReason;delete user.banBy;delete user.bannedAt;
    cleared.account=1;
  }
  return {user,nick:nick||(user&&user.nick)||'',cleared,
    total:cleared.account+cleared.security+cleared.vpn+cleared.guest};
}
function unbanIdentityFromBanId(banId){
  const id=String(banId||'');
  if(id.startsWith('member-')){const u=db.users.find(x=>x.id===id.slice(7));
    return u?{userId:u.id,nick:u.nick,ip:u.ip||'',fingerprint:u.fingerprint||'',banId:id}:null;}
  const sec=securityStore().bans.find(b=>b.id===id);
  if(sec){const v=sec.values||{};return {userId:v.userId||'',nick:v.nick||'',ip:v.ip||'',fingerprint:v.fingerprint||'',banId:id};}
  const vpn=(db.vpnBans||[]).find(b=>b.id===id);
  if(vpn)return {userId:vpn.userId||'',nick:vpn.nick||'',ip:vpn.ip||'',fingerprint:'',banId:id};
  const gb=(db.guestBans||[]).find(b=>b.id===id);
  if(gb)return {userId:'',nick:gb.nick||'',ip:gb.ip||'',fingerprint:'',banId:id};
  return null;
}
// v3.10.68 انتهاء الحظر المؤقت تلقائيا: مجدول + عند الدخول/الجلسة
function expireTimedBans(){
  const now=Date.now(); let changed=0; const restored=[];
  for(const b of securityStore().bans)
    if(b.active!==false&&b.expires&&b.expires<=now){b.active=false;b.unbannedAt=now;b.unbannedBy='انتهاء المدة';changed++;}
  const gbBefore=(db.guestBans||[]).length;
  db.guestBans=(db.guestBans||[]).filter(b=>!b.expires||b.expires>now);
  changed+=gbBefore-db.guestBans.length;
  for(const u of db.users){
    const timedExpired=(u.banned&&u.banExpires&&u.banExpires<=now)||
      (u.securityBannedUntil&&u.securityBannedUntil<=now&&u.banned&&(!u.banExpires||u.banExpires<=now));
    if(!timedExpired)continue;
    const permanent=securityStore().bans.some(b=>b.active!==false&&!b.expires&&b.values&&b.values.userId===u.id)||
      (db.vpnBans||[]).some(b=>b.active!==false&&b.userId===u.id);
    if(permanent)continue;
    const un=unbanAllLayers({nick:'السيستم'},{userId:u.id,nick:u.nick,ip:u.ip||'',fingerprint:u.fingerprint||''});
    restored.push(u); changed+=Math.max(1,un.total);
    modLog({nick:'السيستم'},'unban',u.nick+' · انتهت مدة الحظر المؤقت واتفك تلقائيا');
    notify(u.id,'ban','✅ انتهت مدة حظرك، أهلا بيك تاني');
  }
  if(changed)save();
  for(const u of restored){moderationNotice({nick:'السيستم'},u.nick,'unban',0,'انتهت مدة الحظر');broadcastBanStatus(u);}
  if(changed&&!restored.length)broadcastPresence();
  return changed;
}
function normSecurityText(text){
  return String(text||'').toLowerCase().normalize('NFKD')
    .replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[إأآ]/g,'ا').replace(/ة/g,'ه')
    .replace(/ى/g,'ي').replace(/(.)\1{2,}/g,'$1$1');
}
const INSULT_WORDS=['يا ابن الكلب','ابن الكلب','يا كلب','كلب ابن','يا حمار','يا خنزير','يا وسخ','وسخ','يا قذر','قذر','يا حقير','حقير','يا زباله','زباله','يا عرص','عرص','يا شرموط','شرموط','يا متناك','متناك','كس امك','كسمك','نيك امك','يلعن ابوك','يلعن امك','fuck you','motherfucker','bitch','asshole','bastard'];
function insultHit(text){
  const t=' '+normSecurityText(text).replace(/[^\p{L}\p{N}]+/gu,' ')+' ';
  const banned=(db.bannedWords||[]).map(x=>normSecurityText(x)).filter(Boolean);
  return [...INSULT_WORDS.map(normSecurityText),...banned].find(w=>w&&t.includes(' '+w+' '))||'';
}
function payloadScan(text){
  const t=String(text||''); const low=t.toLowerCase(); const reasons=[];
  const checks=[
    [/<\s*script\b|<\s*iframe\b|<\s*svg\b[^>]*\bon\w+\s*=|\bon(error|load|click|mouseover)\s*=|javascript\s*:|data\s*:\s*text\/html/i,'حمولة XSS أو سكربت'],
    [/\bunion\s+(all\s+)?select\b|\bdrop\s+table\b|\bor\s+1\s*=\s*1\b|'\s*or\s*'1'\s*=\s*'1|;\s*delete\s+from\b/i,'حمولة SQL مشبوهة'],
    [/\.\.\/|\.\.\\|\/etc\/passwd|%2e%2e%2f|%252e%252e/i,'محاولة عبور مسارات'],
    [/\b(wget|curl)\b[^\n]{0,120}\|\s*(sh|bash)|\brm\s+-rf\b|\bpowershell\b[^\n]{0,80}-enc|\bcmd\.exe\b/i,'أمر نظام مشبوه'],
    [/\{\{\s*.*\}\}|\$\{\s*.*\}|<%|%>/,'قالب حقن مشبوه'],
    [/data\s*:\s*(image\/svg\+xml|application\/x-msdownload|application\/octet-stream)/i,'ملف مدمج مشبوه'],
    [/https?:\/\/[^\s]+\.(exe|scr|bat|cmd|ps1|vbs|js|jar|apk|msi|dll)(\?|#|\s|$)/i,'رابط ملف تنفيذي'],
  ];
  for(const [re,label] of checks)if(re.test(t))reasons.push(label);
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t))reasons.push('حروف تحكم مخفية');
  return reasons;
}
function suspiciousLinkScan(text){
  const t=String(text||''); const reasons=[];
  const urls=t.match(/https?:\/\/[^\s]+/gi)||[];
  if(urls.length>=4)reasons.push('روابط كتير في رسالة واحدة');
  if(/(bit\.ly|tinyurl\.com|t\.co|rb\.gy|cutt\.ly|shorturl)/i.test(t))reasons.push('رابط مختصر يخفي الوجهة');
  if(/(verify|confirm|login|password|free|winner|prize|gift).{0,40}(account|password|gold|coins|login)/i.test(t)||
     /(اكسب|اربح|هديه مجانيه|دهب مجاني).{0,40}(باسورد|كلمه السر|سجل دخول|رابط)/i.test(normSecurityText(t)))
    reasons.push('رابط تصيد أو وعد جوائز مشبوه');
  if(/https?:\/\/\d{1,3}(\.\d{1,3}){3}/i.test(t))reasons.push('رابط بآي بي مباشر');
  return reasons;
}
function botScan(person,info){
  const ua=String((info&&info.userAgent)||''); const reasons=[]; let score=0;
  if(!ua){score+=20;reasons.push('من غير تعريف متصفح');}
  if(/headlesschrome|puppeteer|playwright|selenium|phantomjs|webdriver/i.test(ua)){score+=55;reasons.push('متصفح آلي أو Headless');}
  if(/\b(curl|wget|python-requests|python\/|go-http-client|okhttp|libwww|scrapy|httpclient)\b/i.test(ua)){score+=40;reasons.push('أداة طلبات آلية');}
  if(/\b(bot|crawler|spider|slurp|bingpreview)\b/i.test(ua)){score+=30;reasons.push('تعريف بوت أو زاحف');}
  if(info&&info.signals&&info.signals.webdriver){score+=55;reasons.push('إشارة أتمتة من المتصفح');}
  if(info&&info.signals&&info.signals.languages===0&&ua){score+=10;reasons.push('إشارات متصفح ناقصة');}
  const vpnExempt=isVpnExempt(person);
  if(info&&info.tor&&!vpnExempt){score+=35;reasons.push('اتصال Tor');}
  if(info&&info.proxyHeaders&&info.proxyHeaders.length&&!vpnExempt){score+=25;reasons.push('ترويسات بروكسي');}
  const sig=vpnExempt?null:vpnSignal(info); if(sig&&!info.tor){score+=30;reasons.push('إشارة VPN أو بروكسي');}
  return {score,reasons};
}
const securityVelocity=new Map();
function velocityHit(key,limit,windowMs){
  const now=Date.now(); let arr=(securityVelocity.get(key)||[]).filter(t=>now-t<windowMs);
  arr.push(now); securityVelocity.set(key,arr);
  if(securityVelocity.size>5000){
    for(const [k,v] of securityVelocity)if(!v.length||now-v[v.length-1]>3600000)securityVelocity.delete(k);
  }
  return arr.length;
}
function riskKey(person,info){
  const idn=securityIdentity(person,info);
  return idn.userId?'u:'+idn.userId:(idn.fingerprint?'d:'+idn.fingerprint:(idn.ip?'ip:'+idn.ip:'nick:'+idn.nick));
}
function addRisk(person,info,points,reasons,kind){
  const st=securityStore(),key=riskKey(person,info),now=Date.now();
  const old=st.risks[key]||{score:0,updatedAt:now,events:[]};
  const decay=Math.floor(Math.max(0,now-(old.updatedAt||now))/600000); // نقطة كل 10 دقايق هدوء
  const idn=securityIdentity(person,info);
  const rec={key,nick:idn.nick,userId:idn.userId,ip:idn.ip,fingerprint:idn.fingerprint,
    countryCode:idn.countryCode,region:idn.region,
    score:Math.max(0,Math.min(300,(old.score||0)-decay+points)),updatedAt:now,
    lastKind:kind||'',reasons:[...(reasons||[]),...(old.reasons||[])].slice(0,12),
    events:[{kind:kind||'',points,reasons:reasons||[],ts:now},...(old.events||[])].slice(0,20)};
  st.risks[key]=rec;
  const keys=Object.keys(st.risks);
  if(keys.length>2000)keys.sort((a,b)=>(st.risks[a].updatedAt||0)-(st.risks[b].updatedAt||0))
    .slice(0,keys.length-2000).forEach(k=>delete st.risks[k]);
  return rec;
}
function securityActionForScore(score){
  const x=securitySettings();
  if(score>=x.permBanAt)return 'permBan';
  if(score>=x.tempBanAt)return 'tempBan';
  if(score>=x.muteAt)return 'mute';
  if(score>=x.warnAt)return 'warn';
  return 'allow';
}
function applyRiskAction(person,info,rec,trigger,reasons){
  const x=securitySettings(),action=securityActionForScore(rec.score);
  if(!person||person.rank==='malik'||RANKS[person.rank]&&RANKS[person.rank].power>=80){
    if(action!=='allow')securityAlert(trigger,person,info,rec.score,reasons,'تنبيه إدارة فقط لرتبة إدارة');
    return {action:'allow',score:rec.score};
  }
  if(action==='mute'){
    person.mutedUntil=Date.now()+x.muteMin*60000;
    securityAlert(trigger,person,info,rec.score,reasons,'كتم '+x.muteMin+' دقيقة');
    save(); return {action,score:rec.score,message:'🛡️ الحماية كتمتك '+x.muteMin+' دقيقة بسبب تكرار المخالفة'};
  }
  if(action==='tempBan'||action==='permBan'){
    const type=banTypeForTrigger(trigger)||banTypeForTrigger('manual');
    if(type){
      const ban=createSecurityBan(null,type,person,info,{
        durationMin:action==='permBan'?0:x.tempBanMin,score:rec.score,evidence:reasons,
        reason:type.reason+' · درجة خطورة '+Math.round(rec.score)});
      return {action,score:rec.score,ban,message:securityBanMessage(ban)};
    }
    securityAlert(trigger,person,info,rec.score,reasons,'نوع الحظر التلقائي معطل من المالك أو الأونر');
    return {action:'warn',score:rec.score,message:'🛡️ الحماية وقفت المخالفة وسجلت تنبيه للإدارة'};
  }
  if(action==='warn')securityAlert(trigger,person,info,rec.score,reasons,'تحذير ووقف المخالفة');
  return {action,score:rec.score,message:action==='warn'?'🛡️ تحذير حماية: المخالفة اتوقفت، والتكرار هيوصل لكتم وحظر طبقي':''};
}
function assessSecurity(person,info,event,text,meta){
  meta=meta||{};
  if(!securitySettings().enabled||!person||person.rank==='malik')
    return {action:'allow',score:0,reasons:[]};
  if(securityWhitelisted(person,info))return {action:'allow',score:0,reasons:['قائمة بيضاء']};
  let points=0; const reasons=[]; let trigger=meta.trigger||'manual';
  const bot=botScan(person,info);
  if(bot.score){points+=bot.score;reasons.push(...bot.reasons);if(bot.score>=30)trigger='bot';}
  const payload=payloadScan(text);
  if(payload.length){points+=75;reasons.push(...payload);trigger='payload';}
  const links=suspiciousLinkScan(text);
  if(links.length){points+=Math.min(50,links.length*20);reasons.push(...links);if(trigger==='manual')trigger='spam';}
  if(meta.insult){points+=35;reasons.push('شتيمة أو إساءة: '+meta.insult);trigger='insult';}
  if(meta.spam){points+=meta.spam;reasons.push(meta.spamReason||'إغراق أو تكرار');trigger='spam';}
  if(meta.credential){points+=meta.credential;reasons.push('محاولات دخول فاشلة متكررة');trigger='credential';}
  if(meta.velocity){points+=meta.velocity;reasons.push(meta.velocityReason||'سرعة طلبات عالية');if(trigger==='manual')trigger='spam';}
  if(!points)return {action:'allow',score:0,reasons:[]};
  const rec=addRisk(person,info,points,reasons,trigger);
  const out=applyRiskAction(person,info,rec,trigger,reasons);
  return {...out,reasons,trigger,points};
}
function entrySecurity(person,info,event){
  if(!person||person.rank==='malik')return '';
  const ban=securityBanMatch(person,info);
  if(ban){
    securityAlert('evasion',person,info,100,['محاولة دخول رغم حظر '+ban.typeName],'منع دخول');
    return securityBanMessage(ban);
  }
  if(person.securityBannedUntil&&person.securityBannedUntil>Date.now())
    return '🛡️ حسابك موقوف مؤقتا من الحماية لحد '+new Date(person.securityBannedUntil).toLocaleString('ar-EG');
  const x=securitySettings();
  const idn=securityIdentity(person,info);
  const count=velocityHit('auth:'+(idn.fingerprint||idn.ip||idn.nick),x.authLimit,600000);
  const meta={};
  if(count>x.authLimit){meta.velocity=45;meta.velocityReason='محاولات دخول أو تسجيل سريعة';meta.trigger='credential';}
  const out=assessSecurity(person,info,event,'',meta);
  if(out.action==='tempBan'||out.action==='permBan')return out.message;
  return '';
}
function loginFailureSecurity(nick,info,target){
  const x=securitySettings();
  const person=target||{nick,rank:'member',id:''};
  const idn=securityIdentity(person,info);
  const byIp=velocityHit('loginfail-ip:'+(idn.ip||'unknown'),x.loginFailLimit,600000);
  const byDev=velocityHit('loginfail-dev:'+(idn.fingerprint||idn.ip||nick),x.loginFailLimit,600000);
  const byNick=velocityHit('loginfail-nick:'+String(nick||'').toLowerCase(),x.loginFailLimit*2,600000);
  const worst=Math.max(byIp,byDev,Math.ceil(byNick/2));
  if(worst<x.loginFailLimit)return '';
  // ما نحظرش حساب الضحية نفسه: الحظر على الآي بي وبصمة جهاز المهاجم بس
  const attacker={nick,rank:'guest',id:'guest-attacker-'+(idn.fingerprint||idn.ip||nick)};
  const out=assessSecurity(attacker,info,'login-fail','',{trigger:'credential',
    credential:worst>=x.loginFailLimit*2?90:55});
  return out.message||'🛡️ محاولات الدخول اتوقفت مؤقتا بسبب تكرار كلمة سر غلط';
}
function messageSecurity(ws,me,text,scope){
  if(!me||me.rank==='malik'||!securitySettings().enabled)return '';
  const info=ws._detectInfo||{ip:me.ip,fingerprint:me.fingerprint,countryCode:me.countryCode,region:me.region};
  const ban=securityBanMatch(me,info); if(ban)return securityBanMessage(ban);
  const insult=insultHit(text);
  const now=Date.now();
  me._secMsgTimes=(me._secMsgTimes||[]).filter(t=>now-t<10000); me._secMsgTimes.push(now);
  const norm=normSecurityText(text).trim();
  const repeated=norm&&me._secLastText===norm&&now-(me._secLastTextAt||0)<15000;
  if(norm){me._secLastText=norm;me._secLastTextAt=now;}
  const meta={};
  if(insult)meta.insult=insult;
  if(me._secMsgTimes.length>securitySettings().messageLimit){
    meta.spam=40;meta.spamReason='رسائل أسرع من حد الحماية';
  }else if(repeated&&norm.length>2){
    meta.spam=18;meta.spamReason='تكرار نفس الرسالة';
  }
  const payload=payloadScan(text),links=suspiciousLinkScan(text);
  if(!insult&&!meta.spam&&!payload.length&&!links.length)return '';
  const out=assessSecurity(me,info,'message-'+scope,text,meta);
  if(insult)return out.message||'🛡️ رسالتك اتوقفت عشان فيها إساءة، والتكرار هيوصل لكتم وحظر طبقي';
  if(payload.length)return out.message||'🛡️ الرسالة اتوقفت عشان فيها حمولة مشبوهة وسجلنا تنبيه للإدارة';
  if(links.length&&out.action!=='allow')return out.message||'🛡️ الرابط اتوقف للمراجعة عشان شكله مشبوه';
  if(meta.spam&&out.action!=='allow')return out.message||'🛡️ هدي شوية، الحماية وقفت الإغراق لحظة';
  return '';
}
function enforceSecurityByIp(ip,rec){
  if(!rec)return;
  for(const c of [...clients]){
    if(!c.user||c.user.ip!==ip||c.user.rank==='malik')continue;
    c.user.countryCode=rec.countryCode||c.user.countryCode;
    c.user.region=rec.regionName||rec.region||c.user.region;
    c.user.city=rec.city||c.user.city;
    const ban=securityBanMatch(c.user,{ip,fingerprint:c.user.fingerprint,
      countryCode:c.user.countryCode,region:c.user.region});
    if(ban)kickUser(c.user.id,'لقد تم حظرك',banPayload(c.user,ban.reason,ban.expires?Math.max(1,Math.ceil((ban.expires-Date.now())/60000)):0,ban.by));
  }
}

// v3.10.49: كل حظر مربوط بسجل كشف صاحبه (أسماء/دولة/منطقة/مدينة/جهاز/آي بي/بصمة)
function detectionForBan(values){
  values=values||{};
  const recs=db.detection||[];
  let rec=values.userId?recs.find(r=>r.kind==='member'&&r.userId===values.userId):null;
  if(!rec&&values.fingerprint)rec=recs.find(r=>(r.devices||[]).some(d=>d.fingerprint===values.fingerprint));
  if(!rec&&values.ip)rec=recs.slice().sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0))
    .find(r=>(r.devices||[]).some(d=>d.ip===values.ip));
  if(!rec&&values.nick)rec=recs.slice().sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0))
    .find(r=>(r.names||[]).some(n=>n.nick===values.nick));
  return rec||null;
}
function banDurationLabel(b){
  if(!b.expires)return 'دائم';
  const left=b.expires-Date.now();
  if(left<=0)return 'منتهي';
  const d=Math.floor(left/86400000),h=Math.floor(left%86400000/3600000),m=Math.floor(left%3600000/60000);
  return 'مؤقت · باقي '+(d?d+' يوم ':'')+(h?h+' ساعة ':'')+m+' دقيقة';
}
function banInfoFor(u){
  if(!u||u.rank==='guest'||!u.id)return null;
  const now=Date.now();
  const sec=securityStore().bans.find(b=>b.active!==false&&(!b.expires||b.expires>now)
    &&b.scopes&&b.scopes.includes('account')&&b.values&&b.values.userId===u.id);
  if(sec)return {typeName:sec.typeName||'حظر أمني',icon:sec.icon||'🚫',reason:sec.reason||'مخالفة قواعد الشات',
    durationLabel:banDurationLabel(sec),expires:sec.expires||0,ts:sec.ts||0};
  if(u.vpnBan)return {typeName:'حظر VPN/بروكسي',icon:'🛡️',
    reason:[u.vpnBan.source,u.vpnBan.reason].filter(Boolean).join(' · ')||'اتصال VPN أو بروكسي',
    durationLabel:'دائم',expires:0,ts:u.vpnBan.ts||0};
  if((u.securityBannedUntil||0)>now)return {typeName:'حظر أمني مؤقت',icon:'🛡️',reason:'إيقاف مؤقت من الحماية',
    durationLabel:banDurationLabel({expires:u.securityBannedUntil}),expires:u.securityBannedUntil,ts:0};
  if(u.banned)return {typeName:'حظر عضوية',icon:'🚫',reason:u.banReason||'عضوية محظورة من الإدارة',
    durationLabel:u.banExpires&&u.banExpires>Date.now()?modDurationLabel(Math.ceil((u.banExpires-Date.now())/60000)):'دائم',
    expires:u.banExpires||0,ts:u.bannedAt||0,by:u.banBy||'الإدارة'};
  return null;
}
function broadcastBanStatus(u){
  if(!u||!u.id)return;
  try{broadcastAll({type:'banStatus',user:publicUser(u)})}catch(e){}
  broadcastPresence();
}
function banView(b,kind){
  const values=b.values||{userId:b.userId||'',nick:b.nick||'',ip:b.ip||'',fingerprint:'',countryCode:'',region:''};
  const rec=detectionForBan(values);
  const view=rec?detectionView(rec,detectionOnlineIds()):null;
  const dev=view&&view.devices&&view.devices[0]?view.devices[0]:{};
  const user=values.userId?db.users.find(u=>u.id===values.userId):null;
  const cc=values.countryCode||dev.countryCode||(user&&user.countryCode)||'';
  return {...b,kind:kind||'security',values,
    nick:values.nick||b.nick||(view&&view.nick)||'غير معروف',
    reason:b.reason||'',by:b.by||'السيستم',durationLabel:banDurationLabel(b),
    countryCode:cc,countryName:countryNameAr(cc)||dev.countryName||'غير متاح',flag:flagEmoji(cc),
    region:values.region||dev.region||(user&&user.region)||'',city:dev.city||(user&&user.city)||'',
    device:dev.device||(user&&user.device)||'غير معروف',browser:dev.browser||'غير معروف',
    os:dev.os||'غير معروف',deviceType:dev.deviceType||'غير معروف',
    ip:values.ip||dev.ip||'',fingerprint:values.fingerprint||dev.fingerprint||'',
    imei:'غير متاح',names:view?view.names:[],namesCount:view?view.namesCount:0,
    linkedNames:view?view.linkedNames:[],detectionId:view?view.id:'',
    userId:values.userId||'',online:view?view.online:false};
}
function allBansView(q){
  const now=Date.now(); q=String(q||'').trim().toLowerCase();
  let rows=[
    ...securityStore().bans.filter(b=>b.active!==false&&(!b.expires||b.expires>now)).map(b=>banView(b,'security')),
    ...(db.vpnBans||[]).filter(b=>b.active!==false).map(b=>banView({...b,typeName:'حظر VPN/بروكسي',icon:'🛡️',
      scopes:['account','ip'],by:'السيستم',expires:0,reason:(b.reason||'VPN')+' · '+(b.source||'')},'vpn')),
    ...(db.guestBans||[]).filter(b=>b.reason!=='vpn'&&(!b.expires||b.expires>now)).map(b=>banView({...b,typeName:'حظر زائر',icon:'🚫',
      scopes:['account','ip'],expires:b.expires||0,reason:b.reason||'حظر زائر'},'guest')),
    ...db.users.filter(u=>u.banned)
      .map(u=>banView({id:'member-'+u.id,ts:u.bannedAt||u.lastSeen||u.created||0,typeName:'حظر عضوية',icon:'🚫',
        scopes:['account'],by:u.banBy||'الإدارة',expires:u.banExpires||0,reason:u.banReason||'عضوية محظورة',
        values:{userId:u.id,nick:u.nick,ip:u.ip||'',fingerprint:u.fingerprint||'',countryCode:u.countryCode||'',region:u.region||''}},'member')),
  ];
  // v3.10.68 تجميع طبقات نفس الشخص في كارت واحد بزر فك حظر واحد
  const layerName={security:'حظر أمني',vpn:'VPN',guest:'حظر زائر',member:'حظر عضوية'};
  const groups=new Map();
  for(const b of rows){
    const key=b.userId?'u:'+b.userId:('n:'+String(b.nick||'').toLowerCase()+'|'+(b.ip||''));
    if(!groups.has(key))groups.set(key,{...b,layers:[],banIds:[]});
    const g=groups.get(key);
    g.layers.push(layerName[b.kind]||b.kind); g.banIds.push(b.id);
    if((b.ts||0)>(g.ts||0)){const layers=g.layers,banIds=g.banIds;Object.assign(g,b,{layers,banIds});}
    if(!g.userId&&b.userId)g.userId=b.userId;
    if(!g.ip&&b.ip)g.ip=b.ip;
    if(!g.fingerprint&&b.fingerprint)g.fingerprint=b.fingerprint;
  }
  rows=[...groups.values()].map(g=>({...g,kind:'all',
    targetKind:g.userId?'member':'guest',
    layers:[...new Set(g.layers)]}));
  if(q)rows=rows.filter(b=>[b.nick,b.typeName,b.reason,b.by,b.ip,b.fingerprint,b.countryCode,b.countryName,
    b.region,b.city,b.device,b.browser,b.os,...(b.layers||[]),...(b.names||[]).map(n=>n.nick),...(b.linkedNames||[])]
    .join(' ').toLowerCase().includes(q));
  return rows.sort((a,b)=>(b.ts||0)-(a.ts||0)).slice(0,300);
}
function securityAdminView(me){
  const st=securityStore(),now=Date.now();
  return {settings:securitySettings(),banTypes:st.banTypes,
    bans:st.bans.filter(b=>b.active!==false&&(!b.expires||b.expires>now)).slice().reverse().slice(0,200).map(b=>banView(b,'security')),
    alerts:st.alerts.slice().reverse().slice(0,100),
    risks:Object.values(st.risks).sort((a,b)=>(b.score||0)-(a.score||0)).slice(0,100),
    whitelist:st.whitelist.filter(w=>w.active!==false).slice().reverse().slice(0,200),
    scopeLabels:SECURITY_SCOPE_LABEL,
    note:'الحماية طبقات قوية لكن مافيش نظام يقدر يضمن استحالة الدخول أو يكشف برنامج تجسس على جهاز العضو. بنكشف السلوك والحمولات والإشارات اللي وصلت للسيرفر، والإدارة تراجع التنبيهات وتفك الغلط أو تضيفه للقائمة البيضاء.'};
}
function canManageBanTypes(me){return !!me&&(me.rank==='malik'||me.rank==='owner')}
function securityAdminAction(me,req,res){
  const action=String(req.body.action||''),value=req.body.value;
  const myPower=RANKS[me.rank].power;
  if(action==='securitySettings'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'إعدادات الحماية وأنواع الحظر للمالك والأونر بس 👑'});
    const x=securitySettings();
    if(req.body.preset&&req.body.preset!=='custom')applySecurityPreset(String(req.body.preset));
    if(req.body.enabled!==undefined)x.enabled=!!req.body.enabled;
    for(const k of ['warnAt','muteAt','tempBanAt','permBanAt','muteMin','tempBanMin','loginFailLimit','authLimit','apiLimit','messageLimit'])
      if(req.body[k]!==undefined){x[k]=Number(req.body[k]);x.preset='custom';}
    securitySettings();
    modLog(me,'setSecuritySettings','وضع '+x.preset+' · تحذير '+x.warnAt+' · كتم '+x.muteAt+' · مؤقت '+x.tempBanAt+' · دائم '+x.permBanAt);
    securityAlert('settings',me,req._secInfo||{},0,['تغيير إعدادات الحماية'],'حفظ إعدادات');
    save(); return res.json({ok:true,security:securityAdminView(me)});
  }
  if(action==='banTypeSave'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'إضافة وتعديل أنواع الحظر للمالك والأونر بس 👑'});
    const st=securityStore();
    const existing=req.body.id?banTypeById(req.body.id):null;
    if(req.body.id&&!existing)return res.status(404).json({error:'نوع الحظر ده مش موجود'});
    if(!existing&&st.banTypes.length>=100)return res.status(400).json({error:'وصلت لحد أنواع الحظر، احذف نوع الأول'});
    const type=cleanBanType({...req.body,createdBy:me.nick,updatedBy:me.nick},existing||{});
    if(!type.name)return res.status(400).json({error:'اكتب اسم نوع الحظر'});
    if(existing)Object.assign(existing,type);else st.banTypes.push(type);
    modLog(me,'banTypeSave',type.name+' · '+type.scopes.map(x=>SECURITY_SCOPE_LABEL[x]).join('+')+' · '+(type.enabled?'شغال':'معطل'));
    save(); return res.json({ok:true,type,security:securityAdminView(me)});
  }
  if(action==='banTypeToggle'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'تعطيل أنواع الحظر للمالك والأونر بس 👑'});
    const type=banTypeById(value||req.body.id);
    if(!type)return res.status(404).json({error:'نوع الحظر ده مش موجود'});
    type.enabled=req.body.enabled!==undefined?!!req.body.enabled:!type.enabled;
    type.updatedBy=me.nick;type.updatedAt=Date.now();
    modLog(me,'banTypeToggle',type.name+' · '+(type.enabled?'شغال':'معطل'));save();
    return res.json({ok:true,type,security:securityAdminView(me)});
  }
  if(action==='banTypeDelete'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'حذف أنواع الحظر للمالك والأونر بس 👑'});
    const type=banTypeById(value||req.body.id);
    if(!type)return res.status(404).json({error:'نوع الحظر ده مش موجود'});
    if(type.system)return res.status(403).json({error:'النوع الأساسي ما بيتحذفش، عطّله بس عشان تقدر ترجعه'});
    if(req.body.confirm!==true)return res.status(400).json({error:'أكد حذف نوع الحظر الأول'});
    securityStore().banTypes=securityStore().banTypes.filter(x=>x.id!==type.id);
    modLog(me,'banTypeDelete',type.name);save();
    return res.json({ok:true,security:securityAdminView(me)});
  }
  if(action==='securityApplyBan'){
    const type=banTypeById(req.body.typeId||value);
    if(!type)return res.status(404).json({error:'اختار نوع حظر موجود'});
    if(!type.enabled)return res.status(403).json({error:'نوع الحظر ده معطل من المالك أو الأونر'});
    if(myPower<type.minPower)return res.status(403).json({error:'نوع الحظر ده محتاج رتبة أعلى من رتبتك'});
    const countryCode=String(req.body.countryCode||'').toUpperCase().slice(0,2);
    const region=String(req.body.region||'').trim().slice(0,80);
    let person=findPerson(req.body.targetId,req.body.targetNick);
    if(!person&&(type.scopes.includes('country')||type.scopes.includes('region'))){
      if(type.scopes.includes('country')&&!/^[A-Z]{2}$/.test(countryCode))
        return res.status(400).json({error:'اكتب كود دولة صح من حرفين زي EG أو SA'});
      if(type.scopes.includes('region')&&!region&&!countryCode)
        return res.status(400).json({error:'اكتب المنطقة أو كود الدولة'});
      person={nick:countryCode?'دولة '+countryCode:'منطقة '+region,rank:'guest',id:''};
    }
    if(!person)return res.status(404).json({error:'العضو أو الزائر مش موجود دلوقتي'});
    if(person.rank==='malik')return res.status(403).json({error:'المالك محمي ومحدش يقدر يحظره 👑'});
    if(person.rank&&RANKS[person.rank]&&RANKS[person.rank].power>=myPower&&me.rank!=='malik')
      return res.status(403).json({error:'ما تقدرش تحظر رتبة زيك أو أعلى منك'});
    const info={ip:req.body.ip||person.ip||'',fingerprint:req.body.fingerprint||person.fingerprint||'',
      countryCode:countryCode||person.countryCode||'',region:region||person.region||''};
    const ban=createSecurityBan(me,type,person,info,{countryCode:info.countryCode,region:info.region,
      reason:String(req.body.reason||type.reason).slice(0,200),
      durationMin:req.body.durationMin!==undefined?Math.max(0,Number(req.body.durationMin)||0):undefined,
      evidence:['تطبيق يدوي من '+me.nick]});
    if(person&&person.id&&person.rank!=='guest')broadcastBanStatus(person);
    return res.json({ok:true,targetNick:person.nick,ban,security:securityAdminView(me)});
  }
  if(action==='securityUnban'){
    const ban=securityStore().bans.find(b=>b.id===String(value||req.body.id||''));
    if(!ban)return res.status(404).json({error:'الحظر الأمني ده مش موجود'});
    const type=banTypeById(ban.typeId);
    if(me.rank!=='malik'&&type&&myPower<type.minPower)
      return res.status(403).json({error:'فك النوع ده محتاج رتبة أعلى'});
    const _un=unbanAllLayers(me,unbanIdentityFromBanId(ban.id));
    modLog(me,'unban',(_un.nick||'')+' · اتفكت '+_un.total+' طبقة حظر (أمني '+_un.cleared.security+' · VPN '+_un.cleared.vpn+' · زائر '+_un.cleared.guest+' · حساب '+_un.cleared.account+')');
    save(); moderationNotice(me,_un.nick,'unban',0,'');
    if(_un.user){notify(_un.user.id,'ban','✅ '+me.nick+' فك حظرك، أهلا بيك تاني');broadcastBanStatus(_un.user);}else broadcastPresence();
    return res.json({ok:true,targetNick:_un.nick,cleared:_un.cleared,security:securityAdminView(me)});
  }

  if(action==='securityExtendBan'||action==='securityChangeBanType'){
    const ban=securityStore().bans.find(b=>b.id===String(value||req.body.id||''));
    if(!ban||ban.active===false)return res.status(404).json({error:'الحظر الأمني ده مش موجود أو اتفك'});
    const oldType=banTypeById(ban.typeId);
    if(me.rank!=='malik'&&oldType&&myPower<oldType.minPower)
      return res.status(403).json({error:'تعديل النوع ده محتاج رتبة أعلى'});
    if(action==='securityExtendBan'){
      const addMin=Math.floor(Number(req.body.addMin)||0);
      if(req.body.permanent===true){ban.expires=0;}
      else{
        if(addMin<=0||addMin>525600)return res.status(400).json({error:'اكتب مدة تمديد صح بالدقائق'});
        ban.expires=(ban.expires&&ban.expires>Date.now()?ban.expires:Date.now())+addMin*60000;
      }
      ban.updatedAt=Date.now();ban.extendedBy=me.nick;
      const u=ban.values&&ban.values.userId?db.users.find(x=>x.id===ban.values.userId):null;
      if(u&&ban.scopes.includes('account')){u.securityBannedUntil=ban.expires||0;if(!ban.expires)u.banned=true;}
      modLog(me,'securityBan','تمديد حظر '+((ban.values&&ban.values.nick)||'')+' · '+(ban.expires?'لحد '+new Date(ban.expires).toLocaleString('ar-EG'):'دائم'));
    }else{
      const type=banTypeById(req.body.typeId);
      if(!type)return res.status(404).json({error:'اختار نوع حظر موجود'});
      if(!type.enabled)return res.status(403).json({error:'نوع الحظر ده معطل من المالك أو الأونر'});
      if(myPower<type.minPower)return res.status(403).json({error:'نوع الحظر ده محتاج رتبة أعلى من رتبتك'});
      ban.typeId=type.id;ban.typeName=type.name;ban.icon=type.icon;ban.scopes=type.scopes.slice();
      if(req.body.reason)ban.reason=String(req.body.reason).slice(0,200);
      ban.expires=type.durationMin>0?Date.now()+type.durationMin*60000:0;
      ban.updatedAt=Date.now();ban.changedBy=me.nick;
      const u=ban.values&&ban.values.userId?db.users.find(x=>x.id===ban.values.userId):null;
      if(u){u.securityBannedUntil=ban.scopes.includes('account')?(ban.expires||0):0;
        if(ban.scopes.includes('account')&&!ban.expires)u.banned=true;}
      for(const c of [...clients])if(c.user&&c.user.rank!=='malik'
        &&securityBanMatch(c.user,{ip:c.user.ip,fingerprint:c.user.fingerprint,
          countryCode:c.user.countryCode,region:c.user.region}))
        kickUser(c.user.id,'لقد تم حظرك',banPayload(c.user,ban.reason,ban.expires?Math.max(1,Math.ceil((ban.expires-Date.now())/60000)):0,ban.by));
      modLog(me,'securityBan','تغيير نوع حظر '+((ban.values&&ban.values.nick)||'')+' إلى '+type.name);
    }
    save();
    const _eu=ban.values&&ban.values.userId?db.users.find(x=>x.id===ban.values.userId):null;
    if(_eu)broadcastBanStatus(_eu);else broadcastPresence();
    return res.json({ok:true,targetNick:(ban.values&&ban.values.nick)||'',ban:banView(ban,'security'),security:securityAdminView(me)});
  }
  if(action==='securityWhitelistAdd'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'القائمة البيضاء للمالك والأونر بس 👑'});
    const kind=['account','ip','device'].includes(req.body.kind)?req.body.kind:'account';
    const val=String(req.body.value||'').trim().slice(0,120);
    if(!val)return res.status(400).json({error:'اكتب الحساب أو الآي بي أو بصمة الجهاز'});
    const item={id:crypto.randomUUID(),kind,value:val,nick:String(req.body.nick||'').slice(0,60),
      note:String(req.body.note||'').slice(0,160),by:me.nick,ts:Date.now(),active:true};
    securityStore().whitelist.push(item);
    modLog(me,'securityWhitelist','إضافة '+kind+' · '+val);save();
    return res.json({ok:true,item,security:securityAdminView(me)});
  }
  if(action==='securityWhitelistRemove'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'القائمة البيضاء للمالك والأونر بس 👑'});
    const item=securityStore().whitelist.find(w=>w.id===String(value||req.body.id||''));
    if(!item)return res.status(404).json({error:'عنصر القائمة البيضاء مش موجود'});
    item.active=false;item.removedBy=me.nick;item.removedAt=Date.now();
    modLog(me,'securityWhitelist','شيل '+item.kind+' · '+item.value);save();
    return res.json({ok:true,security:securityAdminView(me)});
  }
  if(action==='securityResolveAlert'){
    const alert=securityStore().alerts.find(a=>a.id===String(value||req.body.id||''));
    if(!alert)return res.status(404).json({error:'التنبيه مش موجود'});
    alert.resolved=true;alert.resolvedBy=me.nick;alert.resolvedAt=Date.now();save();
    return res.json({ok:true,security:securityAdminView(me)});
  }
  if(action==='securityClearRisk'){
    if(!canManageBanTypes(me))return res.status(403).json({error:'تصفير درجة الخطورة للمالك والأونر بس 👑'});
    const key=String(value||req.body.key||'');
    if(securityStore().risks[key])delete securityStore().risks[key];
    modLog(me,'securityWhitelist','تصفير خطورة '+key);save();
    return res.json({ok:true,security:securityAdminView(me)});
  }
  return res.status(400).json({error:'إجراء حماية مش معروف'});
}

// ===== استرجاع عضوية المالك لو اتسرقت =====
function ownerRecoveryState(u){
  u.recoveryCodes=Array.isArray(u.recoveryCodes)?u.recoveryCodes:[];
  u.knownFingerprints=Array.isArray(u.knownFingerprints)?u.knownFingerprints:[];
  u.loginAlerts=Array.isArray(u.loginAlerts)?u.loginAlerts:[];
  u.ownerLock=Object.assign({enabled:true,failed:0,lockedUntil:0,threshold:5,lockMin:15},u.ownerLock||{});
  return u.ownerLock;
}
function ownerRecoveryStatus(u){
  const lock=ownerRecoveryState(u);
  return {codesTotal:u.recoveryCodes.length,
    codesLeft:u.recoveryCodes.filter(c=>!c.usedAt).length,
    codesCreatedAt:Math.max(0,...u.recoveryCodes.map(c=>c.createdAt||0)),
    lock:{enabled:lock.enabled!==false,failed:lock.failed||0,lockedUntil:lock.lockedUntil||0,
      threshold:lock.threshold||5,lockMin:lock.lockMin||15},
    loginAlerts:u.loginAlerts.slice().reverse().slice(0,30),
    sessions:(db.sessions||[]).filter(x=>x.userId===u.id&&x.expires>Date.now())
      .sort((a,b)=>(b.lastUsed||b.created||0)-(a.lastUsed||a.created||0))
      .map(x=>({id:x.id||'',created:x.created||0,lastUsed:x.lastUsed||x.created||0,expires:x.expires||0,
        ip:x.ip||'',device:x.device||'',countryCode:x.countryCode||'',region:x.region||'',
        fingerprint:x.fingerprint?String(x.fingerprint).slice(0,8)+'…':''}))};
}
function makeRecoveryCode(){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part=()=>[...crypto.randomBytes(4)].map(b=>alphabet[b%alphabet.length]).join('');
  return 'FLASH-'+part()+'-'+part()+'-'+part();
}
function normRecoveryCode(code){return String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function ownerLoginLockMessage(u){
  const lock=ownerRecoveryState(u);
  if(lock.enabled!==false&&lock.lockedUntil>Date.now())
    return '🔐 دخول المالك مقفول مؤقتا بعد محاولات فاشلة لحد '+
      new Date(lock.lockedUntil).toLocaleString('ar-EG')+
      '. لو العضوية اتسرقت استخدم كود استرجاع من «استرجاع المالك» وده هيلغي كل الجلسات';
  return '';
}
function ownerLoginFailed(u,info){
  const lock=ownerRecoveryState(u); lock.failed=(lock.failed||0)+1;
  const alert={kind:'failed-login',ts:Date.now(),ip:(info&&info.ip)||'',
    device:(info&&info.device)||'',countryCode:(info&&info.countryCode)||'',region:(info&&info.region)||''};
  u.loginAlerts.push(alert);u.loginAlerts=u.loginAlerts.slice(-100);
  if(lock.enabled!==false&&lock.failed>=(lock.threshold||5)){
    lock.lockedUntil=Date.now()+(lock.lockMin||15)*60000;lock.failed=0;
    securityAlert('owner-lock',u,info,80,['محاولات دخول مالك فاشلة متكررة'],'قفل دخول المالك مؤقتا');
  }else securityAlert('owner-failed-login',u,info,45,['كلمة سر مالك غلط'],'تنبيه');
  notify(u.id,'security','🔐 محاولة دخول فاشلة لعضوية المالك من '+(alert.device||'جهاز غير معروف'));
  modLog({nick:'السيستم'},'ownerRecovery','محاولة دخول مالك فاشلة');
  save();
}
function ownerLoginSucceeded(u,info){
  const lock=ownerRecoveryState(u); lock.failed=0;lock.lockedUntil=0;
  const fp=info&&info.fingerprint;
  const isNew=!!fp&&!u.knownFingerprints.includes(fp);
  if(fp&&isNew){u.knownFingerprints.push(fp);u.knownFingerprints=u.knownFingerprints.slice(-20);}
  const alert={kind:isNew?'new-device':'login',ts:Date.now(),ip:(info&&info.ip)||'',
    device:(info&&info.device)||'',countryCode:(info&&info.countryCode)||'',region:(info&&info.region)||''};
  u.loginAlerts.push(alert);u.loginAlerts=u.loginAlerts.slice(-100);
  notify(u.id,'security',isNew?'🔐 دخول المالك من جهاز جديد: '+(alert.device||'جهاز غير معروف')+' — لو مش انت استخدم كود الاسترجاع فورا':'🔐 تم دخول عضوية المالك');
  if(isNew)securityAlert('owner-new-device',u,info,35,['دخول مالك من بصمة جهاز جديدة'],'تنبيه مالك');
  save();
}
function pruneDetection(){
  db.detection=db.detection||[];
  const cut=Date.now()-detectionSettings().retentionDays*86400000;
  db.detection=db.detection.filter(r=>
    (r.kind==='member'&&!r.accountDeleted&&db.users.some(u=>u.id===r.userId))||(r.lastSeen||0)>=cut);
  if(db.detection.length>3000)
    db.detection=db.detection.slice().sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0)).slice(0,3000);
}
const DETECT_ENTRY={claim:1,register:1,login:1,guest:1,restore:1,join:1};
function recordDetection(u,req,event,infoIn){
  if(!u||!u.id)return null;
  const info=infoIn||captureConn(u,req)||clientInfo(req);
  db.detection=db.detection||[];
  const kind=u.rank==='guest'?'guest':'member';
  let rec=kind==='member'
    ? db.detection.find(r=>r.kind==='member'&&r.userId===u.id)
    : db.detection.find(r=>r.kind==='guest'&&r.deviceKey===info.deviceKey);
  const now=Date.now();
  if(!rec){
    rec={id:crypto.randomUUID(),kind,userId:kind==='member'?u.id:'',deviceKey:info.deviceKey,
      names:[],devices:[],events:[],entries:0,logouts:0,
      firstSeen:kind==='member'?(u.created||now):now,lastSeen:now,lastEntry:0,lastLogout:0,lastDisconnect:0,
      rank:u.rank,accountDeleted:false,seeded:false};
    db.detection.push(rec);
  }
  rec.rank=u.rank; rec.accountDeleted=false;
  if(kind==='guest'&&u.id){rec.guestIds=[...new Set([...(rec.guestIds||[]),u.id])].slice(-20);}
  if(kind==='member'&&u.created&&u.created<rec.firstSeen)rec.firstSeen=u.created;
  let nameRec=rec.names.find(n=>n.nick===u.nick);
  if(!nameRec){nameRec={nick:u.nick,first:now,last:now,count:0};rec.names.push(nameRec);
    if(rec.names.length>30)rec.names=rec.names.slice(-30);}
  const lastEv=rec.events[rec.events.length-1];
  const dedupe=DETECT_ENTRY[event]&&lastEv&&DETECT_ENTRY[lastEv.type]
    &&now-lastEv.ts<120000&&lastEv.deviceKey===info.deviceKey&&lastEv.nick===u.nick;
  nameRec.last=now; if(!dedupe)nameRec.count++;
  let dev=rec.devices.find(x=>x.deviceKey===info.deviceKey);
  if(!dev){dev={deviceKey:info.deviceKey,first:now,last:now,count:0};rec.devices.push(dev);
    if(rec.devices.length>20)rec.devices=rec.devices.slice(-20);}
  Object.assign(dev,{ip:info.ip||dev.ip||'',device:info.device,browser:info.browser,os:info.os,
    deviceType:info.deviceType,fingerprint:info.fingerprint||dev.fingerprint||'',
    region:info.region||dev.region||'',city:info.city||dev.city||'',timezone:info.timezone||dev.timezone||'',
    language:info.language||dev.language||'',userAgent:info.userAgent||dev.userAgent||'',last:now});
  if(info.countryCode){dev.countryCode=info.countryCode;dev.countryName=info.countryName;
    dev.countrySource=info.countrySource;}
  else if(!dev.countryCode){dev.countryCode='';dev.countryName='';dev.countrySource=info.countrySource;}
  if(!dedupe)dev.count++;
  rec.lastSeen=now;
  if(DETECT_ENTRY[event]){rec.lastEntry=now;if(!dedupe)rec.entries++;}
  if(event==='logout'||event==='forceLogout'){rec.lastLogout=now;rec.logouts++;}
  if(event==='disconnect')rec.lastDisconnect=now;
  if(!dedupe){
    rec.events.push({type:event,nick:u.nick,ts:now,ip:info.ip,deviceKey:info.deviceKey,
      countryCode:dev.countryCode||'',countrySource:dev.countrySource||''});
    if(rec.events.length>40)rec.events=rec.events.slice(-40);
  }
  const _sig=vpnSignal(info); if(_sig)dev.vpnSource=_sig.source+' · '+_sig.reason;
  if(info.ip)geoLookup(info.ip);
  pruneDetection(); save();
  return rec;
}
function detectionOnlineIds(){
  return new Set([...clients].filter(c=>c.user).map(c=>c.user.id));
}
function detectionView(rec,onlineIds){
  const user=rec.kind==='member'?db.users.find(u=>u.id===rec.userId):null;
  const keys=new Set((rec.devices||[]).map(d=>d.deviceKey));
  const linkedNames=[];
  for(const other of (db.detection||[])){
    if(other.id===rec.id)continue;
    if((other.devices||[]).some(d=>keys.has(d.deviceKey)))
      for(const n of (other.names||[]))
        if(!linkedNames.includes(n.nick))linkedNames.push(n.nick);
  }
  const online=rec.kind==='member'
    ? onlineIds.has(rec.userId)
    : [...guests.values()].some(g=>onlineIds.has(g.id)
        &&(rec.names||[]).some(n=>n.nick===g.nick));
  return {id:rec.id,kind:rec.kind,userId:rec.userId||'',
    nick:user?user.nick:((rec.names[rec.names.length-1]||{}).nick||'غير معروف'),
    rank:user?user.rank:(rec.rank||'guest'),
    rankDisplay:user?rankDisplay(user):(rec.kind==='guest'?'زائر':rankDisplay({rank:rec.rank||'member',points:0})),
    banned:!!(user&&user.banned)||!!banInfoForDetection(rec,user),banInfo:banInfoForDetection(rec,user),muted:!!(user&&(user.mutedUntil||0)>Date.now()),accountDeleted:!!rec.accountDeleted,online,
    names:rec.names||[],namesCount:(rec.names||[]).length,linkedNames:linkedNames.slice(0,20),
    devices:(rec.devices||[]).slice().sort((a,b)=>(b.last||0)-(a.last||0)).map(d=>({
      ip:d.ip||'',countryCode:d.countryCode||'',countryName:d.countryName||'غير متاح',
      flag:flagEmoji(d.countryCode),countrySource:d.countrySource||'غير متاح',
      device:d.device||'غير معروف',browser:d.browser||'غير معروف',os:d.os||'غير معروف',
      deviceType:d.deviceType||'غير معروف',region:d.region||'',city:d.city||'',
      fingerprint:d.fingerprint||'',imei:'غير متاح',timezone:d.timezone||'غير متاح',
      language:d.language||'غير متاح',vpnSource:d.vpnSource||'',first:d.first||0,last:d.last||0,count:d.count||0})),
    events:(rec.events||[]).slice(-15).reverse(),
    entries:rec.entries||0,logouts:rec.logouts||0,
    firstSeen:rec.firstSeen||0,lastSeen:rec.lastSeen||0,
    lastEntry:rec.lastEntry||0,lastLogout:rec.lastLogout||0,
    lastDisconnect:rec.lastDisconnect||0,seeded:!!rec.seeded};
}
function banInfoForDetection(rec,user){
  if(user)return banInfoFor(user);
  if(!rec)return null;
  const now=Date.now(),nick=(rec.names&&rec.names.length?rec.names[rec.names.length-1].nick:'')||'';
  const ips=new Set((rec.devices||[]).map(d=>d.ip).filter(Boolean));
  const sec=securityStore().bans.find(b=>b.active!==false&&(!b.expires||b.expires>now)&&b.values
    &&((nick&&b.values.nick===nick)||(b.values.ip&&ips.has(b.values.ip))));
  if(sec)return {typeName:sec.typeName||'حظر أمني',icon:sec.icon||'🚫',reason:sec.reason||'مخالفة قواعد الشات',
    durationLabel:banDurationLabel(sec),expires:sec.expires||0,ts:sec.ts||0};
  const vb=(db.vpnBans||[]).find(b=>b.active!==false&&((nick&&b.nick===nick)||(b.ip&&ips.has(b.ip))));
  if(vb)return {typeName:'حظر VPN/بروكسي',icon:'🛡️',reason:[vb.source,vb.reason].filter(Boolean).join(' · '),
    durationLabel:'دائم',expires:0,ts:vb.ts||0};
  const gb=(db.guestBans||[]).find(b=>(nick&&b.nick===nick)||(b.ip&&ips.has(b.ip)));
  if(gb)return {typeName:gb.reason==='vpn'?'حظر VPN/بروكسي':'حظر زائر',icon:'🚫',
    reason:gb.reason==='vpn'?'اتصال VPN أو بروكسي':'حظر بقرار الإدارة',durationLabel:'دائم',expires:0,ts:gb.ts||0};
  return null;
}
// v3.10.51: الكشف يرجع للسجل المحفوظ حتى لو العضو أو الزائر خرج أو السيرفر اتنشر،
// بالمعرف الثابت الأول وبعدين بالاسم، ومش بيقول مش موجود إلا لو مافيش سجل أصلا.
function findDetectionRecord(id,nick,person){
  id=String(id||'');nick=cleanNick(nick||(person&&person.nick)||'');
  const recs=(db.detection||[]).slice().sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0));
  if(id){
    const byId=recs.find(r=>r.id===id||r.userId===id||(r.guestIds||[]).includes(id));
    if(byId)return byId;
  }
  if(person&&person.rank!=='guest'&&person.id){
    const byUser=recs.find(r=>r.kind==='member'&&r.userId===person.id);
    if(byUser)return byUser;
  }
  if(person&&person.deviceKey){
    const byDev=recs.find(r=>r.deviceKey===person.deviceKey
      &&(!nick||(r.names||[]).some(n=>n.nick===nick)));
    if(byDev)return byDev;
  }
  if(nick)return recs.find(r=>(r.names||[]).some(n=>n.nick===nick))||null;
  return null;
}
function personFromDetection(rec){
  if(!rec)return null;
  const row=detectionView(rec,detectionOnlineIds());
  const user=rec.kind==='member'?db.users.find(u=>u.id===rec.userId):null;
  if(user)return user;
  const dev=(row.devices&&row.devices[0])||{};
  return {id:rec.userId||'',nick:row.nick,rank:row.rank||'guest',points:0,gold:0,gems:0,
    avatar:'',cover:'',bio:'',statusText:'',created:rec.firstSeen||0,lastSeen:rec.lastSeen||0,
    ip:dev.ip||'',countryCode:dev.countryCode||'',region:dev.region||'',city:dev.city||'',
    fingerprint:dev.fingerprint||'',device:dev.device||'',banned:!!row.banInfo,
    banReason:row.banInfo?row.banInfo.reason:'',_fromDetection:true,_banInfo:row.banInfo};
}
function searchDetection(q,kind,limit){
  q=String(q||'').trim().toLowerCase(); kind=String(kind||'all');
  const onlineIds=detectionOnlineIds();
  let rows=(db.detection||[]).map(r=>detectionView(r,onlineIds));
  if(kind==='member'||kind==='guest')rows=rows.filter(r=>r.kind===kind);
  if(kind==='online')rows=rows.filter(r=>r.online);
  if(kind==='offline')rows=rows.filter(r=>!r.online);
  if(q)rows=rows.filter(r=>{
    const hay=[r.nick,r.rank,r.rankDisplay,
      ...(r.names||[]).map(n=>n.nick),
      ...(r.devices||[]).flatMap(d=>[d.ip,d.countryCode,d.countryName,d.region,d.city,d.fingerprint,d.device,d.browser,d.os,d.timezone,d.language,d.vpnSource])]
      .join(' ').toLowerCase();
    return hay.includes(q);});
  rows.sort((a,b)=>(b.online-a.online)||((b.lastSeen||0)-(a.lastSeen||0)));
  return {rows:rows.slice(0,Math.min(200,Math.max(1,Number(limit)||100))),total:rows.length,
    settings:detectionSettings(),
    note:'الأسماء المرتبطة معناها نفس بصمة الجهاز والشبكة تقريبا، ومش إثبات قاطع إنها نفس الشخص (شبكة مشتركة ممكن تجمع ناس مختلفة).'};
}
function cleanNick(n) { return String(n || '').trim().slice(0, 30); }
function publicRooms() {
  return db.rooms.map(r => ({ id: r.id, name: r.name, topic: r.topic || '', desc: r.desc || ROOM_DESCS[r.name] || 'غرفة دردشة عربية، نورتنا بوجودك',
    online: (typeof roomClients !== 'undefined' && roomClients.get(r.id)) ? roomClients.get(r.id).size : [...clients].filter(c => c.user && c.room === r.id).length,
    locked: !!r.passHash, closed: !!r.closed, theme:r.theme||'default', slowMode:r.slowMode||0, pinned:(db.pinned||{})[r.id]||null }));
}
function unreadNotifCount(userId){return db.notifications.filter(n=>n.userId===userId&&!n.read).length}
function incomingFriendCount(userId){return db.friends.filter(f=>f.b===userId&&f.status==='pending').length}
function notify(userId, kind, text, meta) {
  if (!userId || String(userId).startsWith('guest-')) return;
  const _nu=userById(userId); if(_nu&&_nu.notifEnabled===false)return;
  const n = { id: crypto.randomUUID(), userId, kind, text, read: false, ts: Date.now(), ...(meta||{}) };
  db.notifications.push(n);
  if (db.notifications.length > 3000) db.notifications = db.notifications.slice(-3000);
  save();
  const counts={unread:unreadNotifCount(userId),friendPending:incomingFriendCount(userId)};
  for (const c of clients) if (c.user && c.user.id === userId) send(c, { type: 'notification', notification: n, ...counts });
}
function forcedIgnoreBetween(aId,bId){
  return (db.forcedIgnores||[]).find(x=>x.active!==false
    &&((x.aId===aId&&x.bId===bId)||(x.aId===bId&&x.bId===aId)))||null;
}
function forcedIgnoreIdsFor(id){
  return (db.forcedIgnores||[]).filter(x=>x.active!==false&&(x.aId===id||x.bId===id))
    .map(x=>x.aId===id?x.bId:x.aId);
}
function normalIgnore(aId,bId){return db.blocks.some(x=>x.a===aId&&x.b===bId)}
function isBlocked(aId, bId) {
  return normalIgnore(aId,bId) || !!forcedIgnoreBetween(aId,bId);
}
// v3.10.69 رسالة دقيقة: التجاهل العادي غير الإجباري غير الكتم غير الحظر
function ignoreError(me,target){
  if(!me||!target||me.id===target.id)return '';
  if(forcedIgnoreBetween(me.id,target.id))
    return '🔒 في تجاهل إجباري من الإدارة بينك وبين '+target.nick+'، فكه من الإدارة بس';
  if(normalIgnore(target.id,me.id))
    return '🚫 '+target.nick+' متجاهلك تجاهل عادي من عنده، مش هيوصله منك همس ولا خاص ولا هدية لحد ما يفك التجاهل';
  if(normalIgnore(me.id,target.id))
    return '🚫 انت متجاهل '+target.nick+' تجاهل عادي، فك التجاهل الأول من إدارة التجاهل';
  return '';
}
function sendIgnoreUpdate(uid){
  for(const c of clients)if(c.user&&c.user.id===uid)
    send(c,{type:'ignoreUpdate',forcedIgnoreIds:forcedIgnoreIdsFor(uid),
      blockedIds:db.blocks.filter(x=>x.a===uid).map(x=>x.b)});
}
// v3.10.69 فك الكتم من كل الطبقات: عضوية + نسخة زائر بنفس المعرف + عدّادات الإزعاج
function unmuteAllLayers(target){
  let cleared=0;
  if(target.mutedUntil){target.mutedUntil=0;cleared++;}
  const g=guests.get(target.id);
  if(g&&g!==target&&g.mutedUntil){g.mutedUntil=0;cleared++;}
  target._msgTimes=[];target._lastText='';target._lastTextAt=0;
  return cleared;
}
// v3.10.69 انتهاء الكتم المؤقت تلقائيا زي الحظر: مجدول + عند كل رسالة
function expireTimedMutes(){
  const now=Date.now();const restored=[];
  for(const u of [...db.users,...guests.values()]){
    if(u.mutedUntil&&u.mutedUntil<=now){u.mutedUntil=0;u._msgTimes=[];restored.push(u);}
  }
  if(!restored.length)return 0;
  save();
  for(const u of restored){
    if(u.rank!=='guest')notify(u.id,'mute','🔊 انتهت مدة كتمك، تقدر تتكلم وتهمس وتبعت خاص وهدايا');
    moderationNotice({nick:'السيستم'},u.nick,'unmute',0,'انتهت مدة الكتم');
    broadcastBanStatus(u);
  }
  return restored.length;
}
function areFriends(aId, bId) {
  return db.friends.some(f => f.status === 'accepted' &&
    ((f.a === aId && f.b === bId) || (f.a === bId && f.b === aId)));
}
// v3.10.2 هوية ثابتة: العضو والزائر يتلاقوا بالـ id الأول، والاسم احتياطي بس
function threadKeyOf(aId,bId){return [String(aId||''),String(bId||'')].sort().join('|')}
// v3.10.65 عزل صارم: المعرف هو الهوية، والاسم ما يوجّهش رسالة لصاحب اسم مشابه
function findPerson(id,nick,strict){
  id=String(id||''); nick=cleanNick(nick);
  const online=[...clients].map(c=>c.user).filter(Boolean);
  // v3.10.39: الزائر اللي خرج ورجع بنفس الاسم بياخد id جديد. ما نرجعش نسخته
  // القديمة من guests قبل المتصل الحالي، وإلا الخاص وطلب التحدث يروحوا لحد مش موجود.
  if(id){
    const onlineById=online.find(u=>u.id===id);
    if(onlineById)return onlineById;
    const memberById=db.users.find(u=>u.id===id);
    if(memberById)return memberById;
    if(guests.get(id))return guests.get(id);
    if(strict)return null; // id قديم/غير معروف: ما نروحش لشخص تاني بنفس الاسم
  }
  if(nick){
    const onlineByNick=online.find(u=>u.nick===nick);
    if(onlineByNick)return onlineByNick;
    const memberByNick=db.users.find(u=>u.nick===nick);
    if(memberByNick)return memberByNick;
  }
  if(id&&guests.get(id))return guests.get(id);
  if(!nick)return null;
  return [...guests.values()].reverse().find(g=>g.nick===nick)||null;
}
function personSessions(id,nick){
  if(id)return [...clients].filter(c=>c.user&&c.user.id===id);
  const byNick=[...clients].filter(c=>c.user&&nick&&c.user.nick===nick);
  const ids=new Set(byNick.map(c=>c.user.id));
  return ids.size===1?byNick:[]; // اسم مكرر من غير id = غامض، ما نسلّمش لحد
}
function sendPerson(id,nick,obj){let n=0;for(const c of personSessions(id,nick)){send(c,obj);n++}return n}
function personOnline(id){return [...clients].some(c=>c.user&&c.user.id===id)}
function bannedHit(text) {
  const t = String(text || '').toLowerCase();
  return db.bannedWords.find(w => w && t.includes(String(w).toLowerCase()));
}

function adminActionLabel(a){
  a=String(a||'').replace(/^typed:/,'');
  const m={setEntranceSettings:'حفظ تأثيرات الدخول الملكية',setDetectionSettings:'حفظ إعدادات الكشف',deleteDetection:'حذف سجل كشف',
  setImageSettings:'حفظ إعدادات الصور',setMemberImage:'تغيير صورة عضو',removeMemberImage:'شيل صورة عضو',setSite:'حفظ اسم وشعار الموقع',
  setMaintenance:'حفظ وضع الصيانة',emergencyClearAll:'مسح رسائل كل الغرف',emergencyClearBans:'فك كل الحظر',emergencyLockdown:'قفل طارئ للموقع',
  emergencyUnlockAll:'فتح الموقع من القفل الطارئ',setPerksSettings:'حفظ مميزات VIP',setFunSettings:'حفظ إعدادات المرح والأسعار',
  setNameStyleSettings:'حفظ تشكيل النيم والنيون',setWelcomeVideo:'حفظ فيديو الترحيب',setDhikrSettings:'حفظ شريط الذكر الذهبي',setSeoSettings:'حفظ أكواد تحقق محركات البحث',indexNowPing:'تنبيه محركات البحث IndexNow',setBoardGameSettings:'حفظ أسعار الألعاب',
  setAiSettings:'حفظ إعدادات ميلو',setQuizSettings:'حفظ إعدادات المسابقات',setSettings:'حفظ إعدادات الموقع',restoreBackup:'استعادة نسخة احتياطية',
  deleteMsg:'حذف رسالة',grantGold:'منح دهب',grantGems:'منح جواهر',grantVip:'منح VIP',revokeVip:'سحب VIP',grantPoints:'منح نقاط',
  setRank:'تغيير رتبة',mute:'كتم',unmute:'فك كتم',kick:'طرد',ban:'حظر',unban:'فك حظر',muteGuest:'كتم زائر',kickGuest:'طرد زائر',
  banGuest:'حظر زائر',unbanGuest:'فك حظر زائر',deleteMember:'حذف عضوية',renameMember:'تسمية عضو',renameHistory:'تغيير اسم',
  forceLogout:'تسجيل خروج عضو',forcePassChange:'فرض تغيير باسورد',setLevel:'تغيير مستوى',grantNameStyle:'منح تشكيل نيم',
  revokeNameStyle:'سحب تشكيل نيم',grantNeon:'منح لون نيون',revokeNeon:'سحب ألوان نيون',setProfileBgSettings:'حفظ خلفيات البروفايل',grantProfileBg:'منح خلفية بروفايل',revokeProfileBg:'سحب خلفيات بروفايل',grantEntrance:'منح دخول ملكي',
  revokeEntrance:'سحب دخول ملكي',clearRoom:'مسح رسائل غرفة',deleteRoom:'حذف غرفة',renameRoom:'تسمية غرفة',setRoomTopic:'تغيير موضوع غرفة',
  setRoomPassword:'تغيير كلمة سر غرفة',toggleRoomClosed:'فتح أو قفل غرفة',setRoomTheme:'تغيير ثيم غرفة',setSlowMode:'تغيير الوضع البطيء',
  setBannedWords:'حفظ الكلمات المحظورة',announce:'نشر إعلان',resolveReport:'معالجة بلاغ',vpnBan:'حظر VPN تلقائي',vpnUnban:'فك حظر VPN',vpnExemptBind:'ربط استثناء VPN لددلع',vpnExemptBypass:'دخول ددلع باستثناء VPN',vpnExemptToggle:'تشغيل أو قفل استثناء VPN لددلع',setVpnSettings:'حفظ إعدادات حظر VPN',setFlagSettings:'حفظ إعدادات علم الدولة',setMemberCountry:'تغيير دولة عضو أو إخفاؤها',systemFeature:'تشغيل أو قفل ميزة من أوامر النظام',systemCatalogAdd:'إضافة عنصر كتالوج',systemCatalogEdit:'تعديل إفيه أو كومكس',systemCatalogDelete:'حذف عنصر كتالوج',systemCatalogToggle:'تشغيل أو تعطيل عنصر كتالوج',systemCatalogRestore:'استرجاع عنصر كتالوج',systemCatalogPrice:'تغيير سعر عنصر كتالوج',thiefSettings:'إعدادات بوت الحرامي',forcedIgnoreAdd:'تجاهل إجباري بين عضوين',forcedIgnoreRemove:'فك تجاهل إجباري',normalIgnoreRemove:'فك تجاهل عادي من الإدارة',securityBan:'حظر أمني طبقي',securityUnban:'فك حظر أمني',banTypeSave:'حفظ نوع حظر',banTypeDelete:'حذف نوع حظر',banTypeToggle:'تشغيل أو تعطيل نوع حظر',setSecuritySettings:'حفظ إعدادات الحماية القصوى',securityWhitelist:'تعديل القائمة البيضاء للحماية',ownerRecovery:'استرجاع عضوية المالك',ownerRecoveryCodes:'إنشاء أكواد استرجاع المالك',ownerSessionRevoke:'إلغاء جلسة مالك'};
  if(a.startsWith('reviewImage:'))return a.endsWith('approve')?'الموافقة على صورة':'رفض صورة';
  return m[a]||'إجراء إدارة';
}
function adminLogDetail(x){x=String(x||'').trim();return (!x||x.startsWith('{')||x.startsWith('['))?'':' · '+x;}
function modLog(actor, action, detail) {
  db.modLog=db.modLog||[];
  db.modLog.push({ id: crypto.randomUUID(), actor: actor.nick, action, detail, ts: Date.now() });
  if (db.modLog.length > 1000) db.modLog = db.modLog.slice(-1000);
}

// ✨ v3.10.53 شريط ذكر ذهبي أعلى الشات: دعاء وذكر وصلاة على النبي كل 30 دقيقة افتراضيًا
const DEFAULT_DHIKR=[
 {id:'dhikr-salawat',text:'اللهم صل وسلم وبارك على سيدنا محمد وعلى آله وصحبه أجمعين'},
 {id:'dhikr-subhan',text:'سبحان الله وبحمده، سبحان الله العظيم'},
 {id:'dhikr-istighfar',text:'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه'},
 {id:'dhikr-la-ilaha',text:'لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير'},
 {id:'dhikr-dua',text:'اللهم آتنا في الدنيا حسنة وفي الآخرة حسنة وقنا عذاب النار'},
 {id:'dhikr-hawqala',text:'لا حول ولا قوة إلا بالله العلي العظيم'},
 {id:'dhikr-hasbuna',text:'حسبنا الله ونعم الوكيل'},
 {id:'dhikr-rida',text:'رضيت بالله ربًا وبالإسلام دينًا وبمحمد صلى الله عليه وسلم نبيًا ورسولًا'},
];

function validTimezone(v){const tz=String(v||'').trim().slice(0,60);if(!tz)return '';
  try{new Intl.DateTimeFormat('en-US',{timeZone:tz});return tz}catch(e){return ''}}
const PRAYER_METHOD_BY_COUNTRY={SA:4,EG:5,AE:16,KW:9,QA:10,BH:8,OM:8,JO:23,PS:3,SY:3,LB:3,IQ:3,YE:3,MA:21,DZ:19,TN:18,LY:3,SD:3,TR:13,PK:1,IN:1,BD:1,ID:20,MY:17,SG:11,FR:12,GB:3,US:2,CA:2,RU:14,IR:7};
const PRAYER_METHOD_ANGLES={1:{fajr:18,isha:18},2:{fajr:15,isha:15},3:{fajr:18,isha:17},4:{fajr:18.5,ishaMin:90},5:{fajr:19.5,isha:17.5},7:{fajr:17.7,isha:14,maghrib:4.5},8:{fajr:19.5,ishaMin:90},9:{fajr:18,isha:17.5},10:{fajr:18,ishaMin:90},11:{fajr:20,isha:18},12:{fajr:12,isha:12},13:{fajr:18,isha:17},14:{fajr:16,isha:15},15:{fajr:18,isha:18},16:{fajr:18.2,ishaMin:90},17:{fajr:20,isha:18},18:{fajr:18,isha:18},19:{fajr:18,isha:17},20:{fajr:20,isha:18},21:{fajr:19,isha:17},22:{fajr:18,isha:17},23:{fajr:18,isha:18}};
const PRAYER_CITY_COORDS={
 'القاهرة':[30.0444,31.2357],'cairo':[30.0444,31.2357],'الجيزة':[30.0131,31.2089],'الإسكندرية':[31.2001,29.9187],'اسكندرية':[31.2001,29.9187],'المنصورة':[31.0409,31.3785],'طنطا':[30.7865,31.0004],'أسيوط':[27.1809,31.1837],'سوهاج':[26.557,31.6948],'الأقصر':[25.6872,32.6396],'أسوان':[24.0889,32.8998],'بورسعيد':[31.2653,32.3019],'السويس':[29.9668,32.5498],'الإسماعيلية':[30.5965,32.2715],
 'الرياض':[24.7136,46.6753],'riyadh':[24.7136,46.6753],'جدة':[21.4858,39.1925],'مكة':[21.3891,39.8579],'مكة المكرمة':[21.3891,39.8579],'المدينة':[24.5247,39.5692],'المدينة المنورة':[24.5247,39.5692],'الدمام':[26.4207,50.0888],'الخبر':[26.2172,50.1971],'أبها':[18.2164,42.5053],'تبوك':[28.3838,36.555],'حائل':[27.5114,41.7208],'الطائف':[21.2703,40.4158],
 'دبي':[25.2048,55.2708],'dubai':[25.2048,55.2708],'أبوظبي':[24.4539,54.3773],'الشارقة':[25.3463,55.4209],'الكويت':[29.3759,47.9774],'مدينة الكويت':[29.3759,47.9774],'الدوحة':[25.2854,51.531],'المنامة':[26.2285,50.586],'مسقط':[23.588,58.3829],
 'عمان':[31.9454,35.9284],'عمّان':[31.9454,35.9284],'إربد':[32.5556,35.85],'القدس':[31.7683,35.2137],'غزة':[31.5017,34.4668],'رام الله':[31.9038,35.2034],'نابلس':[32.2211,35.2544],'الخليل':[31.5326,35.095],'دمشق':[33.5138,36.2765],'حلب':[36.2021,37.1343],'حمص':[34.7324,36.7137],'بيروت':[33.8938,35.5016],'بغداد':[33.3152,44.3661],'البصرة':[30.5085,47.7804],'أربيل':[36.1911,44.0094],'الموصل':[36.34,43.13],'صنعاء':[15.3694,44.191],'عدن':[12.7855,45.0187],
 'الدار البيضاء':[33.5731,-7.5898],'الرباط':[34.0209,-6.8416],'الجزائر':[36.7538,3.0588],'تونس':[36.8065,10.1815],'طرابلس':[32.8966,13.193],'بنغازي':[32.1167,20.0667],'الخرطوم':[15.5007,32.5599],'إسطنبول':[41.0082,28.9784],'istanbul':[41.0082,28.9784],'أنقرة':[39.9334,32.8597],
 'لندن':[51.5074,-0.1278],'london':[51.5074,-0.1278],'باريس':[48.8566,2.3522],'paris':[48.8566,2.3522],'نيويورك':[40.7128,-74.006],'new york':[40.7128,-74.006],'تورونتو':[43.6532,-79.3832],'جاكرتا':[ -6.2088,106.8456],'كوالالمبور':[3.139,101.6869]
};
const PRAYER_TZ_COORDS={'Africa/Cairo':[30.0444,31.2357,'القاهرة'],'Asia/Riyadh':[24.7136,46.6753,'الرياض'],'Asia/Dubai':[25.2048,55.2708,'دبي'],'Asia/Kuwait':[29.3759,47.9774,'مدينة الكويت'],'Asia/Qatar':[25.2854,51.531,'الدوحة'],'Asia/Bahrain':[26.2285,50.586,'المنامة'],'Asia/Muscat':[23.588,58.3829,'مسقط'],'Asia/Amman':[31.9454,35.9284,'عمّان'],'Asia/Jerusalem':[31.7683,35.2137,'القدس'],'Asia/Hebron':[31.5326,35.095,'الخليل'],'Asia/Gaza':[31.5017,34.4668,'غزة'],'Asia/Damascus':[33.5138,36.2765,'دمشق'],'Asia/Beirut':[33.8938,35.5016,'بيروت'],'Asia/Baghdad':[33.3152,44.3661,'بغداد'],'Asia/Aden':[12.7855,45.0187,'عدن'],'Africa/Casablanca':[33.5731,-7.5898,'الدار البيضاء'],'Africa/Algiers':[36.7538,3.0588,'الجزائر'],'Africa/Tunis':[36.8065,10.1815,'تونس'],'Africa/Tripoli':[32.8966,13.193,'طرابلس'],'Africa/Khartoum':[15.5007,32.5599,'الخرطوم'],'Europe/Istanbul':[41.0082,28.9784,'إسطنبول'],'Europe/London':[51.5074,-0.1278,'لندن'],'Europe/Paris':[48.8566,2.3522,'باريس'],'America/New_York':[40.7128,-74.006,'نيويورك'],'America/Toronto':[43.6532,-79.3832,'تورونتو'],'Asia/Jakarta':[-6.2088,106.8456,'جاكرتا'],'Asia/Kuala_Lumpur':[3.139,101.6869,'كوالالمبور']};
function prayerMethodFor(countryCode,method){const m=Math.floor(Number(method)||0);
  return PRAYER_METHOD_ANGLES[m]?m:(PRAYER_METHOD_BY_COUNTRY[validCountryCode(countryCode)]||3);}
function tzOffsetMinutes(tz,date){try{
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:tz,hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(date);
  const o={};parts.forEach(p=>o[p.type]=Number(p.value));
  const asUTC=Date.UTC(o.year,o.month-1,o.day,o.hour%24,o.minute,o.second);
  return Math.round((asUTC-date.getTime())/60000);}catch(e){return 0}}
function localPrayerTimes({city,countryCode,timezone,date,method}){
  const key=String(city||'').trim().toLowerCase();
  let coords=PRAYER_CITY_COORDS[key]||PRAYER_CITY_COORDS[String(city||'').trim()];
  let usedCity=city;
  if(!coords&&PRAYER_TZ_COORDS[timezone]){const t=PRAYER_TZ_COORDS[timezone];coords=[t[0],t[1]];usedCity=t[2];}
  if(!coords)return null;
  const [lat,lng]=coords, rad=Math.PI/180, deg=180/Math.PI;
  const y=date.getUTCFullYear(),mo=date.getUTCMonth()+1,da=date.getUTCDate();
  const jd=Date.UTC(y,mo-1,da,12)/86400000+2440587.5;
  const D=jd-2451545.0;
  const g=((357.529+0.98560028*D)%360+360)%360;
  const q=((280.459+0.98564736*D)%360+360)%360;
  const L=((q+1.915*Math.sin(g*rad)+0.020*Math.sin(2*g*rad))%360+360)%360;
  const e=23.439-0.00000036*D;
  let RA=Math.atan2(Math.cos(e*rad)*Math.sin(L*rad),Math.cos(L*rad))*deg/15;RA=((RA%24)+24)%24;
  const decl=Math.asin(Math.sin(e*rad)*Math.sin(L*rad))*deg;
  const EqT=q/15-RA;
  const noon=12-EqT-lng/15+tzOffsetMinutes(timezone,date)/60;
  const hourAngle=(angle)=>{const cosH=(Math.sin(-angle*rad)-Math.sin(decl*rad)*Math.sin(lat*rad))/(Math.cos(decl*rad)*Math.cos(lat*rad));
    return Math.acos(Math.min(1,Math.max(-1,cosH)))*deg/15;};
  const sunAngleTime=(angle,after)=>noon+(after?1:-1)*hourAngle(angle);
  const angles=PRAYER_METHOD_ANGLES[method]||PRAYER_METHOD_ANGLES[3];
  const asrAngle=Math.atan(1/(1+Math.tan(Math.abs(lat-decl)*rad)))*deg;
  const fmt=(hours)=>{let mins=Math.round(((hours%24)+24)%24*60)%1440;
    return String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');};
  const maghrib=sunAngleTime(angles.maghrib||0.833,true);
  return {Fajr:fmt(sunAngleTime(angles.fajr,false)),Sunrise:fmt(sunAngleTime(0.833,false)),
    Dhuhr:fmt(noon),Asr:fmt(noon+hourAngle(asrAngle)),Maghrib:fmt(maghrib),
    Isha:fmt(angles.ishaMin?maghrib+angles.ishaMin/60:sunAngleTime(angles.isha,true)),
    _usedCity:usedCity,_coords:coords};
}
const prayerCache=new Map();
async function prayerTimesFor({city,countryCode,timezone,method}){
  const d=dhikrSettings();
  city=String(city||'').trim().slice(0,60)||d.defaultCity;
  countryCode=validCountryCode(countryCode)||d.defaultCountryCode;
  timezone=validTimezone(timezone)||d.defaultTimezone;
  method=prayerMethodFor(countryCode,method);
  const dateKey=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const cacheKey=[dateKey,city.toLowerCase(),countryCode,timezone,method].join('|');
  const hit=prayerCache.get(cacheKey);
  if(hit&&Date.now()-hit.ts<6*3600000)return hit.data;
  let data=null;
  try{
    const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),4500);
    const url='https://api.aladhan.com/v1/timingsByCity?city='+encodeURIComponent(city)+
      '&country='+encodeURIComponent(countryCode)+'&method='+method;
    const r=await fetch(url,{signal:ctrl.signal,headers:{'User-Agent':'FlashooChat/3.10.53 prayer times'}});
    clearTimeout(timer);
    if(r.ok){const j=await r.json();const t=j&&j.data&&j.data.timings;
      if(t&&t.Fajr&&t.Maghrib){
        const clean={};for(const k of ['Fajr','Sunrise','Dhuhr','Asr','Maghrib','Isha'])
          clean[k]=String(t[k]||'').slice(0,5);
        data={ok:true,date:dateKey,city,countryCode,timezone:(j.data.meta&&validTimezone(j.data.meta.timezone))||timezone,
          method,timings:clean,source:'Aladhan',sourceLabel:'مواقيت محسوبة من Aladhan حسب مدينتك'};}}
  }catch(e){}
  if(!data){
    const [yy,mm,dd]=dateKey.split('-').map(Number);
    const local=localPrayerTimes({city,countryCode,timezone,date:new Date(Date.UTC(yy,mm-1,dd,12)),method});
    if(local){const usedCity=local._usedCity;delete local._usedCity;delete local._coords;
      data={ok:true,date:dateKey,city:usedCity,countryCode,timezone,method,timings:local,
        source:'local-fallback',sourceLabel:'حساب فلكي محلي احتياطي حسب مدينتك أو منطقتك الزمنية'};}
  }
  if(!data)data={ok:false,date:dateKey,city,countryCode,timezone,method,timings:null,
    source:'unavailable',sourceLabel:'مش قادرين نحدد مواقيت مدينتك دلوقتي، اختار مدينة أو منطقة زمنية معروفة من إعدادات الصلاة'};
  prayerCache.set(cacheKey,{ts:Date.now(),data});
  while(prayerCache.size>200)prayerCache.delete(prayerCache.keys().next().value);
  return data;
}
function cleanDhikrItems(items){
  if(!Array.isArray(items))return null;
  const seen=new Set(),out=[];
  for(const raw of items.slice(0,100)){
    const text=String((raw&&raw.text)||raw||'').replace(/\s+/g,' ').trim().slice(0,240);
    if(!text||seen.has(text))continue; seen.add(text);
    let id=String((raw&&raw.id)||'').replace(/[^\w-]/g,'').slice(0,60);
    if(!id||out.some(x=>x.id===id))id='dhikr-'+crypto.createHash('sha1').update(text).digest('hex').slice(0,12);
    out.push({id,text});
  }
  return out;
}
function dhikrSettings(){
  db.settings=db.settings||{}; const st=db.settings;
  st.dhikr=Object.assign({enabled:true,intervalMin:30,durationSec:20,items:null,prayerEnabled:true,prayerDurationSec:60,defaultCity:'القاهرة',defaultCountryCode:'EG',defaultTimezone:'Africa/Cairo'},st.dhikr||{});
  const items=cleanDhikrItems(st.dhikr.items);
  st.dhikr.items=items&&items.length?items:DEFAULT_DHIKR.map(x=>({...x}));
  st.dhikr.enabled=st.dhikr.enabled!==false;
  st.dhikr.intervalMin=Math.min(1440,Math.max(1,Math.round(Number(st.dhikr.intervalMin)||30)));
  st.dhikr.durationSec=Math.min(300,Math.max(5,Math.round(Number(st.dhikr.durationSec)||20)));
  st.dhikr.prayerEnabled=st.dhikr.prayerEnabled!==false;
  st.dhikr.prayerDurationSec=Math.min(600,Math.max(10,Math.round(Number(st.dhikr.prayerDurationSec)||60)));
  st.dhikr.defaultCity=String(st.dhikr.defaultCity||'القاهرة').trim().slice(0,60)||'القاهرة';
  st.dhikr.defaultCountryCode=validCountryCode(st.dhikr.defaultCountryCode)||'EG';
  st.dhikr.defaultTimezone=validTimezone(st.dhikr.defaultTimezone)||'Africa/Cairo';
  return st.dhikr;
}
// v3.8.0 مركز تحكم المالك: المالك فوق كل قفل، والأقفال على باقي الأعضاء

// 🔎 v3.10.55 SEO: إعدادات تحقق محركات البحث + IndexNow (الأكواد دي علنية مش أسرار)
function seoSettings(){
  db.settings=db.settings||{}; const st=db.settings;
  st.seo=Object.assign({googleVerification:'',bingVerification:'',indexNowKey:''},st.seo||{});
  const cleanCode=v=>String(v||'').trim().replace(/[^A-Za-z0-9._\-=]/g,'').slice(0,120);
  st.seo.googleVerification=cleanCode(st.seo.googleVerification);
  st.seo.bingVerification=cleanCode(st.seo.bingVerification);
  if(!/^[A-Za-z0-9-]{8,128}$/.test(st.seo.indexNowKey||''))
    st.seo.indexNowKey=crypto.randomBytes(16).toString('hex');
  return st.seo;
}
function siteOrigin(req){
  const env=String(process.env.SITE_URL||'').trim().replace(/\/+$/,'');
  if(/^https?:\/\/[^\s/]+$/i.test(env))return env;
  const host=String((req&&req.headers&&(req.headers['x-forwarded-host']||req.headers.host))||'').split(',')[0].trim();
  if(host&&/^[A-Za-z0-9.\-:]+$/.test(host)){
    const proto=String((req.headers['x-forwarded-proto']||'')).split(',')[0].trim();
    const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    return ((proto==='http'||(!proto&&local))?'http':'https')+'://'+host;
  }
  return 'https://flashoo-chat.onrender.com';
}
const SEO_PAGES={
  '/':{title:'فلاشوو شات | شات عربي — غرف دردشة كتابية وصوتية',
    desc:'فلاشوو شات: شات عربي وغرف دردشة كتابية وصوتية لكل الدول والاهتمامات. ادخل كضيف أو بعضوية من الجوال أو الكمبيوتر.'},
  '/rooms':{title:'غرف دردشة عربية | فلاشوو شات',
    desc:'غرف دردشة عربية كتابية وصوتية لكل الدول والاهتمامات في فلاشوو شات، ادخل كضيف أو بعضوية.'},
  '/about':{title:'عن فلاشوو شات | شات عربي كتابي وصوتي',
    desc:'فلاشوو شات من تطوير احمد فلاشووو: غرف عامة وخاص وهمس وبث صوتي ومرئي ومكالمات وألعاب ومسابقات.'},
  '/faq':{title:'أسئلة شائعة | فلاشوو شات',
    desc:'إزاي تدخل فلاشوو شات كضيف أو بعضوية، والغرف الصوتية، وتطبيق الأندرويد، وكل الأسئلة الشائعة.'},
  '/download':{title:'تحميل تطبيق فلاشوو شات للأندرويد',
    desc:'نزّل تطبيق فلاشوو شات للأندرويد أو استخدم الشات العربي من المتصفح على طول بدون تحميل.'},
  '/privacy':{title:'سياسة الخصوصية | فلاشوو شات',
    desc:'سياسة خصوصية فلاشوو شات: إيه البيانات اللي بتتجمع وإزاي بتتحمي.'},
  '/terms':{title:'شروط الاستخدام | فلاشوو شات',
    desc:'شروط استخدام فلاشوو شات وقواعد الغرف والأعضاء.'}
};
function ownerSettings(){
  db.settings=db.settings||{};
  const st=db.settings;
  if(st.allowGuests===undefined)st.allowGuests=true;
  if(st.allowRegistration===undefined)st.allowRegistration=true;
  if(st.miloEnabled===undefined)st.miloEnabled=true;
  if(!validAccountTheme(st.accountThemeDefault))st.accountThemeDefault='light';
  st.site=Object.assign({name:'شات فلاشووو',logo:'💬',color:'#d4a017',tagline:'غرفتك.. ناسك.. حكايتك 👑'},st.site||{});
  st.maintenance=Object.assign({enabled:false,message:'الشات في صيانة قصيرة دلوقتي، ارجع بعد شوية يا بطل 🛠️'},st.maintenance||{});
  st.antiSpam=Object.assign({enabled:true,maxPer5s:6,slowSec:0,blockDuplicates:true,blockLinks:false},st.antiSpam||{});
  st.features=Object.assign({live:true,calls:true,games:true,shop:true,tiktok:true,tiktokLive:true,facebookLive:true,instagramLive:true,youtubeSocial:true,ludo:true,xo:true},st.features||{});
  st.boardGames=Object.assign({xoGold:20,ludoGold:100,xoComputerGold:5,ludoComputerGold:25},st.boardGames||{});
  st.diceGame=Object.assign({enabled:true,minBet:10,maxBet:500,cooldownSec:5,payoutMultiplier:5,pointsWin:10},st.diceGame||{});
  st.diceGame.minBet=Math.min(100000,Math.max(1,Math.floor(Number(st.diceGame.minBet)||10)));
  st.diceGame.maxBet=Math.min(1000000,Math.max(st.diceGame.minBet,Math.floor(Number(st.diceGame.maxBet)||500)));
  st.diceGame.cooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(st.diceGame.cooldownSec)||0)));
  st.diceGame.payoutMultiplier=Math.min(20,Math.max(1,Number(st.diceGame.payoutMultiplier)||5));
  st.diceGame.pointsWin=Math.min(10000,Math.max(0,Math.floor(Number(st.diceGame.pointsWin)||0)));
  st.uploads=Object.assign({enabled:true,maxKb:5120,maxFiles:5},st.uploads||{});
  st.uploads.maxKb=Math.min(10240,Math.max(64,Math.floor(Number(st.uploads.maxKb)||5120)));
  st.uploads.maxFiles=Math.min(10,Math.max(1,Math.floor(Number(st.uploads.maxFiles)||5)));
  st.perks=Object.assign({enabled:true,priceGold:500,priceGems:40,durationDays:30,quizBonusPct:50,dailyBoostGold:25},st.perks||{});
  st.perks.items=Object.assign({vipBadge:true,nameGlow:true,exclusiveStickers:true,pinMessage:true,noSlowMode:true,songPriority:true,quizBonus:true,dailyBoost:true,vipEntrance:true},st.perks.items||{});
  st.entrance=Object.assign({enabled:true,sound:true,hologram:true,volume:80,cooldownSec:90,prices:{royal:800,fire:600,neon:500,diamond:1000,lion:300,tank:400,tiger:300,plane:350,wolf:250,eagle:350,horse:250,rocket:500,dragon:700,car:400}},st.entrance||{});
  st.entrance.prices=Object.assign({royal:800,fire:600,neon:500,diamond:1000},st.entrance.prices||{});
  st.fun=Object.assign({battles:true,reactions:true,voiceCard:true,dailyTitles:true,radioPoints:true,roast:true,art:true,summary:true,exchange:true,secretGifts:true,groupGifts:true,soundboard:true,efehat:true,efehatCooldownSec:8,efehatPriceGold:0,comics:true,comicsCooldownSec:5,comicsPriceGold:0,groupGiftMultiplier:3,soundboardCooldownSec:10,soundboardPriceGold:0,invisiblePriceGold:400,battlePoints:50,radioRequestPoints:10,radioListenPoints:2,exchangePointsPerGold:10,exchangePointsPerGem:100,exchangeDailyCap:500},st.fun||{});
  st.vpn=Object.assign({enabled:true,blockHosting:true,dalouaaExempt:true,dalouaaUserId:''},st.vpn||{});
  st.security=Object.assign({enabled:true,preset:'maximum',warnAt:20,muteAt:40,tempBanAt:60,permBanAt:85,muteMin:30,tempBanMin:10080,loginFailLimit:5,authLimit:20,apiLimit:300,messageLimit:24},st.security||{});
  st.flags=Object.assign({public:false,list:true},st.flags||{});
  dhikrSettings();
  return st;
}
function publicSettings(){const st=ownerSettings();profileBgSettings();return {site:st.site,maintenance:st.maintenance,
  allowGuests:st.allowGuests,allowRegistration:st.allowRegistration,miloEnabled:st.miloEnabled,accountThemeDefault:st.accountThemeDefault,accountThemes:ACCOUNT_THEMES,features:st.features,boardGames:st.boardGames,diceGame:st.diceGame,uploads:st.uploads,perks:st.perks,nameStyles:st.nameStyles,entrance:st.entrance,fun:st.fun,dhikr:dhikrSettings(),images:st.images,profileBackgrounds:st.profileBackgrounds,flags:flagSettings(),system:publicCatalogs()};}
function maintenanceBlock(u){const st=ownerSettings();
  return st.maintenance.enabled&&(!u||u.rank!=='malik')?st.maintenance.message:'';}
function featureOn(name,u){return isMalik(u)||ownerSettings().features[name]!==false;}
function adminStats(){
  const now=Date.now(), day=86400000, byRank={};
  db.users.forEach(u=>byRank[u.rank]=(byRank[u.rank]||0)+1);
  const online=[...clients].filter(c=>c.user);
  return {version:SITE_VERSION,uptimeSec:Math.floor(process.uptime()),
    users:db.users.length,byRank,online:online.length,
    onlineGuests:online.filter(c=>c.user.rank==='guest').length,
    rooms:db.rooms.length,messages:(db.messages||[]).length,privates:(db.privates||[]).length,
    reportsOpen:(db.reports||[]).filter(r=>!r.resolved).length,reports:(db.reports||[]).length,
    bannedUsers:db.users.filter(u=>u.banned).length,guestBans:(db.guestBans||[]).length,
    mutedUsers:db.users.filter(u=>(u.mutedUntil||0)>now).length,
    stories:(db.stories||[]).length,reels:(db.reels||[]).length,tiktoks:(db.tiktoks||[]).length,wallPosts:(db.wallPosts||[]).length,
    newsPosts:(db.newsPosts||[]).length,songs:(db.songs||[]).length,gifts:(db.giftLog||[]).length,
    newToday:db.users.filter(u=>now-(u.created||0)<day).length,
    newWeek:db.users.filter(u=>now-(u.created||0)<7*day).length,
    totalGold:db.users.filter(u=>u.rank!=='malik').reduce((a,u)=>a+(u.gold||0),0),
    totalGems:db.users.filter(u=>u.rank!=='malik').reduce((a,u)=>a+(u.gems||0),0),
    totalPoints:db.users.reduce((a,u)=>a+(u.points||0),0),
    quizWins:db.users.reduce((a,u)=>a+((u.stats&&u.stats.quizWins)||0),0),vipMembers:db.users.filter(u=>isVip(u)&&u.rank!=='malik').length,
    dbBytes:lastDbBytes,
    topRooms:db.rooms.map(r=>({name:r.name,online:online.filter(c=>c.room===r.id).length}))
      .sort((a,b)=>b.online-a.online).slice(0,5)};
}


// 🖼️ إجراءات الصورة: حد الحجم في إيد المالك (افتراضي 650 كيلوبايت، لحد 10 ميجا)
function imageDataInfo(image){
  const m=String(image||'').match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/);
  if(!m)return{error:'صيغة الصورة مش مدعومة، اختار JPG أو PNG أو WebP أو GIF'};
  let buf; try{buf=Buffer.from(m[2],'base64')}catch(e){return{error:'الصورة تالفة، جرب صورة تانية'}}
  if(!buf.length)return{error:'الصورة فاضية، جرب صورة تانية'};
  const kind=m[1];
  const magicOk=(kind==='jpeg'&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)||
    (kind==='png'&&buf.length>8&&buf[0]===0x89&&buf[1]===0x50&&buf[2]===0x4e&&buf[3]===0x47)||
    (kind==='gif'&&buf.toString('ascii',0,4)==='GIF8')||
    (kind==='webp'&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP');
  if(!magicOk)return{error:'الملف ده مش صورة سليمة، جرب صورة تانية'};
  return{bytes:buf.length,kb:Math.ceil(buf.length/1024),kind};
}
function imageError(image,label){
  const info=imageDataInfo(image); if(info.error)return info.error;
  const maxKb=imageSettings().maxKb;
  if(info.bytes>maxKb*1024)
    return (label||'الصورة')+' حجمها '+info.kb+' كيلوبايت، والحد الأقصى اللي المالك محدده '+maxKb+' كيلوبايت — اختار صورة أصغر أو استنى الضغط يخلص';
  return '';
}
function storyImageError(image){return imageError(image,'الصورة')}
// طابور مراجعة الصور: المالك يوافق أو يرفض قبل النشر لو فعّل المراجعة
const IMAGE_KIND_LABEL={avatar:'صورة شخصية',cover:'صورة الغلاف والخلفية',profileBgCustom:'صورة الغلاف والخلفية',story:'صورة قصة',wall:'صورة حائط أصدقاء',news:'صورة خبر',chat:'صورة في الغرفة',private:'صورة خاصة',whisper:'صورة همس'};
function queueImage(me,kind,payload){
  db.imageQueue=db.imageQueue||[];
  const item={id:crypto.randomUUID(),kind,userId:me.id,nick:me.nick,from:msgFrom(me),
    image:payload.image||'',payload:{...payload,image:undefined},status:'pending',ts:Date.now()};
  db.imageQueue.push(item);
  if(db.imageQueue.length>300)db.imageQueue=db.imageQueue.slice(-300);
  const malik=db.users.find(u=>u.rank==='malik');
  if(malik)notify(malik.id,'imageReview','🖼️ صورة مستنية مراجعتك: '+(IMAGE_KIND_LABEL[kind]||kind)+' من '+me.nick);
  save(); return item;
}
function publishQueuedImage(item){
  const p=item.payload||{}; const author=db.users.find(u=>u.id===item.userId)||
    [...clients].map(c=>c.user).find(u=>u&&u.id===item.userId);
  const from=author?publicUser(author):item.from;
  if(item.kind==='avatar'||item.kind==='cover'||item.kind==='profileBgCustom'){
    if(!author||author.rank==='guest')return 'العضو مش موجود';
    if(item.kind==='avatar')author.avatar=item.image;else setUnifiedProfileImage(author,item.image);
    broadcastPresence();
    notify(author.id,'imageReview','✅ المالك وافق على '+(item.kind==='avatar'?'صورتك الشخصية':'صورة الغلاف والخلفية'));
    return '';
  }
  if(item.kind==='story'){
    const st={id:crypto.randomUUID(),from,text:p.text||'',image:item.image,video:p.video||'',ytId:p.ytId||'',
      reactions:{},comments:[],ts:Date.now(),expires:Date.now()+24*3600*1000};
    db.stories.push(st); if(author&&author.rank!=='guest')grantAchievement(author,'story_star');
    broadcastAll({type:'story',story:st}); return '';
  }
  if(item.kind==='wall'){
    const post={id:crypto.randomUUID(),from,text:p.text||'',image:item.image,likes:[],comments:[],ts:Date.now()};
    db.wallPosts.push(post); if(db.wallPosts.length>500)db.wallPosts=db.wallPosts.slice(-500);
    db.friends.filter(f=>f.status==='accepted'&&(f.a===item.userId||f.b===item.userId))
      .forEach(f=>notify(f.a===item.userId?f.b:f.a,'wall',item.nick+' نشر على حائط الأصدقاء 🧱'));
    return '';
  }
  if(item.kind==='news'){
    const post={id:crypto.randomUUID(),from,text:p.text||'',image:item.image,video:p.video||'',ytId:p.ytId||'',
      reactions:{},comments:[],ts:Date.now()};
    db.newsPosts.push(post); if(db.newsPosts.length>200)db.newsPosts=db.newsPosts.slice(-200);
    broadcastAll({type:'news',post}); return '';
  }
  if(item.kind==='chat'){
    const msg={id:crypto.randomUUID(),room:p.room,from,text:p.text||'',sticker:'',stickerId:'',
      image:item.image,audio:'',format:p.format||null,quote:null,reactions:{},ts:Date.now()};
    db.messages.push(msg); if(db.messages.length>2000)db.messages=db.messages.slice(-2000);
    broadcastRoom(p.room,{type:'msg',...msg}); return '';
  }
  if(item.kind==='private'||item.kind==='whisper'){
    const payload={type:item.kind,id:crypto.randomUUID(),room:p.room||'',from,fromId:item.userId,
      to:p.to||'',toId:p.toId||'',threadKey:threadKeyOf(item.userId,p.toId||''),scope:item.kind,publicLine:item.kind==='whisper',visibleTo:item.kind==='whisper'?[item.userId,p.toId||''].filter(Boolean):undefined,text:p.text||'',quote:null,sticker:'',stickerId:'',image:item.image,audio:'',ts:Date.now()};
    db.privates=db.privates||[]; db.privates.push(payload);
    if(db.privates.length>2000)db.privates=db.privates.slice(-2000);
    for(const c of clients)if(c.user&&(c.user.id===item.userId||c.user.id===payload.toId))send(c,payload);
    if(item.kind==='private'&&payload.toId)notify(payload.toId,'private',item.nick+' بعتلك رسالة خاصة',{fromId:item.userId||'',fromNick:item.nick});
    if(item.kind==='whisper'&&payload.toId)notify(payload.toId,'whisper',item.nick+' همس لك في العام 🤫',{fromId:item.userId||'',fromNick:item.nick,room:payload.room||''});
    return '';
  }
  return 'نوع صورة مش معروف';
}

const app = express();
app.use(express.json({ limit: '16mb' })); // صورة لحد 10 ميجا بعد base64
app.disable('x-powered-by');
// v3.10.49 رؤوس أمان + حدود معدل + فحص حمولات/رفع قبل أي مسار
app.use((req,res,next)=>{
  res.set('X-Content-Type-Options','nosniff');
  res.set('Referrer-Policy','strict-origin-when-cross-origin');
  res.set('X-Frame-Options','SAMEORIGIN');
  res.set('Permissions-Policy','camera=(self), microphone=(self), geolocation=(), payment=()');
  res.set('Cross-Origin-Opener-Policy','same-origin');
  res.set('Content-Security-Policy',[
    "default-src 'self'","script-src 'self' 'unsafe-inline' https://www.youtube.com https://www.tiktok.com https://meet.jit.si",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:","media-src 'self' data: blob: https:",
    "connect-src 'self' ws: wss: https:","frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://www.tiktok.com https://www.facebook.com https://www.instagram.com https://meet.jit.si",
    "object-src 'none'","base-uri 'self'","form-action 'self'","frame-ancestors 'self'"].join('; '));
  if(req.headers['x-forwarded-proto']==='https'||req.secure)
    res.set('Strict-Transport-Security','max-age=31536000; includeSubDomains');
  next();
});
app.use((req,res,next)=>{
  if(!req.path.startsWith('/api/'))return next();
  const info=clientInfo(req); req._secInfo=info;
  const tokenUser=userByToken(req.headers['x-token']||'');
  if(tokenUser&&tokenUser.rank==='malik')return next();
  const x=securitySettings();
  if(x.enabled){
    const authRoute=['/api/login','/api/register','/api/guest','/api/claim-owner','/api/owner-recovery/reset'].includes(req.path);
    const key=(authRoute?'auth:':'api:')+(info.fingerprint||info.ip||'unknown');
    const count=velocityHit(key,authRoute?x.authLimit:x.apiLimit,authRoute?600000:60000);
    if(count>(authRoute?x.authLimit:x.apiLimit)){
      securityAlert('rate-limit',tokenUser||{nick:'زائر',rank:'guest'},info,60,
        ['تجاوز حد '+(authRoute?'محاولات الدخول':'طلبات API')],'رفض مؤقت');
      return res.status(429).json({error:'🛡️ طلبات كتير بسرعة، الحماية وقفتها لحظة. استنى شوية وجرب تاني'});
    }
    // فحص رفع/حمولات: SVG أو HTML أو تنفيذي متنكر في data URL، وحمولات هجوم في النصوص
    if(req.method==='POST'&&req.body&&typeof req.body==='object'){
      const raw=JSON.stringify(req.body).slice(0,300000);
      const dangerousData=/data:(image\/svg\+xml|text\/html|application\/x-msdownload|application\/octet-stream);base64,/i.test(raw)||
        /data:[^;]+;base64,(TVq|f0VMRg|UEsDB)/.test(raw);
      const exempt=['/api/admin','/api/restore'].includes(req.path);
      const payload=exempt?[]:payloadScan(raw);
      if(dangerousData||payload.length){
        const person=tokenUser||{nick:cleanNick(req.body.nick)||'زائر',rank:'guest',id:''};
        const out=assessSecurity(person,info,'upload-scan','',{trigger:'payload',
          credential:0,spam:0});
        // assessSecurity من غير نص ما بيحسبش الحمولة، فنحسبها صراحة هنا
        const rec=addRisk(person,info,75,dangerousData?['ملف مدمج مشبوه أو تنفيذي متنكر']:payload,'payload');
        const acted=applyRiskAction(person,info,rec,'payload',rec.reasons);
        return res.status(403).json({error:acted.message||'🛡️ الحماية وقفت الملف أو الحمولة المشبوهة وسجلت تنبيه للإدارة'});
      }
    }
  }
  next();
});
// 🪶 خفيف على النت الضعيف: ضغط gzip للصفحة وردود JSON + كاش وETag (304 من غير تحميل)
const _indexFile=path.join(__dirname,'public','index.html');
let _indexCache={mtime:0,raw:null,gz:null,etag:''};
function indexHtml(req,pagePath){
  const st=fs.statSync(_indexFile);
  const seo=seoSettings(), origin=siteOrigin(req);
  const page=SEO_PAGES[pagePath]||SEO_PAGES['/'];
  const sig=st.mtimeMs+'|'+origin+'|'+pagePath+'|'+seo.googleVerification+'|'+seo.bingVerification;
  if(_indexCache.sig!==sig){
    let html=fs.readFileSync(_indexFile,'utf8');
    if(origin!=='https://flashoo-chat.onrender.com')
      html=html.split('https://flashoo-chat.onrender.com').join(origin);
    const escA=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    const canon=origin+(pagePath==='/'?'/':pagePath);
    html=html.replace(/<title>[^<]*<\/title>/,'<title>'+escA(page.title)+'</title>');
    html=html.replace(/<meta name="description" content="[^"]*">/,
      '<meta name="description" content="'+escA(page.desc)+'">');
    html=html.replace(/<link rel="canonical" href="[^"]*">/,
      '<link rel="canonical" href="'+escA(canon)+'">');
    html=html.replace(/<meta property="og:title" content="[^"]*">/,
      '<meta property="og:title" content="'+escA(page.title)+'">');
    html=html.replace(/<meta property="og:description" content="[^"]*">/,
      '<meta property="og:description" content="'+escA(page.desc)+'">');
    html=html.replace(/<meta property="og:url" content="[^"]*">/,
      '<meta property="og:url" content="'+escA(canon)+'">');
    html=html.replace(/<meta name="twitter:title" content="[^"]*">/,
      '<meta name="twitter:title" content="'+escA(page.title)+'">');
    html=html.replace(/<meta name="twitter:description" content="[^"]*">/,
      '<meta name="twitter:description" content="'+escA(page.desc)+'">');
    let verify='';
    if(seo.googleVerification)verify+='<meta name="google-site-verification" content="'+escA(seo.googleVerification)+'">\n';
    if(seo.bingVerification)verify+='<meta name="msvalidate.01" content="'+escA(seo.bingVerification)+'">\n';
    if(verify)html=html.replace('</head>',verify+'</head>');
    const raw=Buffer.from(html,'utf8');
    _indexCache={sig,mtime:st.mtimeMs,raw,gz:zlib.gzipSync(raw,{level:9}),
      etag:'"'+crypto.createHash('sha1').update(raw).digest('hex').slice(0,20)+'"'};
  }
  return _indexCache;
}
app.use((req,res,next)=>{
  if(req.method==='GET'&&(req.path==='/'||req.path==='/index.html'||SEO_PAGES[req.path])){
    try{
      const c=indexHtml(req,req.path==='/index.html'?'/':req.path);
      res.set('Content-Type','text/html; charset=utf-8');
      res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');
      res.set('Pragma','no-cache');res.set('Expires','0');res.set('X-Flashoo-Version',SITE_VERSION);
      res.set('ETag',c.etag); res.set('Vary','Accept-Encoding');
      if(req.headers['if-none-match']===c.etag)return res.status(304).end();
      if(/\bgzip\b/.test(req.headers['accept-encoding']||'')){
        res.set('Content-Encoding','gzip'); return res.send(c.gz);
      }
      return res.send(c.raw);
    }catch(e){/* كمّل للستاتيك */}
  }
  // ضغط ردود JSON الكبيرة بس
  if(/\bgzip\b/.test(req.headers['accept-encoding']||'')){
    const origJson=res.json.bind(res);
    res.json=(obj)=>{
      try{
        const body=Buffer.from(JSON.stringify(obj));
        if(body.length>1024&&!res.headersSent){
          // v3.10.41: ضغط غير حاجب — gzipSync كان بيوقف السيرفر كله تحت الضغط
          zlib.gzip(body,{level:4},(err,gz)=>{
            if(err||res.headersSent)return origJson(obj);
            res.set('Content-Type','application/json; charset=utf-8');
            res.set('Content-Encoding','gzip'); res.set('Vary','Accept-Encoding');
            res.send(gz);
          });
          return res;
        }
      }catch(e){}
      return origJson(obj);
    };
  }
  next();
});

// ⬇️ v3.10.49 تحميل تطبيق الأندرويد من الشات نفسه — نفس ملف APK الحالي دايمًا
const APP_INFO={name:'فلاشوو شات',developer:'احمد فلاشووو',developerNick:'فلاشووو',version:'2.8',versionCode:19,
  description:'تطبيق دردشة عربية كتابية وصوتية: غرف لكل الدول والاهتمامات، خاص وهمس، بث صوتي ومرئي، مكالمات، إيموشنات وإفيهات وكومكس، قصص وألعاب ومسابقات مع ميلو.',
  downloadPath:'/download/flashoo-chat.apk'};
function appApkFile(){return path.join(__dirname,'public','download','flashoo-chat.apk')}
function appInfo(){
  let size=0,sha256='';
  try{const buf=fs.readFileSync(appApkFile());size=buf.length;
    sha256=crypto.createHash('sha256').update(buf).digest('hex');}catch(e){}
  return {...APP_INFO,size,sha256};
}
app.get('/api/version',(req,res)=>{res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');res.set('Pragma','no-cache');res.set('Expires','0');res.set('X-Flashoo-Version',SITE_VERSION);res.json({version:SITE_VERSION,assetVersion:ASSET_VERSION,serverTime:Date.now()})});
app.get(['/api/health','/healthz'],(req,res)=>{res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');res.set('X-Flashoo-Version',SITE_VERSION);res.json(dbHealth())});
app.get('/api/app-info',(req,res)=>{res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');res.set('X-Flashoo-Version',SITE_VERSION);res.json(appInfo())});
// 🔄 v3.10.70 المالك يحدّث الشات عند كل المتصلين (كل عميل يرجع لنفس مكانه)
let _lastRefreshAll=0;
app.post('/api/owner-refresh-all',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  if(me.rank!=='malik')return res.status(403).json({error:'تحديث الشات عند الكل للمالك بس 👑'});
  const now=Date.now();
  if(now-_lastRefreshAll<30000)return res.status(429).json({error:'استنى شوية قبل تحديث الكل تاني 🔄'});
  _lastRefreshAll=now;
  let nClients=0; try{nClients=[...clients].filter(c=>c.readyState===1).length}catch(e){}
  broadcastAll({type:'forceRefresh',ts:now,by:me.nick});
  modLog(me,'refreshAllClients','تحديث الشات عند '+nClients+' متصل'); save();
  res.json({ok:true,clients:nClients});
});
app.get('/download/flashoo-chat.apk',(req,res)=>{
  const file=appApkFile();
  if(!fs.existsSync(file))return res.status(404).send('التطبيق مش متاح للتحميل دلوقتي');
  const info=appInfo();
  res.set('Content-Type','application/vnd.android.package-archive');
  res.set('Content-Disposition','attachment; filename="flashoo-chat.apk"');
  res.set('Content-Length',String(info.size));
  res.set('Cache-Control','no-cache, must-revalidate');
  res.set('X-Robots-Tag','noindex');
  if(info.sha256)res.set('ETag','"'+info.sha256.slice(0,32)+'"');
  if(req.headers['if-none-match']===res.get('ETag'))return res.status(304).end();
  fs.createReadStream(file).pipe(res);
});


// 🔎 v3.10.55 ملفات محركات البحث
app.use((req,res,next)=>{ if(req.path.startsWith('/api/'))res.set('X-Robots-Tag','noindex'); next(); });
app.get('/robots.txt',(req,res)=>{
  const o=siteOrigin(req);
  res.set('Content-Type','text/plain; charset=utf-8');
  res.set('Cache-Control','public, max-age=3600');
  res.send(['User-agent: *','Allow: /','Disallow: /api/','Disallow: /download/flashoo-chat.apk','',
    'Sitemap: '+o+'/sitemap.xml',''].join('\n'));
});
app.get('/sitemap.xml',(req,res)=>{
  const o=siteOrigin(req), today=new Date().toISOString().slice(0,10);
  const urls=Object.keys(SEO_PAGES).map(p=>
    '  <url><loc>'+o+(p==='/'?'/':p)+'</loc><lastmod>'+today+'</lastmod>'+
    '<changefreq>'+(p==='/'?'daily':'weekly')+'</changefreq>'+
    '<priority>'+(p==='/'?'1.0':p==='/rooms'?'0.9':'0.7')+'</priority></url>').join('\n');
  res.set('Content-Type','application/xml; charset=utf-8');
  res.set('Cache-Control','public, max-age=3600');
  res.send('<?xml version="1.0" encoding="UTF-8"?>\n'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls+'\n</urlset>\n');
});
app.get('/manifest.webmanifest',(req,res)=>{
  res.set('Content-Type','application/manifest+json; charset=utf-8');
  res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');
  res.json({name:'فلاشوو شات',short_name:'فلاشوو شات',lang:'ar',dir:'rtl',
    description:'شات عربي وغرف دردشة كتابية وصوتية لكل الدول والاهتمامات',
    start_url:'/?v=64',scope:'/',display:'standalone',
    background_color:'#0b1026',theme_color:'#0b1026',
    icons:[
      {src:'/icon-192.png?v=64',sizes:'192x192',type:'image/png',purpose:'any'},
      {src:'/icon-512.png?v=64',sizes:'512x512',type:'image/png',purpose:'any'},
      {src:'/icon.svg?v=64',sizes:'any',type:'image/svg+xml',purpose:'any'}]});
});
app.get(/^\/([A-Za-z0-9-]{8,128})\.txt$/,(req,res,next)=>{
  const seo=seoSettings();
  if(req.params[0]!==seo.indexNowKey)return next();
  res.set('Content-Type','text/plain; charset=utf-8');
  res.set('Cache-Control','public, max-age=3600');
  res.send(seo.indexNowKey);
});

app.use(express.static(path.join(__dirname, 'public'),{maxAge:0,etag:true,
  setHeaders:(res,filePath)=>{
    const versioned=res.req&&res.req.query&&String(res.req.query.v||'')===ASSET_VERSION;
    if(/index\.html$/i.test(filePath)||/\.html$/i.test(filePath)){
      res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');
      res.set('Pragma','no-cache');res.set('Expires','0');
    }else if(/\.(?:png|ico|svg|webp|mp4)$/i.test(filePath)&&versioned){
      res.set('Cache-Control','public, max-age=604800, immutable');
    }else{
      res.set('Cache-Control','no-cache, must-revalidate, max-age=0');
    }
    res.set('X-Flashoo-Version',SITE_VERSION);
  }}));

app.get('/api/prayer-times',async(req,res)=>{
  try{const data=await prayerTimesFor({city:req.query.city,countryCode:req.query.countryCode,
    timezone:req.query.timezone,method:req.query.method});
    res.set('Cache-Control','no-cache');return res.json(data);
  }catch(e){return res.status(500).json({ok:false,error:'مواقيت الصلاة مش متاحة دلوقتي'})}
});
app.get('/api/bootstrap', (req, res) => {
  res.set('Cache-Control','no-store, no-cache, must-revalidate, max-age=0');res.set('Pragma','no-cache');res.set('Expires','0');res.set('X-Flashoo-Version',SITE_VERSION);
  if(req.query.lite){ // تحديث خفيف لصفحة الدخول: غرف واسم الموقع بس
    const st=ownerSettings();
    return res.json({lite:true,version:SITE_VERSION,rooms:publicRooms(),
      site:st.site,maintenance:st.maintenance,allowRegistration:st.allowRegistration,accountThemeDefault:st.accountThemeDefault,accountThemes:ACCOUNT_THEMES,app:appInfo()});
  }
  res.json({ ownerExists: db.users.some(u => u.rank === 'malik'), ownerNick: OWNER_NICK,
    rooms: publicRooms(), announcement: db.announcement || '', version: SITE_VERSION,
    ...publicSettings(), app:appInfo(), welcomeVideo:(db.settings&&db.settings.welcomeVideo)||null, voiceRooms:voiceList() });
});

const _imgCache = new Map();
app.get('/api/img/:id/:kind', (req, res) => {
  const kind = req.params.kind;
  if (!['avatar','cover','profileBgCustom'].includes(kind)) return res.status(404).end();
  const u = db.users.find(x => x.id === req.params.id);
  const v = u && (kind==='avatar'?u.avatar:unifiedProfileImage(u));
  if (!v || !String(v).startsWith('data:')) return res.status(404).end();
  // v3.10.41: كاش فك الصورة — من غيره كل طلب صورة يفك base64 ويحسب sha1 من جديد
  const ck = req.params.id + '/' + kind;
  let c = _imgCache.get(ck);
  if (!c || c.src !== v) {
    const m = String(v).match(/^data:(image\/[a-z+]+);base64,([\s\S]+)$/);
    if (!m) return res.status(404).end();
    const buf = Buffer.from(m[2], 'base64');
    c = { src: v, buf, type: m[1], etag: '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20) + '"' };
    if (_imgCache.size > 300) _imgCache.clear();
    _imgCache.set(ck, c);
  }
  const buf = c.buf, etag = c.etag;
  res.set('Content-Type', c.type);
  res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.set('ETag', etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.send(buf);
});

app.get('/api/efehat/:id/audio', (req, res) => {
  const stored=customCatalog('efehat').find(x=>x.id===req.params.id);
  const g=stored?applyCatalogEdit('efehat',{...stored}):catalogEdit('efehat',req.params.id);
  if(!g||!g.audio||catalogRemoved('efehat',g.id)||catalogDisabled('efehat',g.id))
    return res.status(404).end();
  const m=String(g.audio).match(/^data:audio\/mpeg;base64,([\s\S]+)$/);
  if(!m)return res.status(404).end();
  const buf=Buffer.from(m[1],'base64');
  const etag='"'+crypto.createHash('sha1').update(buf).digest('hex').slice(0,20)+'"';
  res.set('Content-Type','audio/mpeg');
  res.set('Cache-Control','public, max-age=86400, stale-while-revalidate=604800');
  res.set('ETag',etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.send(buf);
});

app.get('/api/animated-faces/:id/image', (req, res) => {
  const stored=customCatalog('animatedFaces').find(x=>x.id===req.params.id);
  const g=stored?applyCatalogEdit('animatedFaces',{...stored}):catalogEdit('animatedFaces',req.params.id);
  if(!g||!g.imageData||catalogRemoved('animatedFaces',g.id)||catalogDisabled('animatedFaces',g.id))
    return res.status(404).end();
  const m=String(g.imageData).match(/^data:(image\/(?:gif|png|jpeg|webp));base64,([\s\S]+)$/);
  if(!m)return res.status(404).end();
  const buf=Buffer.from(m[2],'base64');
  const etag='"'+crypto.createHash('sha1').update(buf).digest('hex').slice(0,20)+'"';
  res.set('Content-Type',m[1]);
  res.set('Cache-Control','public, max-age=86400, stale-while-revalidate=604800');
  res.set('ETag',etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.send(buf);
});

app.get('/api/cinema-stickers/:id/image', (req, res) => {
  const stored=customCatalog('cinemaStickers').find(x=>x.id===req.params.id);
  const g=stored?applyCatalogEdit('cinemaStickers',{...stored}):catalogEdit('cinemaStickers',req.params.id);
  if(!g||!g.imageData||catalogRemoved('cinemaStickers',g.id)||catalogDisabled('cinemaStickers',g.id))
    return res.status(404).end();
  const m=String(g.imageData).match(/^data:(image\/(?:gif|png|jpeg|webp));base64,([\s\S]+)$/);
  if(!m)return res.status(404).end();
  const buf=Buffer.from(m[2],'base64');
  const etag='"'+crypto.createHash('sha1').update(buf).digest('hex').slice(0,20)+'"';
  res.set('Content-Type',m[1]);
  res.set('Cache-Control','public, max-age=86400, stale-while-revalidate=604800');
  res.set('ETag',etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.send(buf);
});

app.get('/api/uploaded-stickers/:id/image', (req, res) => {
  const stored=customCatalog('uploadedStickers').find(x=>x.id===req.params.id);
  const g=stored?applyCatalogEdit('uploadedStickers',{...stored}):catalogEdit('uploadedStickers',req.params.id);
  if(!g||!g.imageData||catalogRemoved('uploadedStickers',g.id)||catalogDisabled('uploadedStickers',g.id))
    return res.status(404).end();
  const m=String(g.imageData).match(/^data:(image\/(?:gif|png|jpeg|webp));base64,([\s\S]+)$/);
  if(!m)return res.status(404).end();
  const buf=Buffer.from(m[2],'base64');
  const etag='"'+crypto.createHash('sha1').update(buf).digest('hex').slice(0,20)+'"';
  res.set('Content-Type',m[1]);
  res.set('Cache-Control','public, max-age=86400, stale-while-revalidate=604800');
  res.set('ETag',etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.send(buf);
});

app.get('/api/comics', (req, res) => {
  const items=Object.values(comicsCatalog());
  const categories=[...COMICS_CATS,...new Set(items.map(x=>x.cat).filter(c=>c&&!COMICS_CATS.includes(c)))];
  const version=comicsVersion();
  const etag='"comics-'+version+'"';
  res.set('Cache-Control','no-cache, must-revalidate');
  res.set('ETag',etag);
  if(req.headers['if-none-match']===etag)return res.status(304).end();
  res.json({version,categories,items});
});

// 🌐 بحث الكومكس/الصور على النت من مصادر مرخصة، والسيرفر هو اللي بيكلم المصادر
app.post('/api/comics/search',async(req,res)=>{
  const me=auth(req,res);if(!me)return;
  const f=funSettings();
  if(f.comics===false&&!isMalik(me))return res.status(403).json({error:'🗯️ الكومكس مقفول من المالك دلوقتي'});
  const q=String(req.body.q||'').replace(/\s+/g,' ').trim().slice(0,80);
  if(q.length<2)return res.status(400).json({error:'اكتب اسم أو كلمة للبحث على النت 🌐'});
  if(bannedHit(q))return res.status(400).json({error:'في كلمة محظورة في البحث'});
  const key=me.id||me.nick,now=Date.now();
  const hits=(externalComicRate.get(key)||[]).filter(t=>now-t<60000);
  if(hits.length>=20)return res.status(429).json({error:'بحثت كتير على النت، استنى دقيقة 🌐'});
  hits.push(now);externalComicRate.set(key,hits);
  try{
    const data=await searchExternalComics(q,String(req.body.cursor||''),12);
    res.json(data);
  }catch(e){
    res.status(502).json({error:'بحث النت مش متاح دلوقتي، المصادر المرخصة مشغولة. جرب تاني بعد شوية 🌐'});
  }
});

// 💾 حفظ نتيجة نت مختارة في مكتبة الكومكس: مالك وأونر 100 بس، وببيانات المصدر والترخيص
app.post('/api/comics/save-external',(req,res)=>{
  const me=auth(req,res);if(!me)return;
  if(!canEditDeleteCatalog(me,'comics'))
    return res.status(403).json({error:'حفظ كومكس النت للمالك والأونر 100 بس 👑'});
  const found=externalComicById(req.body.resultId);
  if(!found)return res.status(404).json({error:'نتيجة البحث انتهت، ابحث تاني واحفظها 🌐'});
  const existing=customCatalog('comics').find(x=>x.external&&
    (x.sourcePage===found.sourcePage||x.imageUrl===found.imageUrl));
  if(existing&&!catalogRemoved('comics',existing.id))
    return res.json({ok:true,item:applyCatalogEdit('comics',{...existing}),already:true,version:comicsVersion()});
  if(customCatalog('comics').length>=500)
    return res.status(400).json({error:'وصلت لحد الكومكس المحفوظ، احذف حاجة الأول'});
  const caption=String(req.body.caption||found.caption||found.title||'كومكس من النت').trim().slice(0,90);
  const cat=[...COMICS_CATS,COMICS_SAVED_CAT].includes(req.body.cat)?req.body.cat:COMICS_SAVED_CAT;
  const item={id:'cust-com-'+crypto.randomBytes(5).toString('hex'),name:caption,text:caption,caption,
    title:found.title,icon:'🌐',cat,scene:'laugh',character:'boy',prop:'star',palette:'sunny',
    external:true,imageUrl:found.imageUrl,thumbUrl:found.thumbUrl||found.imageUrl,
    source:found.source,sourceId:found.sourceId,sourcePage:found.sourcePage,
    license:found.license,licenseUrl:found.licenseUrl,artist:found.artist,
    width:found.width||0,height:found.height||0,query:found.query||'',
    savedBy:me.nick,savedAt:Date.now(),custom:true};
  systemSettings().catalogs.comics.push(item);
  modLog(me,'comicsSaveExternal',caption+' · '+found.source+' · '+found.license);
  save();broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
  res.json({ok:true,item,version:comicsVersion()});
});

app.post('/api/claim-owner', (req, res) => {
  if (db.users.some(u => u.rank === 'malik')) return res.status(400).json({ error: 'حساب المالك اتعمل خلاص' });
  const nick = cleanNick(req.body.nick) || OWNER_NICK;
  const pass = String(req.body.password || '');
  if (pass.length < 4) return res.status(400).json({ error: 'كلمة السر قصيرة، خليها 4 حروف على الأقل' });
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم' });
  const u = newUser(nick, pass, 'malik');
  const _info=captureConn(u, req);
  db.users.push(u); const daily=dailyCheck(u); recordDetection(u,req,'claim',_info); save();
  res.json({ token: issueToken(u.id,_info), user: privateUser(u), daily });
});

app.post('/api/register', (req, res) => {
  const maint=maintenanceBlock(null);
  if(maint)return res.status(503).json({error:'🛠️ '+maint});
  if(ownerSettings().allowRegistration===false)
    return res.status(403).json({error:'التسجيل مقفول من المالك دلوقتي، ادخل كزائر أو استنى يفتحه'});
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  if (!nick || pass.length < 4) return res.status(400).json({ error: 'اكتب اسم وكلمة سر 4 حروف على الأقل' });
  if (req.body.confirmPassword !== undefined && String(req.body.confirmPassword) !== pass)
    return res.status(400).json({ error: 'تأكيد كلمة المرور مش زي كلمة المرور' });
  const regAge = Number(req.body.age);
  if (req.body.age !== undefined && req.body.age !== '' && !(regAge>=18&&regAge<=99))
    return res.status(400).json({error:'العمر لازم يكون من 18 إلى 99، الموقع للبالغين 18+ فقط'});
  if (req.body.gender !== undefined && req.body.gender !== '' && !['male','female'].includes(req.body.gender))
    return res.status(400).json({error:'اختار النوع ذكر أو أنثى'});
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده مستخدم، اختار غيره' });
  const _vpnInfo=req._secInfo||clientInfo(req);
  const _secMsg=entrySecurity({nick,rank:'member',id:''},_vpnInfo,'register');
  if(_secMsg)return res.status(403).json({error:_secMsg});
  const _vpnMsg=vpnBlock({nick,rank:'member',id:''},_vpnInfo);
  if(_vpnMsg)return res.status(403).json({error:_vpnMsg});
  const u = newUser(nick, pass, 'member');
  if (regAge) u.age=regAge;
  if (['male','female'].includes(req.body.gender)) u.gender=req.body.gender;
  const _info=captureConn(u, req);
  db.users.push(u); const daily=dailyCheck(u); recordDetection(u,req,'register',_info); save();
  res.json({ token: issueToken(u.id,_info), user: privateUser(u), daily });
});

app.post('/api/login', (req, res) => {
  expireTimedBans();
  const nick = cleanNick(req.body.nick);
  const pass = String(req.body.password || '');
  const u = db.users.find(x => x.nick === nick || (x.email && x.email.toLowerCase() === nick.toLowerCase()));
  const _preInfo=req._secInfo||clientInfo(req);
  if(u&&u.rank==='malik'){
    const lockMsg=ownerLoginLockMessage(u);
    if(lockMsg)return res.status(423).json({error:lockMsg});
  }
  if (!u || hashPass(pass, u.salt) !== u.passHash) {
    if(u&&u.rank==='malik')ownerLoginFailed(u,_preInfo);
    const failMsg=loginFailureSecurity(nick,_preInfo,u);
    return res.status(failMsg?429:401).json({ error: failMsg||'الاسم أو كلمة السر غلط' });
  }
  clearVpnBanForExempt(u);refreshBanExpiry(u);
  if (u.banned) { const bp=banPayload(u,u.vpnBan?VPN_BAN_MSG:u.banReason,u.banExpires?Math.max(1,Math.ceil((u.banExpires-Date.now())/60000)):0,u.banBy);
    return res.status(403).json({ error:'لقد تم حظرك', banned:true, ban:bp }); }
  const maint=maintenanceBlock(u);
  if(maint)return res.status(503).json({error:'🛠️ '+maint});
  const _info=captureConn(u, req);
  const _secMsg=entrySecurity(u,_info,'login');
  if(_secMsg)return res.status(403).json({error:_secMsg});
  const _vpnMsg=vpnBlock(u,_info);
  if(_vpnMsg)return res.status(403).json({error:_vpnMsg});
  if(u.rank==='malik')ownerLoginSucceeded(u,_info);
  const daily=dailyCheck(u); recordDetection(u,req,'login',_info); save();
  res.json({ token: issueToken(u.id,_info), user: privateUser(u), daily });
});

app.post('/api/guest', (req, res) => {
  expireTimedBans();
  const maint=maintenanceBlock(null);
  if(maint)return res.status(503).json({error:'🛠️ '+maint});
  if (db.settings && db.settings.allowGuests===false)
    return res.status(403).json({ error: 'دخول الزوار مقفول من الإدارة دلوقتي، سجل عضوية' });
  const nick = cleanNick(req.body.nick);
  if (!nick) return res.status(400).json({ error: 'اكتب اسمك' });
  const age = Number(req.body.age);
  if (!(age>=18 && age<=99)) return res.status(400).json({ error: 'اختار عمرك من 18 إلى 99، الموقع للبالغين 18+ فقط' });
  const gender = req.body.gender;
  if (!['male','female'].includes(gender)) return res.status(400).json({ error: 'اختار النوع ذكر أو أنثى' });
  const _vpnInfo=req._secInfo||clientInfo(req); const ip=_vpnInfo.ip;
  const _secMsg=entrySecurity({nick,rank:'guest',id:''},_vpnInfo,'guest');
  if(_secMsg)return res.status(403).json({error:_secMsg});
  const _guestBan=(db.guestBans||[]).find(b=>(!b.expires||b.expires>Date.now())&&(b.nick===nick || (b.ip && ip && b.ip===ip)));
  if (_guestBan) { const bp=banPayload({nick,rank:'guest',banExpires:_guestBan.expires||0},
      _guestBan.reason==='vpn'?VPN_BAN_MSG:(_guestBan.reason||'حظر بقرار الإدارة'),
      _guestBan.expires?Math.max(1,Math.ceil((_guestBan.expires-Date.now())/60000)):0,_guestBan.by);
    return res.status(403).json({ error:'لقد تم حظرك', banned:true, ban:bp }); }
  const _vpnMsg=vpnBlock({nick,rank:'guest',id:''},_vpnInfo);
  if(_vpnMsg)return res.status(403).json({error:_vpnMsg});
  if (db.users.some(u => u.nick === nick)) return res.status(400).json({ error: 'الاسم ده عضوية مسجلة، سجل دخول أو غير الاسم' });
  const g = { id: 'guest-' + crypto.randomUUID(), nick, rank: 'guest', points: 0, gold: 0,
    color: '', avatar: '', bio: '', country: '', statusText: '', fontColor: '', fontSize: 16, publicZoom: 100, publicFont: 'Cairo', publicFontSize: 15, age, gender, theme:accountThemeDefault(), dark:ACCOUNT_THEMES_DARK.includes(accountThemeDefault()) };
  const _info=captureConn(g, req);
  g.deviceKey=_info?_info.deviceKey:''; guests.set(g.id, g); recordDetection(g,req,'guest',_info);
  res.json({ token: issueToken(g.id,_info), user: publicUser(g) });
});

function auth(req, res) {
  expireTimedBans();
  const u = userByToken(req.headers['x-token'] || '');
  if (!u) { res.status(401).json({ error: 'سجل دخول الأول' }); return null; }
  return u;
}
function memberOnly(req, res) {
  const u = auth(req, res);
  if (u && u.rank === 'guest') { res.status(403).json({ error: 'دي للعضو المسجل بس' }); return null; }
  return u;
}


app.post('/api/guest-theme',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  const theme=validAccountTheme(req.body&&req.body.theme);
  if(!theme)return res.status(400).json({error:'اختار ثيم صح 🎨'});
  me.theme=theme; me.dark=ACCOUNT_THEMES_DARK.includes(theme);
  if(me.rank!=='guest')save();
  return res.json({ok:true,theme});
});

// البروفايل وإعدادات الحساب
app.post('/api/profile', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const b = req.body || {};
  const pendingImages=[];
  if (b.avatar !== undefined) {
    const a = String(b.avatar || '');
    if(a){const e=imageError(a,'الصورة الشخصية'); if(e)return res.status(400).json({error:e});}
    if(a&&a!==me.avatar&&imageModerationOn(me)){queueImage(me,'avatar',{image:a});pendingImages.push('avatar');}
    else me.avatar = a;
  }
  if (b.bio !== undefined) me.bio = String(b.bio).slice(0, 200);
  if (b.displayCountryCode !== undefined || b.countryCode !== undefined) {
    if(!setDisplayCountry(me,b.displayCountryCode!==undefined?b.displayCountryCode:b.countryCode))
      return res.status(400).json({error:'🌍 اختار دولة صح من القائمة'});
  } else if (b.country !== undefined) me.country = String(b.country).slice(0, 40);
  if (b.hideCountry !== undefined) me.hideCountry = !!b.hideCountry;
  if (b.city !== undefined) me.city = String(b.city).slice(0, 40);
  if (b.prayerEnabled !== undefined) me.prayerEnabled=!!b.prayerEnabled;
  if (b.prayerCity !== undefined) me.prayerCity=String(b.prayerCity||'').trim().slice(0,60);
  if (b.prayerCountryCode !== undefined) me.prayerCountryCode=validCountryCode(b.prayerCountryCode);
  if (b.prayerTimezone !== undefined) me.prayerTimezone=validTimezone(b.prayerTimezone);
  if (b.prayerMethod !== undefined) me.prayerMethod=PRAYER_METHOD_ANGLES[Math.floor(Number(b.prayerMethod)||0)]?Math.floor(Number(b.prayerMethod)):0;
  if (b.gender !== undefined) me.gender = ['male','female'].includes(b.gender) ? b.gender : me.gender;
  if (b.age !== undefined) { const a=Number(b.age); if(a>=18&&a<=99) me.age=a; }
  for (const k of ['showLastSeen','showFriends','showGifts','acceptWhisper','acceptCalls','acceptFriendReq','notifEnabled','acceptSaraha'])
    if (b[k] !== undefined) me[k] = !!b[k];
  if (b.statusText !== undefined) me.statusText = String(b.statusText).slice(0, 80);
  if (b.email !== undefined) me.email = String(b.email).slice(0, 120);
  if (b.nameColor !== undefined) me.nameColor = /^#[0-9a-f]{6}$/i.test(b.nameColor) ? b.nameColor : '';
  if (b.fontColor !== undefined) me.fontColor = /^#[0-9a-f]{6}$/i.test(b.fontColor) ? b.fontColor : '';
  if (b.fontSize !== undefined) me.fontSize = Math.min(20, Math.max(12, Number(b.fontSize) || 16));
  if (b.publicZoom !== undefined) me.publicZoom = Math.min(160, Math.max(70, Math.round((Number(b.publicZoom) || 100) / 5) * 5));
  if (b.publicFont !== undefined) me.publicFont = NAME_FONTS.includes(b.publicFont) ? b.publicFont : 'Cairo';
  if (b.publicFontSize !== undefined) me.publicFontSize = Math.min(22, Math.max(12, Math.round(Number(b.publicFontSize) || 15)));
  if (b.hidden !== undefined) {
    if(b.hidden&&!isMalik(me)&&RANKS[me.rank].power<80&&!isVip(me)&&(me.invisibleUntil||0)<=Date.now())
      return res.status(403).json({error:'👻 وضع الإخفاء ميزة مميزة: اشتريه من المتجر أو فعّل VIP'});
    me.hidden = !!b.hidden;
  }
  if (b.privateMode !== undefined) me.privateMode = ['all','friends','closed'].includes(b.privateMode) ? b.privateMode : 'all';
  if (b.autoWelcome !== undefined) me.autoWelcome = String(b.autoWelcome).slice(0, 200);
  if (b.sounds !== undefined) me.sounds = !!b.sounds;
  if (b.entranceFx !== undefined) me.entranceFx = !!b.entranceFx;
  if (b.entranceSound !== undefined) me.entranceSound = !!b.entranceSound;
  if (b.entranceOn !== undefined) me.entranceOn = !!b.entranceOn;
  if (b.entranceStyle !== undefined) {
    const v=String(b.entranceStyle||'auto');
    me.equipped=me.equipped||{};
    if(v==='auto') delete me.equipped.entrance;
    else if(ENTRANCE_STYLES.includes(v)&&holoAccess(me,v))
      me.equipped.entrance='entrance-'+v;
    else return res.status(403).json({error:'تأثير الدخول ده مش متاح ليك دلوقتي: '+(ENTRANCE_STYLES.includes(v)?holoAccessLabel(v):'غير معروف')+' 👑'});
  }
  if (b.dark !== undefined) me.dark = !!b.dark;
  if (b.theme !== undefined) { me.theme=validAccountTheme(b.theme)||accountThemeDefault(); me.dark=ACCOUNT_THEMES_DARK.includes(me.theme); }
  if (b.whisperMode !== undefined) { me.whisperMode=['all','friends','closed'].includes(b.whisperMode)?b.whisperMode:'all';
    me.acceptWhisper=me.whisperMode!=='closed'; }
  if (b.voiceCard !== undefined) {
    if(funSettings().voiceCard===false&&!isMalik(me))return res.status(403).json({error:'🎙️ بطاقة الصوت مقفولة من المالك دلوقتي'});
    const a=String(b.voiceCard||'');
    if(a&&(!/^data:audio\/(webm|ogg|mpeg|mp4|wav|x-m4a);base64,/.test(a)||a.length>900000))
      return res.status(400).json({error:'بطاقة الصوت لازم مقطع قصير 5 ثواني بصيغة صوت صح'});
    const dur=Number(b.voiceCardDur)||0;
    if(a&&dur>6.5)return res.status(400).json({error:'بطاقة الصوت 5 ثواني بس يا بطل 🎙️'});
    me.voiceCard=a; me.voiceCardDur=a?Math.min(6,dur||5):0;
  }
  // v3.10.15: رفع واحد يظبط الغلاف والخلفية معا، من غير سعر منفصل للخلفية
  const unifiedUpload=(a)=>{
    if(a){const e=imageError(a,'صورة الغلاف والخلفية'); if(e)return e;}
    if(a&&a!==unifiedProfileImage(me)&&imageModerationOn(me)){queueImage(me,'cover',{image:a});pendingImages.push('cover');}
    else setUnifiedProfileImage(me,a);
    return '';};
  if (b.cover !== undefined){const e=unifiedUpload(String(b.cover||''));if(e)return res.status(400).json({error:e});}
  if (b.profileBgCustom !== undefined){const e=unifiedUpload(String(b.profileBgCustom||''));if(e)return res.status(400).json({error:e});}
  if (b.profileBg !== undefined) {
    const id=String(b.profileBg||'');const bs=profileBgSettings();
    if(id&&!bs.enabled&&!isMalik(me))return res.status(403).json({error:'🖼️ خلفيات البروفايل مقفولة من المالك دلوقتي'});
    if(id==='custom'){
      if(!unifiedProfileImage(me))return res.status(400).json({error:'ارفع صورة الغلاف والخلفية الأول 🖼️'});
    }else if(id){
      if(!profileBgById(id))return res.status(400).json({error:'خلفية بروفايل غلط'});
      if(!profileBgAvailable(id)&&!isMalik(me))return res.status(403).json({error:'🖼️ الخلفية دي مش متاحة من المالك دلوقتي'});
      if(!profileBgEntitled(me,id))return res.status(403).json({error:'🖼️ الخلفية دي بـ '+profileBgPrice(id)+' دهب، اشتريها من خلفيات البروفايل في حسابك أو استنى منحة المالك'});
      me.profileBgOwned=[...new Set([...(me.profileBgOwned||[]),id])];
    }else{
      // من غير خلفية = شيل الصورة الموحدة من الغلاف والخلفية معا
      if(b.cover===undefined&&b.profileBgCustom===undefined)setUnifiedProfileImage(me,'');
    }
    me.profileBg=id;
  }
  if (b.profileBgPos !== undefined||b.coverPos !== undefined){
    const p=cleanImgPos(b.coverPos!==undefined?b.coverPos:b.profileBgPos,50);
    me.coverPos=p;me.profileBgPos={...p};}
  if (b.avatarPos !== undefined) me.avatarPos = cleanImgPos(b.avatarPos,35);
  if (b.profileSong !== undefined){
    if(!b.profileSong)me.profileSong=null;
    else{const url=String(b.profileSong.url||'').slice(0,300);
      const id=ytIdOf(b.profileSong.id)||ytIdOf(url);
      if(!/^[\w-]{6,20}$/.test(id))return res.status(400).json({error:'حط رابط يوتيوب صح لأغنية البروفايل'});
      me.profileSong={id,title:String(b.profileSong.title||'أغنية البروفايل').slice(0,120),url:'https://www.youtube.com/watch?v='+id};}}
  if (b.nameStyle !== undefined) {
    const ns=nameStyleSettings();
    const wanted=cleanNameStyle(b.nameStyle);
    if(wanted.neonId){
      if(ns.neonEnabled===false&&!isMalik(me))return res.status(403).json({error:'🌈 ألوان النيون مقفولة من المالك دلوقتي'});
      if(!neonEntitled(me,wanted.neonId))
        return res.status(403).json({error:'🌈 لون النيون ده بـ '+neonPrice(wanted.neonId)+' دهب، اشتريه من ألوان النيون في حسابك أو استنى منحة المالك'});
      me.neonOwned=[...new Set([...(me.neonOwned||[]),wanted.neonId])];
      const nc=neonById(wanted.neonId);wanted.color=nc.color;wanted.color2=nc.color2;wanted.gradient=true;wanted.glow=true;
    }
    const isDefault=wanted.font==='Cairo'&&!wanted.neonId&&!wanted.color&&!wanted.gradient&&!wanted.glow&&wanted.decoration==='none';
    const onlyNeon=!!wanted.neonId&&wanted.font==='Cairo'&&wanted.decoration==='none';
    if(!isDefault&&!ns.enabled&&!isMalik(me))return res.status(403).json({error:'🎨 تشكيل النيم مقفول من المالك دلوقتي'});
    if(!isDefault&&!onlyNeon&&!nameStyleUnlocked(me))
      return res.status(403).json({error:'🎨 تشكيل النيم محتاج فتحه الأول من حسابك بالدهب أو الجواهر، أو منحة من المالك'});
    me.nameStyle=wanted;
    if(wanted.color)me.nameColor=wanted.color;
  }
  save(); broadcastPresence();
  res.json({ ok: true, user: privateUser(me), pendingImages,
    pendingMessage:pendingImages.length?'🖼️ صورتك اتبعتت لمراجعة المالك، هتظهر أول ما يوافق عليها':'' });
});
function meHandler(req,res){
  const me = auth(req,res); if(!me) return;
  clearVpnBanForExempt(me);
  const maint=maintenanceBlock(me);
  if(maint)return res.status(503).json({error:'🛠️ '+maint});
  const _info=captureConn(me,req);
  const _secMsg=entrySecurity(me,_info,'restore');
  if(_secMsg)return res.status(403).json({error:_secMsg});
  const _vpnMsg=vpnBlock(me,_info);
  if(_vpnMsg)return res.status(403).json({error:_vpnMsg});
  recordDetection(me,req,'restore',_info);
  const daily=dailyCheck(me);
  res.json({ user: me.rank==='guest'?publicUser(me):privateUser(me), daily });
}
app.post('/api/me', meHandler);
app.get('/api/me', meHandler);
app.post('/api/logout', (req,res)=>{ const _u=userByToken(req.headers['x-token']||'');
  if(_u)recordDetection(_u,req,'logout');
  revokeToken(req.headers['x-token']||''); res.json({ok:true}); });

// الأصدقاء والحظر الشخصي
app.post('/api/friends', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const { action } = req.body || {};
  if (me.rank==='guest' && !['block','unblock'].includes(action))
    return res.status(403).json({ error: 'دي للعضو المسجل بس' });
  const target = findPerson(req.body.targetId, req.body.targetNick);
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
    const forcedBlocked=(db.forcedIgnores||[]).filter(x=>x.active!==false&&(x.aId===me.id||x.bId===me.id))
      .map(x=>{const other=db.users.find(u=>u.id===(x.aId===me.id?x.bId:x.aId));
        return other?{...publicUser(other),forced:true,forcedBy:x.by,forcedAt:x.ts,reason:x.reason||''}:null;})
      .filter(Boolean);
    return res.json({ friends, blocked, forcedBlocked, friendPending:incomingFriendCount(me.id), unread:unreadNotifCount(me.id) });
  }
  if (!target) return res.status(404).json({ error: 'العضو مش موجود دلوقتي، حدث قائمة المتصلين وجرب تاني' });
  if (target.id === me.id) return res.status(400).json({ error: 'ما ينفعش مع نفسك' });
  if (target.rank==='guest' && !['block','unblock'].includes(action))
    return res.status(400).json({ error: 'الزائر ما عندوش طلبات صداقة، ابعتله خاص أو همس' });
  if (action === 'request') {
    if (target.acceptFriendReq===false) return res.status(403).json({ error: 'العضو قافل طلبات الصداقة' });
    const _ie=ignoreError(me,target); if(_ie)return res.status(403).json({error:_ie});
    if (db.friends.some(f => (f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)))
      return res.status(400).json({ error: 'في طلب أو صداقة موجودة بالفعل' });
    db.friends.push({ a: me.id, b: target.id, status: 'pending', ts: Date.now() });
    notify(target.id, 'friendRequest', '🤝 ' + me.nick + ' بعتلك طلب صداقة، دوس ⚑ طلباتي فوق عشان تقبل أو ترفض', {fromId:me.id,fromNick:me.nick});
  } else if (action === 'accept') {
    const f = db.friends.find(f => f.a === target.id && f.b === me.id && f.status === 'pending');
    if (!f) return res.status(404).json({ error: 'مافيش طلب صداقة منه' });
    f.status = 'accepted';
    notify(target.id, 'friendAccepted', '🤝 ' + me.nick + ' قبل طلب صداقتك وبقيتوا أصدقاء', {fromId:me.id,fromNick:me.nick});
  } else if (action === 'reject' || action === 'cancel' || action === 'unfriend') {
    db.friends = db.friends.filter(f => !((f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)));
  } else if (action === 'block') {
    if (!isBlocked(me.id, target.id)) db.blocks.push({ a: me.id, b: target.id, ts: Date.now() });
    db.friends = db.friends.filter(f => !((f.a === me.id && f.b === target.id) || (f.a === target.id && f.b === me.id)));
  } else if (action === 'unblock') {
    const hadNormal=db.blocks.some(x=>x.a===me.id&&x.b===target.id);
    db.blocks = db.blocks.filter(x => !(x.a === me.id && x.b === target.id));
    if(forcedIgnoreBetween(me.id,target.id)){
      save();
      return res.status(403).json({ error:'🔒 ده تجاهل إجباري من الإدارة بينك وبين '+target.nick+'، فكه من الإدارة بس',forced:true,removedNormal:hadNormal });
    }
  } else return res.status(400).json({ error: 'إجراء مش معروف' });
  save(); sendIgnoreUpdate(me.id);
  res.json({ ok: true, targetNick:target.nick,
    blockedIds:db.blocks.filter(x=>x.a===me.id).map(x=>x.b),
    forcedIgnoreIds:forcedIgnoreIdsFor(me.id) });
});

// 🎭 بوت الحرامي: لعبة دهب الشات بس، سرقة/درع/سجل/حرامية بحدود المالك
function thiefSettings(){
  db.settings=db.settings||{};
  const t=db.settings.thief=db.settings.thief||{};
  const num=(v,d,lo,hi)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,Math.round(n))):d;};
  t.enabled=t.enabled!==false;
  t.min=num(t.min,10,1,100000);t.max=Math.max(t.min,num(t.max,500,1,1000000));
  t.fee=num(t.fee,5,0,100000);t.success=num(t.success,45,0,100);
  t.shieldPrice=num(t.shieldPrice,100,0,1000000);t.shieldHours=num(t.shieldHours,24,1,720);
  t.cooldownSec=num(t.cooldownSec,60,0,86400);
  return t;
}
function thiefStateFor(me){
  const t=thiefSettings(),now=Date.now();
  const log=(db.thiefLog||[]).filter(x=>x.fromId===me.id||x.toId===me.id).slice(-50).reverse();
  const board=db.users.filter(u=>u.rank!=='malik'&&((u.stats&&u.stats.stolenTotal)||0)>0)
    .sort((a,b)=>((b.stats.stolenTotal||0)-(a.stats.stolenTotal||0))).slice(0,20)
    .map(u=>({id:u.id,nick:u.nick,avatar:u.avatar||'',stolenTotal:u.stats.stolenTotal||0,
      wins:u.stats.thiefWins||0,losses:u.stats.thiefLosses||0}));
  return {settings:t,gold:isMalik(me)?'∞':(me.gold||0),isMalik:isMalik(me),
    shieldUntil:me.thiefShieldUntil||0,shieldActive:(me.thiefShieldUntil||0)>now,
    cooldownLeft:Math.max(0,Math.ceil(((me.thiefLastAt||0)+t.cooldownSec*1000-now)/1000)),
    stats:{wins:(me.stats&&me.stats.thiefWins)||0,losses:(me.stats&&me.stats.thiefLosses)||0,
      stolenTotal:(me.stats&&me.stats.stolenTotal)||0,lostTotal:(me.stats&&me.stats.lostTotal)||0},
    log,board};
}
app.post('/api/thief',(req,res)=>{
  const me=memberOnly(req,res);if(!me)return;
  const action=String(req.body.action||'state'),t=thiefSettings(),now=Date.now();
  db.thiefLog=db.thiefLog||[];
  if(action==='state'||action==='log'||action==='board')
    return res.json({ok:true,...thiefStateFor(me)});
  if(action==='search'){
    const q=normLoose(String(req.body.q||''));
    const members=db.users.filter(u=>u.id!==me.id&&u.rank!=='malik'&&!u.banned
      &&(!q||normLoose(u.nick).includes(q)))
      .slice(0,30).map(u=>({id:u.id,nick:u.nick,avatar:u.avatar||'',gold:u.gold||0,
        shieldActive:(u.thiefShieldUntil||0)>now,online:personOnline(u.id)}));
    return res.json({ok:true,members,settings:t});
  }
  if(!t.enabled&&!isMalik(me))
    return res.status(403).json({error:'🎭 بوت الحرامي مقفول من المالك دلوقتي'});
  if(action==='buyShield'){
    if(isMalik(me))return res.status(400).json({error:'المالك محمي أصلًا ومش بيتلعب ضده 👑'});
    if((me.gold||0)<t.shieldPrice)
      return res.status(400).json({error:'دهبك مش كفاية، الدرع بـ '+t.shieldPrice+' دهب'});
    me.gold-=t.shieldPrice;
    me.thiefShieldUntil=Math.max(now,me.thiefShieldUntil||0)+t.shieldHours*3600*1000;
    save();
    return res.json({ok:true,...thiefStateFor(me)});
  }
  if(action==='steal'){
    if(isMalik(me))return res.status(400).json({error:'المالك كنزه لا ينتهي ومش بيسرق ولا بيتسرق 👑'});
    const target=db.users.find(u=>u.id===String(req.body.targetId||''))
      ||db.users.find(u=>u.nick===cleanNick(req.body.targetNick));
    if(!target)return res.status(404).json({error:'اختار عضو مسجل من البحث الأول'});
    if(target.id===me.id)return res.status(400).json({error:'ما ينفعش تسرق نفسك 😂'});
    if(target.rank==='malik')return res.status(403).json({error:'المالك محمي ومش بيتسرق 👑'});
    if(target.banned)return res.status(403).json({error:'العضو ده محظور، اختار غيره'});
    if(forcedIgnoreBetween(me.id,target.id))
      return res.status(403).json({error:'🔒 في تجاهل إجباري بينك وبين العضو ده'});
    const amount=Math.round(Number(req.body.amount));
    if(!Number.isFinite(amount)||amount<t.min||amount>t.max)
      return res.status(400).json({error:'المقدار من '+t.min+' لـ '+t.max+' دهب'});
    if(amount>(target.gold||0))
      return res.status(400).json({error:target.nick+' معاه '+(target.gold||0)+' دهب بس، قلل المقدار'});
    if((me.gold||0)<t.fee)
      return res.status(400).json({error:'محتاج رسوم '+t.fee+' دهب على الأقل للمحاولة'});
    const cd=Math.ceil(((me.thiefLastAt||0)+t.cooldownSec*1000-now)/1000);
    if(cd>0)return res.status(429).json({error:'استنى '+cd+' ثانية قبل محاولة سرقة تانية ⏳',cooldownLeft:cd});
    me.thiefLastAt=now;me.gold-=t.fee;
    me.stats=me.stats||{};target.stats=target.stats||{};
    let result;
    if((target.thiefShieldUntil||0)>now){
      result='shield';
      me.stats.thiefLosses=(me.stats.thiefLosses||0)+1;
    }else if(Math.random()*100<t.success){
      result='success';
      target.gold-=amount;me.gold+=amount;
      me.stats.thiefWins=(me.stats.thiefWins||0)+1;
      me.stats.stolenTotal=(me.stats.stolenTotal||0)+amount;
      target.stats.lostTotal=(target.stats.lostTotal||0)+amount;
    }else{
      result='fail';
      me.stats.thiefLosses=(me.stats.thiefLosses||0)+1;
    }
    const entry={id:crypto.randomUUID(),fromId:me.id,fromNick:me.nick,
      toId:target.id,toNick:target.nick,amount,fee:t.fee,result,ts:now};
    db.thiefLog.push(entry);
    if(db.thiefLog.length>1000)db.thiefLog=db.thiefLog.slice(-1000);
    const txt=result==='success'
      ?'🎭 '+me.nick+' سرق منك '+amount+' دهب في بوت الحرامي!'
      :result==='shield'
      ?'🛡️ درعك صد محاولة سرقة من '+me.nick+' في بوت الحرامي'
      :'🎭 '+me.nick+' حاول يسرق منك '+amount+' دهب وفشل في بوت الحرامي';
    notify(target.id,'thief',txt,{fromId:me.id,fromNick:me.nick});
    for(const uid of [me.id,target.id]){
      const u=db.users.find(x=>x.id===uid);
      for(const c of clients)if(c.user&&c.user.id===uid)
        send(c,{type:'thiefUpdate',result,entry,gold:u?u.gold||0:0,text:uid===target.id?txt:''});
    }
    save();broadcastPresence();
    return res.json({ok:true,result,entry,...thiefStateFor(me)});
  }
  return res.status(400).json({error:'إجراء مش معروف'});
});

// الإشعارات
function notifView(n){
  const from=n.fromId?userById(n.fromId):(n.fromNick?db.users.find(u=>u.nick===n.fromNick):null);
  return {...n,fromNick:n.fromNick||(from?from.nick:''),fromAvatar:from?(from.avatar||''):''};
}
app.post('/api/notifications', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const action=req.body.action;
  if (action === 'readAll') {
    db.notifications.forEach(n => { if (n.userId === me.id) n.read = true; });
    save();
    return res.json({ ok: true, notifications: db.notifications.filter(n=>n.userId===me.id).slice(-50).reverse().map(notifView), unread:0, friendPending:incomingFriendCount(me.id) });
  }
  if (action === 'deleteAll') {
    db.notifications = db.notifications.filter(n => n.userId !== me.id);
    save();
    return res.json({ ok: true, notifications: [], unread:0, friendPending:incomingFriendCount(me.id) });
  }
  if (action === 'delete' || action === 'read') {
    const id=String(req.body.id||'');
    if(action==='delete')db.notifications=db.notifications.filter(n=>!(n.id===id&&n.userId===me.id));
    else db.notifications.forEach(n=>{if(n.id===id&&n.userId===me.id)n.read=true});
    save();
    return res.json({ ok:true, unread:unreadNotifCount(me.id), friendPending:incomingFriendCount(me.id) });
  }
  const list = db.notifications.filter(n => n.userId === me.id).slice(-50).reverse().map(notifView);
  res.json({ notifications: list, unread: unreadNotifCount(me.id), friendPending: incomingFriendCount(me.id) });
});

// اقتباس رسالة: السيرفر بيجيب النص الأصلي بنفسه عشان محدش يزوّر اقتباس
function quoteOf(id, scope, me) {
  if (!id) return null;
  let src = null;
  if (scope === 'private') {
    src = (db.privates||[]).find(x => x.id === id &&
      (x.fromId === me.id || x.toId === me.id));
  } else {
    src = db.messages.find(x => x.id === id);
  }
  if (!src) return null;
  return { id: src.id, nick: src.from?.nick || src.fromNick || '',
    text: String(src.text || src.sticker || '📎 مرفق').slice(0, 300) };
}
function refreshAuthorCountry(list){
  return list.map(m=>{
    if(!m||!m.from||!m.from.id)return m;
    const author=userById(m.from.id)||guests.get(m.from.id);
    if(!author)return m;
    const dc=displayCountryOf(author);
    return {...m,from:{...m.from,country:dc.name,countryCode:dc.code,flag:dc.flag,
      hideCountry:!!author.hideCountry,city:dc.hidden?'':(author.city||'')}};
  });
}
function visibleHistory(user, roomId) {
  const hidden = new Set(user.hiddenMsgs || []);
  const roomMsgs=(db.messages||[]).filter(m=>m.room===roomId&&!hidden.has(m.id)&&
    !(m.fromId&&m.fromId!==user.id&&isBlocked(user.id,m.fromId)));
  // v3.10.68 الهمس سطر في العام، بس للمرسل والمستلم فقط: يدخل تاريخ الغرفة
  // للطرفين (ومنهم المستلم اللي كان غير متصل) ومستحيل يظهر لمراقب ثالث.
  const whispers=(db.privates||[]).filter(p=>p.type==='whisper'&&!hidden.has(p.id)&&
    (p.fromId===user.id||p.toId===user.id)&&
    !(p.fromId&&p.fromId!==user.id&&isBlocked(user.id,p.fromId)))
    .map(p=>({...p,scope:'whisper',publicLine:true,visibleTo:[p.fromId,p.toId].filter(Boolean),
      threadKey:p.threadKey||threadKeyOf(p.fromId,p.toId)}));
  const out=[...roomMsgs,...whispers].sort((a,b)=>(a.ts||0)-(b.ts||0)).slice(-50);
  return refreshAuthorCountry(out);
}
function visiblePrivates(user) {
  const hidden = new Set(user.hiddenMsgs || []);
  const list = db.privates || [], out = [];
  for (let i = list.length - 1; i >= 0 && out.length < 100; i--) {
    const p = list[i];
    if ((p.fromId === user.id || p.toId === user.id) && !hidden.has(p.id))
      out.push({...p,threadKey:p.threadKey||threadKeyOf(p.fromId,p.toId)});
  }
  return refreshAuthorCountry(out.reverse());
}

// إخفاء رسالة عندي بس (ازالة) — بيتحفظ على حسابي ويفضل بعد تحديث الصفحة
app.post('/api/msg-hide', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const id = String(req.body.msgId || '');
  if (!id) return res.status(400).json({ error: 'رسالة مش موجودة' });
  me.hiddenMsgs = me.hiddenMsgs || [];
  if (!me.hiddenMsgs.includes(id)) me.hiddenMsgs.push(id);
  me.hiddenMsgs = me.hiddenMsgs.slice(-500);
  save();
  res.json({ ok: true, hiddenMsgs: me.hiddenMsgs });
});

// الإبلاغ
function reportSnapshot(msg){
  if(!msg)return null;
  return {msgId:msg.id||'',type:msg.type||'public',room:msg.room||'',
    roomName:msg.room?((db.rooms.find(r=>r.id===msg.room)||{}).name||''):'',
    text:String(msg.text||'').slice(0,1000),sticker:msg.sticker||'',comic:msg.comic||null,
    efehat:msg.efehat||null,image:msg.image||'',audio:msg.audio?'[مقطع صوتي]':'',
    file:msg.file?{name:msg.file.name||'',size:msg.file.size||0}:null,yt:msg.yt||null,
    quote:msg.quote?{nick:msg.quote.nick||'',text:String(msg.quote.text||'').slice(0,300)}:null,
    ts:msg.ts||0,authorId:(msg.from&&msg.from.id)||msg.fromId||'',
    authorNick:(msg.from&&msg.from.nick)||'',authorRank:(msg.from&&msg.from.rank)||''};
}
function notifyReport(report){
  const target={id:report.targetId,rank:report.targetRank};
  for(const u of db.users){
    if(!RANKS[u.rank]||RANKS[u.rank].power<80)continue;
    if(u.rank!=='malik'&&report.targetId&&!canModerate(u,target))continue;
    notify(u.id,'report','🚩 بلاغ جديد: '+report.from+' بلّغ عن '+report.target+' · '+report.reason,
      {reportId:report.id,fromId:report.fromId,fromNick:report.from});
  }
  for(const c of clients)if(c.user&&RANKS[c.user.rank]&&RANKS[c.user.rank].power>=80)
    send(c,{type:'reportAlert',reportId:report.id,reportsOpen:(db.reports||[]).filter(r=>!r.resolved).length});
}
app.post('/api/report', (req, res) => {
  const me = auth(req, res); if (!me) return;
  const reason=String(req.body.reason||'').trim().slice(0,300);
  if(!reason)return res.status(400).json({error:'اكتب سبب الإبلاغ'});
  let msg = req.body.msgId ? db.messages.find(m => m.id === req.body.msgId) : null;
  if (!msg && req.body.msgId) {
    msg = (db.privates||[]).find(p => p.id === req.body.msgId &&
      (p.fromId === me.id || p.toId === me.id)) || null;
    if(!msg)return res.status(404).json({error:'الرسالة المبلّغ عنها مش موجودة أو مش طرف فيها'});
  }
  const targetId=String(req.body.targetId||(msg&&((msg.from&&msg.from.id)||msg.fromId))||'');
  let target=targetId?(db.users.find(u=>u.id===targetId)||guests.get(targetId)||null):null;
  if(!target&&!targetId){
    const matches=[...db.users,...guests.values()].filter(u=>u.nick===cleanNick(req.body.targetNick));
    if(matches.length===1)target=matches[0];
    else if(matches.length>1)return res.status(409).json({error:'في أكتر من حساب بنفس الاسم، افتح بروفايل الشخص وبلّغ منه'});
  }
  if(!target)return res.status(404).json({error:'الشخص المبلّغ عنه مش موجود'});
  if(target.id===me.id)return res.status(400).json({error:'ما ينفعش تبلّغ عن نفسك'});
  const dup=(db.reports||[]).find(r=>!r.resolved&&r.fromId===me.id&&r.targetId===target.id&&
    String(r.msgId||'')===String(req.body.msgId||''));
  if(dup)return res.json({ok:true,reportId:dup.id,duplicate:true});
  const isPrivateReport = !!(msg && (msg.toId !== undefined || msg.type === 'private' || msg.type === 'whisper'));
  const snap=reportSnapshot(msg);
  const report={ id: crypto.randomUUID(), from: me.nick, fromId: me.id, target: target.nick,
    targetId: target.id, targetRank:target.rank, targetKind:target.rank==='guest'?'guest':'member',
    reason, scope: isPrivateReport ? (msg.type || 'private') : (msg?'public':'profile'),
    room: snap?snap.roomName:'', roomId:snap?snap.room:'', msgId: msg ? msg.id : '',
    msgText: snap?String(snap.text||snap.sticker||'').slice(0,1000):'', snapshot:snap,
    resolved: false, ts: Date.now() };
  db.reports.push(report); save(); notifyReport(report);
  res.json({ ok: true, reportId:report.id });
});

const songRate = new Map();
// طلبات الأغاني — متاحة لأي يوزر حتى الزائر
app.post('/api/songs', (req, res) => {
  const me = auth(req, res); if (!me) return;
  if(!systemFeatureOn('songs',me))return res.status(403).json({error:'طلبات الأغاني مقفولة من المالك دلوقتي'});
  const { action } = req.body || {};
  if (action === 'request') {
    const title = String(req.body.title || '').slice(0, 120);
    const url = String(req.body.url || '').slice(0, 300);
    if (!title && !url) return res.status(400).json({ error: 'اكتب اسم الأغنية أو رابط يوتيوب' });
    if (bannedHit(title+' '+url)) return res.status(400).json({ error: 'في كلمة محظورة في طلب الأغنية' });
    const key = me.id || me.nick;
    const last = songRate.get(key)||0;
    const songWait=perkOn(me,'songPriority')?10000:60000;
    if (Date.now()-last < songWait) return res.status(429).json({ error: 'استنى شوية بين كل طلب أغنية والتاني' });
    songRate.set(key, Date.now());
    if(me.rank!=='guest'){ me.stats=me.stats||{}; me.stats.songs=(me.stats.songs||0)+1;
      if(me.stats.songs>=5)grantAchievement(me,'song_star');
      completeChallenge(me,'song',null); }
    const yid=ytIdOf(url)||ytIdOf(req.body.ytId||'');
    bumpDaily(me,'songs'); db.songs.push({ id: crypto.randomUUID(), title: title || url, url: yid?'https://www.youtube.com/watch?v='+yid:url, ytId:yid, from: me.nick, played: false, priority:perkOn(me,'songPriority')?1:0, ts: Date.now() });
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


// ألعاب القائمة الجانبية: بالحظ وKeno وسجل اللعبة
app.post('/api/games', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  if(!featureOn('games',me))return res.status(403).json({error:'🎮 الألعاب مقفولة من المالك دلوقتي'});
  db.gameLog = db.gameLog || [];
  const action = req.body && req.body.action;
  const logGame = text => { db.gameLog.unshift({ nick: me.nick, text, ts: Date.now() }); db.gameLog = db.gameLog.slice(0, 200); };
  if (action === 'log') return res.json({ log: db.gameLog.slice(0, 40) });
  if (action === 'luck') {
    const today = dayKey();
    if (me.lastLuckDay === today) return res.status(400).json({ error: 'لفيت عجلة الحظ النهارده خلاص، تعالى بكره 🎡' });
    me.lastLuckDay = today;
    const prize = [5,10,15,20,30,50,75,100][Math.floor(Math.random()*8)];
    if (!isMalik(me)) me.gold = (me.gold || 0) + prize;
    logGame('لف عجلة الحظ وكسب ' + prize + ' دهب 🎡');
    save();
    return res.json({ prize, gold: goldOf(me) });
  }
  if (action === 'keno') {
    const picks = [...new Set((req.body.picks || []).map(Number).filter(n => n >= 1 && n <= 20))];
    if (picks.length !== 3) return res.status(400).json({ error: 'اختار 3 أرقام من 1 ل20' });
    if (Date.now() - (me.lastKenoAt || 0) < 10000) return res.status(400).json({ error: 'استنى ثواني بين كل سحب والتاني' });
    me.lastKenoAt = Date.now();
    const pool = Array.from({length:20},(_,i)=>i+1), draw = [];
    while (draw.length < 5) draw.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
    const matches = picks.filter(n => draw.includes(n)).length;
    const prize = matches === 3 ? 100 : matches === 2 ? 30 : matches === 1 ? 5 : 0;
    if (prize && !isMalik(me)) me.gold = (me.gold || 0) + prize;
    logGame('لعب Keno بأرقام ' + picks.join('،') + ' وتطابق ' + matches + (prize ? ' وكسب ' + prize + ' دهب 🔢' : ''));
    save();
    return res.json({ draw: draw.sort((a,b)=>a-b), matches, prize, gold: goldOf(me) });
  }
  res.status(400).json({ error: 'أمر لعبة غير معروف' });
});


// ===== v3.10.53 لعبة نرد حقيقية + رفع ملفات وموسيقى آمن =====
const UPLOAD_TYPES={
 mp3:['audio/mpeg','audio'],wav:['audio/wav','audio'],ogg:['audio/ogg','audio'],m4a:['audio/mp4','audio'],
 mp4:['video/mp4','video'],webm:['video/webm','video'],pdf:['application/pdf','file'],txt:['text/plain','file'],
 zip:['application/zip','file'],docx:['application/vnd.openxmlformats-officedocument.wordprocessingml.document','file'],
 xlsx:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','file'],
 pptx:['application/vnd.openxmlformats-officedocument.presentationml.presentation','file'],
 jpg:['image/jpeg','image'],jpeg:['image/jpeg','image'],png:['image/png','image'],gif:['image/gif','image'],webp:['image/webp','image']};
function uploadMagicOk(ext,buf){
 if(!buf||buf.length<4)return false;
 const h=buf.subarray(0,16);
 if(ext==='mp3')return h.toString('ascii',0,3)==='ID3'||(h[0]===0xff&&(h[1]&0xe0)===0xe0);
 if(ext==='wav')return h.toString('ascii',0,4)==='RIFF'&&h.toString('ascii',8,12)==='WAVE';
 if(ext==='ogg')return h.toString('ascii',0,4)==='OggS';
 if(['m4a','mp4'].includes(ext))return h.toString('ascii',4,8)==='ftyp';
 if(ext==='webm')return h[0]===0x1a&&h[1]===0x45&&h[2]===0xdf&&h[3]===0xa3;
 if(ext==='pdf')return h.toString('ascii',0,4)==='%PDF';
 if(['zip','docx','xlsx','pptx'].includes(ext))return h[0]===0x50&&h[1]===0x4b;
 if(['jpg','jpeg'].includes(ext))return h[0]===0xff&&h[1]===0xd8&&h[2]===0xff;
 if(ext==='png')return h[0]===0x89&&h.toString('ascii',1,4)==='PNG';
 if(ext==='gif')return ['GIF87a','GIF89a'].includes(h.toString('ascii',0,6));
 if(ext==='webp')return h.toString('ascii',0,4)==='RIFF'&&h.toString('ascii',8,12)==='WEBP';
 if(ext==='txt')return !buf.subarray(0,4096).includes(0);
 return false;
}
function safeFileMeta(f){return f?{id:f.id,name:f.name,mime:f.mime,kind:f.kind,size:f.size,url:'/api/files/'+f.id}:null}
app.post('/api/dice-game',(req,res)=>{
 const me=memberOnly(req,res);if(!me)return;
 const cfg=ownerSettings().diceGame;
 if(!cfg.enabled&&!isMalik(me))return res.status(403).json({error:'🎲 لعبة النرد مقفولة من المالك دلوقتي'});
 const pick=Math.floor(Number(req.body.pick)),bet=Math.floor(Number(req.body.bet));
 if(!(pick>=1&&pick<=6))return res.status(400).json({error:'اختار رقم من 1 ل6'});
 if(!(bet>=cfg.minBet&&bet<=cfg.maxBet))return res.status(400).json({error:'الرهان من '+cfg.minBet+' ل'+cfg.maxBet+' دهب'});
 const now=Date.now(),wait=cfg.cooldownSec*1000-(now-(me.lastDiceAt||0));
 if(wait>0&&!isMalik(me))return res.status(429).json({error:'استنى '+Math.ceil(wait/1000)+' ثانية قبل الرمية الجاية 🎲',waitSec:Math.ceil(wait/1000)});
 if(!canAfford(me,bet))return res.status(400).json({error:'دهبك مش كفاية للرهان ده'});
 me.lastDiceAt=now;spendGold(me,bet);
 const roll=crypto.randomInt(1,7),win=roll===pick;
 const payout=win?Math.floor(bet*cfg.payoutMultiplier):0;
 if(win&&!isMalik(me)){me.gold=(me.gold||0)+payout;addPoints(me,cfg.pointsWin)}
 db.gameLog=db.gameLog||[];
 db.gameLog.unshift({nick:me.nick,text:'رمى النرد واختار '+pick+' وطلع '+roll+(win?' وكسب '+payout+' دهب 🎲🎉':' وخسر '+bet+' دهب 🎲'),ts:now});
 db.gameLog=db.gameLog.slice(0,200);save();
 const result={ok:true,roll,pick,bet,win,payout,points:win?cfg.pointsWin:0,gold:goldOf(me),settings:cfg};
 const room=String(req.body.room||'');
 if(room&&db.rooms.some(r=>r.id===room))broadcastRoom(room,{type:'diceResult',from:msgFrom(me),...result,ts:now});
 res.json(result);
});
app.post('/api/files',(req,res)=>{
 const me=auth(req,res);if(!me)return;
 const cfg=ownerSettings().uploads;
 if(!cfg.enabled&&!isMalik(me))return res.status(403).json({error:'📎 رفع الملفات مقفول من المالك دلوقتي'});
 const list=Array.isArray(req.body.files)?req.body.files:[];
 if(!list.length||list.length>cfg.maxFiles)return res.status(400).json({error:'اختار من ملف ل'+cfg.maxFiles+' ملفات في المرة'});
 db.files=db.files||[];const made=[];
 for(const raw of list){
  const name=String(raw.name||'ملف').replace(/[\\/\0]/g,'_').slice(0,120);
  const ext=(name.split('.').pop()||'').toLowerCase(),spec=UPLOAD_TYPES[ext];
  if(!spec)return res.status(400).json({error:'نوع الملف '+name+' مش مسموح لأمان الشات'});
  const m=String(raw.data||'').match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if(!m)return res.status(400).json({error:'ملف '+name+' مش صالح'});
  let buf;try{buf=Buffer.from(m[2],'base64')}catch(e){return res.status(400).json({error:'ملف '+name+' مش صالح'})}
  if(!buf.length||buf.length>cfg.maxKb*1024)return res.status(400).json({error:'ملف '+name+' أكبر من حد المالك '+cfg.maxKb+' كيلوبايت'});
  if(!uploadMagicOk(ext,buf))return res.status(400).json({error:'محتوى ملف '+name+' مش مطابق لنوعه واترفض للحماية'});
  made.push({id:crypto.randomUUID(),name,mime:spec[0],kind:spec[1],size:buf.length,
    data:'data:'+spec[0]+';base64,'+buf.toString('base64'),fromId:me.id,fromNick:me.nick,ts:Date.now()});
 }
 db.files.push(...made);if(db.files.length>500)db.files=db.files.slice(-500);save();
 res.json({ok:true,files:made.map(safeFileMeta),settings:cfg});
});
app.get('/api/files/:id',(req,res)=>{
 db.files=db.files||[];const f=db.files.find(x=>x.id===req.params.id);
 if(!f)return res.status(404).send('الملف مش موجود');
 const buf=Buffer.from(String(f.data).split(',')[1]||'','base64');
 res.set({'Content-Type':f.mime,'Content-Length':buf.length,'Cache-Control':'private, max-age=86400',
  'Content-Disposition':(req.query.download?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(f.name),
  'X-Content-Type-Options':'nosniff'});
 res.send(buf);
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
async function searchYouTube(q){
  q=String(q||'').trim().slice(0,120);
  if(!q)throw new Error('empty');
  const now=Date.now();
  const cached=ytCache.get(q.toLowerCase());
  if(cached&&now-cached.ts<300000)return cached.results;
  let html;
  if(process.env.YOUTUBE_FIXTURE_FILE){
    html=fs.readFileSync(process.env.YOUTUBE_FIXTURE_FILE,'utf8');
  }else{
    const ctrl=new AbortController(); const to=setTimeout(()=>ctrl.abort(),7000);
    try{
      const r=await fetch('https://www.youtube.com/results?search_query='+encodeURIComponent(q),
        {headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
          'Accept-Language':'ar-EG,ar;q=0.9','Cookie':'CONSENT=YES+1; SOCS=CAI'},signal:ctrl.signal});
      if(!r.ok)throw new Error('youtube '+r.status);
      html=await r.text();
    }finally{clearTimeout(to);}
  }
  const results=parseYouTubeSearch(html);
  if(!results.length)throw new Error('no results');
  ytCache.set(q.toLowerCase(),{ts:now,results});
  return results;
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
  try{
    const results=await searchYouTube(q);
    res.json({results});
  }catch(e){
    res.status(502).json({error:'بحث يوتيوب مش متاح دلوقتي، جرب تاني أو الصق رابط الأغنية'});
  }
});


// ===== v3.2: ملصقات ومتجر وقصص وشريك عشوائي وترحيب =====
function buildStickers(){
  // v3.2.1: كتالوج من غير تكرار — كل محتوى بصري مرة واحدة بس في كل التبويبات
  const out=[]; const seen=new Set();
  const keyOf=c=>String(c).replace(/️/g,'').replace(/\s+/g,' ').trim();
  // v3.5.1: تبويبات اللوحة بنفس ترتيب اسكرينات احمد: وجوه 🙂 ثم عربية C ثم احتفال 🥉 ثم تيجان 👑 وبعدها حب ❤️ ورقص 💃
  const CAT={'وجوه':'وجوه','ملصقات عربية':'عربية','لافتات ترحيب':'عربية','احتفال ولعب':'احتفال','تيجان':'تيجان','قلوب وورود':'حب','حب':'حب','رقص':'رقص','كابلز':'كابلز','شخصيات':'شخصيات'};
  const add=(tab,name,content,type,premium)=>{
    const k=keyOf(content); if(!k||seen.has(k))return; seen.add(k);
    let h=5381; for(const ch of tab+'|'+content)h=((h<<5)+h+ch.codePointAt(0))>>>0;
    const t=type||'emoji';
    const span=t==='banner'?(content.includes('WELCOME')||content.includes('سلام')||content.length>=20?'full':4):(t==='wide'?3:1);
    out.push({id:'stk'+h.toString(36),tab,cat:CAT[tab]||tab,name,content,type:t,span,anim:h%6,premium:!!premium});
  };
  const range=(a,b)=>{const r=[];for(let i=a;i<=b;i++)r.push(String.fromCodePoint(i));return r};
  const many=(tab,label,list,premiumFrom)=>list.forEach((e,i)=>add(tab,label+' '+e,e,'emoji',premiumFrom!==undefined&&i>=premiumFrom));
  // لافتات عريضة وصفوف قلوب زي الاسكرين بالترتيب: WELCOME ثم سلام عليكم ثم WELCOME وردي ثم وعليكم السلام مع السلامه
  add('لافتات ترحيب','WELCOME ترحيب','😊 WELCOME 😊','banner');
  add('ملصقات عربية','سلام عليكم','سلام عليكم','banner');
  add('لافتات ترحيب','WELCOME وردي','💖 WELCOME 💖','banner');
  add('ملصقات عربية','وعليكم السلام مع السلامه','وعليكم السلام مع السلامه','banner');
  add('وجوه','قلوب حمرا صف','❤️❤️ ❤️❤️ ❤️❤️ ❤️❤️','wide');
  add('وجوه','بطريق سنعود','🐧 سنعود','wide');
  add('وجوه','قلبين وردي','💕 💕','wide');
  // وجوه وحيوانات وإيماءات — كل واحد شكله مختلف
  many('وجوه','وجه',[...range(0x1F600,0x1F644),...range(0x1F910,0x1F92F),...range(0x1F970,0x1F976),
    ...range(0x1F978,0x1F97A),'🥲','🫠','🫡','🫥','🫤','🫣','🫢','🫨','🙂','🙃','🫥','😶','🫠']);
  many('وجوه','حيوان',['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐒','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🦋','🐌','🐞','🐜','🕷️','🦂','🐢','🐍','🦎','🐙','🦑','🦐','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🐘','🦛','🦏','🐪','🦒','🦘','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐈','🐓','🦃','🦚','🦜','🦢','🦩','🕊️','🐇','🦝','🦨','🦡','🦦','🦥','🐁','🐀','🐿️','🦔']);
  many('وجوه','إيماءة',['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🦷','🦴','👀','👁️','👅','👄','💋','🩸']);
  // قلوب وورود وطبيعة
  many('قلوب وورود','قلب',['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💖','💗','💓','💞','💕','💘','💝','💟','♥️','❣️','💔','❤️‍🔥','❤️‍🩹','🫀','💌','💋','🫶']);
  many('قلوب وورود','وردة وطبيعة',['🌹','🥀','🌷','🌸','🌺','🌻','🌼','💐','🌿','🍀','☘️','🍃','🍂','🍁','🍄','🌾','🌵','🌴','🌲','🌳','🌱','🌲','🪴','🪷','🪻','🌍','🌎','🌏','🌙','🌛','🌜','🌝','🌞','⭐','🌟','✨','💫','☄️','⚡','🔥','💧','🌊','❄️','⛄','☀️','🌤️','⛅','🌦️','🌧️','⛈️','🌩️','🌈','🌪️','🌫️','🎀','🕯️','🪔']);
  // احتفال وأكل ولعب وموسيقى
  many('احتفال ولعب','احتفال',[...range(0x1F380,0x1F393),'🎊','🎉','🎈','🎁','🎂','🍰','🧁','🎆','🎇','🧨','✨','🎄','🎃','🎭','🎨','🎪','🎫','🎟️','🏮','🧧','🎐','🎏','🎎','🎍','🎋','🎑','🧸','🪅','🪩','🎤','🎧','🎼','🎵','🎶','🎹','🥁','🎷','🎺','🎸','🎻','🪕','🎬','🎥','📸','📷','🎮','🕹️','🎲','♟️','🎯','🎳','🏀','⚽','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸','🥅','🏒','🏑','🥍','🏏','🪃','🥊','🥋','🎽','🛹','🛼','⛸️','🎿','🏂','🏄','🏊','🚴','🏇','🧗','🤺','🏋️','🤸','⛹️','🤾','🏌️','🧘']);
  many('احتفال ولعب','أكل',['🍎','🍐','🍊','🍋','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶️','🫑','🌽','🥕','🧄','🧅','🥔','🍠','🥐','🍞','🥖','🥨','🧀','🥚','🍳','🧈','🥞','🧇','🥓','🥩','🍗','🍖','🌭','🍔','🍟','🍕','🥪','🌮','🌯','🥙','🧆','🥗','🍿','🧂','🥫','🍱','🍘','🍙','🍚','🍛','🍜','🍝','🍣','🍤','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🥧','🍫','🍬','🍭','🍮','🍯','🍼','🥛','☕','🫖','🍵','🧃','🥤','🧋','🍺','🍻','🥂','🍷','🍸','🍹','🧉','🍾']);
  // ملصقات عربية: كل عبارة مرة واحدة بزينة مختلفة
  const arabic=['صباح الخير','مساء الخير','أهلا وسهلا','عيد ميلاد سعيد','ألف مبروك','جمعة مباركة','نورتنا','هلا وغلا','سلام عليكم','وعليكم السلام','كل سنة وانت طيب','مبروك النجاح','ربنا يخليك','تسلم يا غالي','وحشتنا','منور الشات','ليلة سعيدة','تصبح على خير','أحلى صحبة','فلاشوو يجمعنا','صباح الورد','مساء الورد','صباح الفل','مساء الفل','يا هلا بالحبايب','نورت يا قمر','قلبي معاك','ربنا يحفظك','الله يبارك فيك','ما شاء الله','تبارك الله','الحمد لله','إن شاء الله','بالتوفيق يا بطل','عقبال ميت سنة','ألف سلامة عليك','شفاك الله وعافاك','رمضان كريم','عيد مبارك','كل عام وانتم بخير','سنة سعيدة','أحلى مسا','أحلى صباح','يا صباح الجمال','يا مساء الجمال','وجودك فرحة','ضحكتك حلوة','كلامك ذهب','انت الأصل','يا غالي يا عزيز','محبة دايمة','صداقة للأبد','أخوة ومحبة','قلوبنا معاك','دعواتنا ليك','ربنا يسعدك','ربنا يوفقك','من القلب للقلب','أجمل تحية','تحية طيبة','سلامات يا حبايب','وحشتونا كتير','رجعت نورت','غيابك طال','مكانك محفوظ','الغالي وصل','البطل وصل','الأسطورة وصلت','ملك الشات','ملكة الشات','نجم الليلة','نجمة الليلة','سهرة حلوة','ليلة من العمر','أحلى سهرة معاكم','فلاشوو وبس','شاتنا أحلى شات','أسياد الفوضى','هنا الحبايب','هنا الصحبة الحلوة'];
  const deco=['🌹','✨','💖','🎉','👑','🌙','☀️','🎵','🌸','⭐','🎊','💐'];
  arabic.forEach((t,i)=>{const d=deco[i%deco.length];add('ملصقات عربية',t,d+' '+t+' '+d,'banner')});
  const welcome=['WELCOME','نورت الغرفة','أهلا بيك عندنا','منور يا بطل','نورتي يا قمر','هلا بالغالي','يا مرحبا','دخولك عيد','الغرفة نورت','أحلى دخلة','نورت فلاشوو شات','هلا وغلا فيك','أهلا بالغالي','أهلا بالغالية','نورت يا وحش','نورتي يا نجمة','حياك الله','يا هلا ومسهلا','الدار دارك','مكانك بينا','تشرفنا بوجودك','سعدنا بدخولك','فرحتنا بدخولك','أهلا بأحلى عضو','أهلا بأحلى عضوة','منور الدنيا','نورت السهرة','نورت الليلة','أهلا وسهلا ومرحبا','يا مرحبا بالحبايب','دخلة الملوك','دخلة الأميرات','النجم وصل','النجمة وصلت','أهلا يا أسطورة','نورت يا أسطورة'];
  welcome.forEach((t,i)=>{const d=deco[(i+3)%deco.length];add('لافتات ترحيب','ترحيب '+t,'🎊 '+t+' 🎊 '+d,'banner')});
  // تيجان وكنوز: آخر جزء مميز مقفول
  // حب ❤️: قلوب وورود وكلام حب متحرك (إضافة احمد)
  const loveHearts=['❤️','💖','💗','💓','💞','💕','💘','💝','🧡','💛','💜','🩷'];
  const loveDeco=['🌹','🌸','✨','💋','🎀','🦋','🌷','💐','⭐','🫶'];
  loveHearts.forEach((h,i)=>loveDeco.forEach((d,j)=>{ if((i+j)%2===0) add('حب','حب '+h+d,h+d+((i+j)%3===0?h:''),'emoji'); }));
  ['بحبك','وحشتني','انت قلبي','يا عمري','نور عيني','حبك جنني','قلبي ليك','عشقي انت','يا روحي','أحلى حب','حب للأبد','انت وبس'].forEach((t,i)=>{
    add('حب',t,(i%2?'💖 ':'❤️ ')+t+(i%2?' 💖':' ❤️'),'banner'); });
  // رقص 💃: راقصات وموسيقى وسهرة (إضافة احمد)
  const dancers=['💃','🕺','👯','👯‍♀️','👯‍♂️','🩰','💃🏽','🕺🏽','🤸','🧑‍🤝‍🧑','👩‍🎤','🧑‍🎤'];
  const danceDeco=['🎵','🎶','🎉','✨','🪩','🎤','🥁','🎸','💖','🌹','🔥','🎺'];
  dancers.forEach((d,i)=>danceDeco.forEach((m,j)=>{ if((i+j)%2===0) add('رقص','رقص '+d+m,d+m+((i+j)%3===0?d:''),'emoji'); }));
  ['يلا نرقص','رقصة فلاشوو','سهرة ورقص','ارقص يا بطل','ارقصي يا قمر','دبكة وسهرة','طبلة وزفة','أحلى رقصة'].forEach((t,i)=>{
    add('رقص',t,'💃 '+t+' 🕺','banner'); });

  // v3.10.20: مشاهد أصلية مرسومة SVG في الواجهة — كابلز وحب ووجوه وتيجان وشخصيات، من غير أي أصول منسوخة
  const scene=(tab,name,kind,v,premium)=>add(tab,name,'scene|'+kind+'|'+v,'scene',premium);
  const couplePoses=['حضن','شايلها','بوسة على الخد','ماسكين إيد بعض','رقصة حب','سيلفي قلوب','قعدة رومانسية','هدية ورد','مظلة مطر','نجوم الليل','تاج الملك والملكة','قلب كبير'];
  for(let v=0;v<180;v++)scene('كابلز','كابلز حب '+couplePoses[v%couplePoses.length]+' '+(v+1),'couple',v,v>=150);
  const loveNames=['قلب بيضحك','قلب بيرقص','قلب ورد','قلب تاج','قلب نجوم','قلب بوسة','قلب حضن','قلب فراشات','قلب قوس قزح','قلب ملكي','قلب كيوت','قلب بيطير'];
  for(let v=0;v<96;v++)scene('حب','حب '+loveNames[v%loveNames.length]+' '+(v+1),'love',v,v>=80);
  const faceNames=['وش بيضحك','وش خجلان','وش بيغمز','وش مندهش','وش نعسان','وش بيبوس','وش قلب','وش نجوم','وش تاج','وش قطة','وش أرنب','وش باندا'];
  for(let v=0;v<96;v++)scene('وجوه','وجه '+faceNames[v%faceNames.length]+' '+(v+1),'face',v,v>=80);
  const charNames=['ملك كيوت','ملكة كيوت','قطة بتاج','أرنب بتاج','باندا ملكي','دب حب','بطريق حب','ثعلب كيوت','بومة حكيمة','ضفدع بيضحك','وحيد قرن وردي','روبوت قلب'];
  for(let v=0;v<96;v++)scene('شخصيات','شخصية تاج '+charNames[v%charNames.length]+' '+(v+1),'char',v,v>=72);
  many('تيجان','تاج وكنز',['👑','♛','♔','♚','♕','🏆','🥇','🥈','🥉','🏅','🎖️','💎','🔱','⚜️','🪙','💰','💵','💴','💶','💷','🤑','💸','💳','🧾','⚖️','🗝️','🔑','🪄','🔮','🧿','🪬','🏰','🕌','⛪','🛕','🕍','⛩️','🗽','🗼','🎡','🎢','🎠','⛲','🌉','🌃','🌆','🌇','🌁','💠','🔷','🔶','🔹','🔸','🔺','🔻','💍','👒','🎩','🧢','⛑️','🪖','🎓','👓','🕶️','🥽','🦺','👔','👕','👗','👘','🥻','🦸','🦹','🧙','🧚','🧛','🧜','🧝','🧞','🧟','👼','🎅','🤶','👸','🤴','👰','🤵'],40);
  return out;
}
const STICKERS=buildStickers();
const STICKER_BY_ID=new Map(STICKERS.map(x=>[x.id,x]));
app.post('/api/stickers',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  if(!systemFeatureOn('stickers',me))return res.status(403).json({error:'الملصقات مقفولة من المالك دلوقتي'});
  const q=String(req.body.q||'').trim(); const tab=String(req.body.tab||'');
  if(req.body.action==='fav'&&me.rank!=='guest'){
    me.favStickers=me.favStickers||[]; const id=String(req.body.id||'');
    if(!!!stickerById(id))return res.status(404).json({error:'ملصق مش موجود'});
    me.favStickers=me.favStickers.includes(id)?me.favStickers.filter(x=>x!==id):[id,...me.favStickers].slice(0,60);
    save(); return res.json({ok:true,favStickers:me.favStickers});
  }
  let list=allStickers();
  if(tab==='المفضلة')list=(me.favStickers||[]).map(id=>stickerById(id)).filter(Boolean);
  else if(tab==='الأخيرة')list=(me.recentStickers||[]).map(id=>stickerById(id)).filter(Boolean);
  else if(tab)list=list.filter(x=>x.cat===tab||x.tab===tab);
  const subcat=String(req.body.subcat||'');
  if(subcat)list=list.filter(x=>x.subcat===subcat);
  if(q){const nq=normLoose(q),terms=nq.split(' ').filter(Boolean);list=list.filter(x=>{const hay=normLoose(x.name+' '+x.cat+' '+x.tab+' '+(x.subcat||''));return terms.every(t=>hay.includes(t))||normLoose(x.content).includes(nq)||x.content.includes(q)});}
  const tabOrder=['وجوه',...(uploadedStickersCatalog().length?['استيكراتي']:[]),...(animatedFacesCatalog().length?['فيسات متحركة']:[]),...(cinemaStickersCatalog().length?['قفشات سينما']:[]),'عربية','احتفال','تيجان','حب','كابلز','شخصيات','رقص'];
  res.json({total:allStickers().length,tabs:tabOrder,tabCounts:Object.fromEntries(tabOrder.map(t=>[t,allStickers().filter(x=>x.cat===t).length])),stickers:list.slice(Math.max(0,Math.floor(Number(req.body.offset)||0)),Math.max(0,Math.floor(Number(req.body.offset)||0))+Math.min(400,Math.max(24,Math.floor(Number(req.body.limit)||120)))),listTotal:list.length,
    animatedFaceCats:ANIMATED_FACE_CATS,
    animatedFaceCatCounts:Object.fromEntries(ANIMATED_FACE_CATS.map(c=>[c,animatedFacesCatalog().filter(x=>x.subcat===c).length])),
    cinemaCats:CINEMA_CATS,
    cinemaCatCounts:Object.fromEntries(CINEMA_CATS.map(c=>[c,cinemaStickersCatalog().filter(x=>x.subcat===c).length])),
    uploadedStickerCats:UPLOADED_STICKER_CATS,
    uploadedStickerCatCounts:Object.fromEntries(UPLOADED_STICKER_CATS.map(c=>[c,uploadedStickersCatalog().filter(x=>x.subcat===c).length])),
    favStickers:me.favStickers||[],recentStickers:me.recentStickers||[],premium:isPremium(me)});
});
const SHOP=[
 {id:'frame-gold',kind:'frame',name:'إطار دهبي',icon:'🟡',gold:100},
 {id:'frame-neon',kind:'frame',name:'إطار نيون',icon:'💜',gems:10},
 {id:'frame-fire',kind:'frame',name:'إطار ناري',icon:'🔥',gems:20},
 {id:'frame-royal',kind:'frame',name:'إطار ملكي',icon:'👑',gems:50},
 {id:'color-red',kind:'nameColor',name:'اسم أحمر متوهج',icon:'🔴',gold:80,value:'#e53935'},
 {id:'color-purple',kind:'nameColor',name:'اسم بنفسجي',icon:'🟣',gold:80,value:'#8e24aa'},
 {id:'color-teal',kind:'nameColor',name:'اسم فيروزي',icon:'🩵',gems:8,value:'#00897b'},
 {id:'crown-king',kind:'title',name:'لقب الملك',icon:'👑',gems:30,value:'👑 الملك'},
 {id:'crown-queen',kind:'title',name:'لقب الملكة',icon:'👸',gems:30,value:'👸 الملكة'},
 {id:'crown-star',kind:'title',name:'لقب النجم',icon:'⭐',gold:150,value:'⭐ النجم'},
 {id:'gift-rose',kind:'gift',name:'وردة هدية',icon:'🌹',gold:5},
 {id:'gift-heart',kind:'gift',name:'قلب هدية',icon:'❤️',gold:10},
 {id:'gift-diamond',kind:'gift',name:'ألماسة هدية',icon:'💎',gems:15},
 {id:'premium30',kind:'premium',name:'عضوية مميزة 30 يوم',icon:'💎',gems:40},
 {id:'pin-msg',kind:'pin',name:'تثبيت رسالة',icon:'📌',gold:60},
 {id:'glow-name',kind:'glow',name:'توهج الاسم',icon:'✨',gems:12},
 {id:'entrance-royal',kind:'entrance',name:'دخول ملكي دهبي 👑',icon:'👑',gold:800,value:'royal'},
 {id:'entrance-fire',kind:'entrance',name:'دخول ناري 🔥',icon:'🔥',gold:600,value:'fire'},
 {id:'entrance-neon',kind:'entrance',name:'دخول نيون 💜',icon:'💜',gold:500,value:'neon'},
 {id:'entrance-diamond',kind:'entrance',name:'دخول ماسي 💎',icon:'💎',gold:1000,value:'diamond'},
 {id:'entrance-lion',kind:'entrance',name:'دخول الأسد 🦁',icon:'🦁',gold:300,value:'lion'},
 {id:'entrance-tank',kind:'entrance',name:'دخول الدبابة 🛡️',icon:'🛡️',gold:400,value:'tank'},
 {id:'entrance-tiger',kind:'entrance',name:'دخول النمر 🐯',icon:'🐯',gold:300,value:'tiger'},
 {id:'entrance-plane',kind:'entrance',name:'دخول الطيارة ✈️',icon:'✈️',gold:350,value:'plane'},
 {id:'entrance-wolf',kind:'entrance',name:'دخول الديب 🐺',icon:'🐺',gold:250,value:'wolf'},
 {id:'entrance-eagle',kind:'entrance',name:'دخول الصقر 🦅',icon:'🦅',gold:350,value:'eagle'},
 {id:'entrance-horse',kind:'entrance',name:'دخول الحصان 🐴',icon:'🐴',gold:250,value:'horse'},
 {id:'entrance-rocket',kind:'entrance',name:'دخول الصاروخ 🚀',icon:'🚀',gold:500,value:'rocket'},
 {id:'entrance-dragon',kind:'entrance',name:'دخول التنين 🐉',icon:'🐉',gold:700,value:'dragon'},
 {id:'entrance-car',kind:'entrance',name:'دخول العربية 🏎️',icon:'🏎️',gold:400,value:'car'},
 {id:'frame-rainbow',kind:'frame',name:'إطار قوس قزح متحرك 🌈',icon:'🌈',gold:250},
 {id:'frame-diamond',kind:'frame',name:'إطار ماسي متحرك 💎',icon:'💎',gems:35},
 {id:'invisible30',kind:'invisible',name:'وضع الإخفاء 30 يوم 👻',icon:'👻',gold:400},
];
function shopView(me){const ep=entranceSettings().prices;return {items:shopItems().map(it=>it.kind==='entrance'?{...it,gold:ep[it.value]??it.gold}:it.id==='invisible30'?{...it,gold:funSettings().invisiblePriceGold}:it),entrance:entranceSettings(),fun:funSettings(),streak:me.streak||0,points:me.points||0,gold:goldOf(me),gems:gemsOf(me),goldInfinite:isMalik(me),gemsInfinite:isMalik(me),
  inventory:me.inventory||[],equipped:me.equipped||{},premium:isPremium(me),premiumUntil:me.premiumUntil||0};}
function applyEquip(u,item){
  u.equipped=u.equipped||{};
  if(item.kind==='frame')u.equipped.frame=item.id;
  else if(item.kind==='nameColor'){u.equipped.nameColor=item.id;u.nameColor=item.value;}
  else if(item.kind==='title'){u.equipped.title=item.id;u.title=item.value;}
  else if(item.kind==='glow')u.equipped.glow=item.id;
  else if(item.kind==='entrance'){u.equipped.entrance=item.id;u.entranceOn=true;}
}
// تشكيل النيم: خطوط وألوان وتدرج وتوهج وزخارف، المالك يتحكم في السعر والمنح
app.post('/api/name-style',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  const ns=nameStyleSettings();
  const view=()=>({nameStyles:ns,fonts:NAME_FONTS,decorations:NAME_DECORATIONS,
    unlocked:nameStyleUnlocked(me),neonColors:neonCatalogView(me),style:effectiveNameStyle(me),gold:goldOf(me),gems:gemsOf(me),user:privateUser(me)});
  if(req.body.action==='list')return res.json(view());
  if(req.body.action==='buy'){
    if(!ns.enabled)return res.status(403).json({error:'🎨 تشكيل النيم مقفول من المالك دلوقتي'});
    if(nameStyleUnlocked(me))return res.json({ok:true,already:true,...view()});
    if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
    const pay=req.body.pay==='gems'?'gems':'gold';
    const price=pay==='gems'?ns.priceGems:ns.priceGold;
    if(pay==='gems'?!canAffordGems(me,price):!canAfford(me,price))
      return res.status(400).json({error:'رصيدك مش كفاية، فتح تشكيل النيم بـ '+price+' '+(pay==='gems'?'جوهرة 💎':'دهب 🪙')});
    if(pay==='gems')spendGems(me,price);else spendGold(me,price);
    me.nameStyleUnlocked=true;
    notify(me.id,'nameStyle','🎨 اتفتح تشكيل النيم في عضويتك، ظبط خطك ولونك وزخرفتك');
    save();broadcastPresence();return res.json({ok:true,...view()});
  }
  if(req.body.action==='buyNeon'){
    if(ns.neonEnabled===false&&!isMalik(me))return res.status(403).json({error:'🌈 ألوان النيون مقفولة من المالك دلوقتي'});
    const id=String(req.body.neonId||'');const nc=neonById(id);
    if(!nc)return res.status(404).json({error:'لون النيون مش موجود'});
    if(neonEntitled(me,id)){me.neonOwned=[...new Set([...(me.neonOwned||[]),id])];save();
      return res.json({ok:true,already:true,...view()});}
    if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
    const price=neonPrice(id);
    if(!canAfford(me,price))return res.status(400).json({error:'دهبك مش كفاية، '+nc.name+' بـ '+price+' دهب 🪙'});
    spendGold(me,price);
    me.neonOwned=[...new Set([...(me.neonOwned||[]),id])];
    notify(me.id,'neon','🌈 اشتريت لون نيون: '+nc.name+'، اختاره من حسابك واحفظ');
    save();broadcastPresence();return res.json({ok:true,...view()});
  }
  return res.status(400).json({error:'إجراء مش معروف'});
});

// خلفيات البروفايل: جاهزة أو رفع خاص، والمالك يتحكم في المتاح والأسعار والمنح
app.post('/api/profile-bg',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  const bs=profileBgSettings();
  const view=()=>({profileBackgrounds:bs,backgrounds:profileBgCatalogView(me),
    uploadUnlocked:profileBgUploadEntitled(me),uploadPriceGold:bs.uploadPriceGold,
    gold:goldOf(me),user:privateUser(me)});
  if(req.body.action==='list')return res.json(view());
  if(!bs.enabled&&!isMalik(me))return res.status(403).json({error:'🖼️ خلفيات البروفايل مقفولة من المالك دلوقتي'});
  if(req.body.action==='buy'){
    const id=String(req.body.bgId||'');const bg=profileBgById(id);
    if(!bg)return res.status(404).json({error:'خلفية البروفايل مش موجودة'});
    if(!profileBgAvailable(id)&&!isMalik(me))return res.status(403).json({error:'🖼️ الخلفية دي مش متاحة من المالك دلوقتي'});
    if(profileBgEntitled(me,id)){me.profileBgOwned=[...new Set([...(me.profileBgOwned||[]),id])];save();
      return res.json({ok:true,already:true,...view()});}
    if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
    const price=profileBgPrice(id);
    if(!canAfford(me,price))return res.status(400).json({error:'دهبك مش كفاية، '+bg.name+' بـ '+price+' دهب 🪙'});
    spendGold(me,price);
    me.profileBgOwned=[...new Set([...(me.profileBgOwned||[]),id])];
    notify(me.id,'profileBg','🖼️ اشتريت خلفية بروفايل: '+bg.name+'، اختارها من حسابك');
    save();broadcastPresence();return res.json({ok:true,...view()});
  }
  if(req.body.action==='buyUpload'){
    if(!bs.uploadEnabled&&!isMalik(me))return res.status(403).json({error:'🖼️ رفع خلفية خاصة مقفول من المالك دلوقتي'});
    if(profileBgUploadEntitled(me)){me.profileBgUploadUnlocked=true;save();
      return res.json({ok:true,already:true,...view()});}
    if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
    const price=bs.uploadPriceGold;
    if(!canAfford(me,price))return res.status(400).json({error:'دهبك مش كفاية، رفع خلفية خاصة بـ '+price+' دهب 🪙'});
    spendGold(me,price);me.profileBgUploadUnlocked=true;
    notify(me.id,'profileBg','🖼️ اتفتح رفع خلفية بروفايل خاصة في عضويتك');
    save();broadcastPresence();return res.json({ok:true,...view()});
  }
  return res.status(400).json({error:'إجراء مش معروف'});
});
// مميزات العضوية VIP: المالك يتحكم في التشغيل والسعر والمدة، والعضو يشتري أو المالك يمنح/يسحب
app.post('/api/perks',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  const p=perksSettings();
  const view=()=>({perks:p,vip:isVip(me),vipUntil:Math.max(me.premiumUntil||0,me.vipUntil||0),
    vipSource:me.vipSource||'',gold:goldOf(me),gems:gemsOf(me),user:privateUser(me)});
  if(req.body.action==='list')return res.json(view());
  if(req.body.action==='buy'){
    if(!p.enabled)return res.status(403).json({error:'💎 مميزات VIP مقفولة من المالك دلوقتي'});
    if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
    const pay=req.body.pay==='gems'?'gems':'gold';
    const price=pay==='gems'?p.priceGems:p.priceGold;
    if(pay==='gems'?!canAffordGems(me,price):!canAfford(me,price))
      return res.status(400).json({error:'رصيدك مش كفاية، VIP بـ '+price+' '+(pay==='gems'?'جوهرة 💎':'دهب 🪙')});
    if(pay==='gems')spendGems(me,price);else spendGold(me,price);
    me.vipUntil=Math.max(Date.now(),me.vipUntil||0,me.premiumUntil||0)+p.durationDays*86400000;
    me.vipSource='شراء';
    notify(me.id,'vip','💎 مبروك! مميزات VIP شغالة لحد '+new Date(me.vipUntil).toLocaleDateString('ar-EG'));
    save();broadcastPresence();return res.json({ok:true,...view()});
  }
  return res.status(400).json({error:'إجراء مش معروف'});
});
// استبدال نقاط السلسلة اليومية والنشاط بدهب/جواهر من المتجر
app.post('/api/exchange',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  const f=funSettings();
  if(f.exchange===false&&!isMalik(me))return res.status(403).json({error:'🔁 استبدال النقاط مقفول من المالك دلوقتي'});
  const today=dayKey();
  if(me.exchangeDay!==today){me.exchangeDay=today;me.exchangeToday=0;}
  const view=()=>({points:me.points||0,gold:goldOf(me),gems:gemsOf(me),streak:me.streak||0,
    exchangeToday:me.exchangeToday||0,fun:f,user:privateUser(me)});
  if(req.body.action==='list')return res.json(view());
  const want=req.body.want==='gems'?'gems':'gold';
  const rate=want==='gems'?Math.max(1,f.exchangePointsPerGem):Math.max(1,f.exchangePointsPerGold);
  const units=Math.min(1000,Math.max(1,Math.floor(Number(req.body.units)||1)));
  const cost=rate*units;
  if((me.exchangeToday||0)+cost>(f.exchangeDailyCap||500))
    return res.status(400).json({error:'وصلت لحد الاستبدال اليومي ('+(f.exchangeDailyCap||500)+' نقطة)، ارجع بكره'});
  if((me.points||0)<cost)return res.status(400).json({error:'نقاطك مش كفاية، محتاج '+cost+' نقطة'});
  me.points-=cost; me.exchangeToday=(me.exchangeToday||0)+cost;
  if(want==='gems'){if(!isMalik(me))me.gems=(me.gems||0)+units;}
  else if(!isMalik(me))me.gold=(me.gold||0)+units;
  notify(me.id,'exchange','🔁 استبدلت '+cost+' نقطة بـ '+units+' '+(want==='gems'?'جوهرة 💎':'دهب 🪙')+' · سلسلتك '+(me.streak||0)+' يوم');
  save();broadcastPresence();
  res.json({ok:true,...view()});
});
// 🎬 v3.10.70 اختيار دخولية الهولوغرام للعضو والزائر حسب إتاحة المالك
app.post('/api/entrance-choice',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  const v=String((req.body||{}).style||'auto');
  me.equipped=me.equipped||{};
  if(v==='auto'){delete me.equipped.entrance;}
  else if(ENTRANCE_STYLES.includes(v)){
    if(!holoAccess(me,v))return res.status(403).json({error:'التأثير ده مش متاح ليك دلوقتي: '+holoAccessLabel(v)});
    me.equipped.entrance='entrance-'+v; me.entranceOn=true;
  } else return res.status(400).json({error:'تأثير غير معروف'});
  save(); broadcastPresence();
  res.json({ok:true,style:entranceStyleFor(me),user:privateUser(me),entrance:entranceSettings()});
});
app.post('/api/shop',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  if(!featureOn('shop',me))return res.status(403).json({error:'🛍️ المتجر مقفول من المالك دلوقتي'});
  const {action,itemId}=req.body||{};
  if(action==='list')return res.json(shopView(me));
  const item=shopItems().find(x=>x.id===itemId);
  if(!item)return res.status(404).json({error:'المنتج مش موجود'});
  if(action==='equip'||action==='unequip'){
    if(!(me.inventory||[]).includes(item.id)&&!isMalik(me))return res.status(403).json({error:'لازم تشتريه الأول'});
    if(action==='equip')applyEquip(me,item);
    else{me.equipped=me.equipped||{};delete me.equipped[item.kind==='nameColor'?'nameColor':item.kind];
      if(item.kind==='title')me.title=''; if(item.kind==='nameColor')me.nameColor='';}
    save();broadcastPresence();return res.json({ok:true,...shopView(me),user:privateUser(me)});
  }
  if(action!=='buy'&&action!=='gift')return res.status(400).json({error:'إجراء مش معروف'});
  const target=action==='gift'?db.users.find(u=>u.nick===cleanNick(req.body.targetNick)):me;
  if(!target)return res.status(404).json({error:'العضو مش موجود'});
  if(item.id==='invisible30')item.gold=funSettings().invisiblePriceGold;
  if(item.kind==='entrance'){
    const _acc=entranceSettings().access[item.value];
    if(_acc&&_acc.enabled===false)return res.status(403).json({error:'التأثير ده مقفول من المالك دلوقتي'});
    if(_acc&&(_acc.mode==='vip'||_acc.mode==='rank')&&!holoAccess(target,item.value))
      return res.status(403).json({error:'التأثير ده مش متاح: '+holoAccessLabel(item.value)});
    item.gold=_acc&&_acc.mode==='price'?_acc.price:0;
    if((target.inventory||[]).includes(item.id))
      return res.status(400).json({error:(action==='gift'?target.nick+' عنده':'عندك')+' تأثير الدخول ده خلاص 👑 فعّله من المتجر أو حسابك'});
  }
  if(item.gold&&!canAfford(me,item.gold))return res.status(400).json({error:'دهبك مش كفاية، محتاج '+item.gold+' دهب'});
  if(item.gems&&!canAffordGems(me,item.gems))return res.status(400).json({error:'جواهرك مش كفاية، محتاج '+item.gems+' جوهرة'});
  if(item.gold)spendGold(me,item.gold);
  if(item.gems)spendGems(me,item.gems);
  target.inventory=target.inventory||[];
  if(item.kind==='premium')target.premiumUntil=Math.max(Date.now(),target.premiumUntil||0)+30*24*3600*1000;
  else if(item.kind==='invisible')target.invisibleUntil=Math.max(Date.now(),target.invisibleUntil||0)+30*24*3600*1000;
  else if(item.kind==='pin')target.inventory.push(item.id);
  else if(!target.inventory.includes(item.id))target.inventory.push(item.id);
  if(action==='buy')applyEquip(me,item);
  grantAchievement(me,'shopper');
  if(action==='gift'){const _online=personOnline(target.id);db.giftLog=db.giftLog||[];
    db.giftLog.push({id:crypto.randomUUID(),from:me.nick,fromId:me.id,to:target.nick,toId:target.id,
      gift:'crown',scope:'private',holo:giftHoloStyle('crown',item.gold||0),
      fromAvatar:imgUrl(me,'avatar'),fromAvatarPos:cleanImgPos(me.avatarPos,35),
      recipientOnline:_online,pendingHolo:!_online,holoDelivered:_online,
      icon:item.icon,name:item.name,price:item.gold||0,gems:item.gems||0,secretMessage:'',opened:false,room:'',ts:Date.now()});
    notify(target.id,'gift',me.nick+' أهداك '+item.name+' '+item.icon+' من المتجر'+(_online?'':' وانت غير متصل، وفيلم الهولوغرام هيظهر لك أول ما تدخل 🎬'));}
  save();broadcastPresence();
  res.json({ok:true,...shopView(me),user:privateUser(me)});
});
// قصص 24 ساعة
function pruneStories(){const cut=Date.now()-24*3600*1000;db.stories=(db.stories||[]).filter(x=>x.ts>cut);}
app.post('/api/stories',(req,res)=>{
  const me=auth(req,res); if(!me)return; pruneStories();
  if(!systemFeatureOn('stories',me))return res.status(403).json({error:'القصص مقفولة من المالك دلوقتي'});
  const {action}=req.body||{};
  if(action==='list')return res.json({stories:db.stories.slice().reverse().slice(0,100)});
  if(me.rank==='guest')return res.status(403).json({error:'القصص للعضو المسجل بس'});
  if(action==='post'){
    const text=String(req.body.text||'').slice(0,300); const image=String(req.body.image||'');
    const video=String(req.body.video||'');
    const ytId=ytIdOf(req.body.ytId||'')||ytIdOf(req.body.ytUrl||'');
    if(!text&&!image&&!video&&!ytId)return res.status(400).json({error:'اكتب بوست أو ارفع صورة أو فيديو للاستوري'});
    if(bannedHit(text))return res.status(400).json({error:'في كلمة محظورة'});
    if(image){const imgErr=storyImageError(image);
      if(imgErr)return res.status(400).json({error:imgErr});}
    if(video&&(!/^data:video\/(mp4|webm);base64,/.test(video)||video.length>3400000))
      return res.status(400).json({error:'فيديو الاستوري لازم MP4 أو WebM وأقل من 2.5 ميجا، أو الصق رابط يوتيوب'});
    if(image&&imageModerationOn(me)){queueImage(me,'story',{image,text,video,ytId});
      return res.json({ok:true,pending:true,pendingMessage:'🖼️ صورة القصة اتبعتت لمراجعة المالك، هتتنشر أول ما يوافق عليها',
        stories:db.stories.slice().reverse().slice(0,100)});}
    const st={id:crypto.randomUUID(),from:msgFrom(me),text,image,video,ytId,
      reactions:{},comments:[],ts:Date.now(),expires:Date.now()+24*3600*1000};
    db.stories.push(st); grantAchievement(me,'story_star'); save();
    broadcastAll({type:'story',story:st});
    return res.json({ok:true,story:st,stories:db.stories.slice().reverse().slice(0,100)});
  }
  const st=db.stories.find(x=>x.id===req.body.id);
  if(!st)return res.status(404).json({error:'القصة خلصت أو مش موجودة'});
  st.comments=st.comments||[];
  if(action==='comment'){
    if(isBlocked(st.from.id,me.id)||isBlocked(me.id,st.from.id))
      return res.status(403).json({error:'ما تقدرش تعلق على قصة العضو ده'});
    const text=String(req.body.text||'').trim().slice(0,300);
    if(!text)return res.status(400).json({error:'اكتب تعليق الأول'});
    if(bannedHit(text))return res.status(400).json({error:'في كلمة محظورة في التعليق'});
    const c={id:crypto.randomUUID(),from:msgFrom(me),text,ts:Date.now()};
    st.comments.push(c); if(st.comments.length>200)st.comments=st.comments.slice(-200);
    save(); broadcastAll({type:'storyUpdate',story:st});
    if(st.from.id!==me.id)notify(st.from.id,'story',me.nick+' علق على قصتك 💬 '+text.slice(0,60));
    return res.json({ok:true,story:st,comment:c});
  }
  if(action==='deleteComment'){
    const c=st.comments.find(x=>x.id===req.body.commentId);
    if(!c)return res.status(404).json({error:'التعليق مش موجود'});
    if(c.from.id!==me.id&&st.from.id!==me.id&&RANKS[me.rank].power<80)
      return res.status(403).json({error:'ما تقدرش تحذف تعليق غيرك'});
    st.comments=st.comments.filter(x=>x.id!==c.id); save();
    broadcastAll({type:'storyUpdate',story:st});
    return res.json({ok:true,story:st});
  }
  if(action==='react'){const e=String(req.body.emoji||'');
    const _r=togglePostReaction(st,me,e);
    if(!_r)return res.status(400).json({error:'تفاعل غلط، اختار لايك أو ديس لايك أو حب أو ضحك'});
    save(); broadcastAll({type:'storyUpdate',story:st});
    if(_r==='added'&&e==='❤️'&&st.from.id!==me.id)notify(st.from.id,'storyLike','❤️ '+me.nick+' عمل إعجاب قلب على قصتك',{fromId:me.id,fromNick:me.nick});
    return res.json({ok:true,story:st});}
  if(action==='delete'){if(st.from.id!==me.id&&RANKS[me.rank].power<80)return res.status(403).json({error:'ما تقدرش تحذف قصة غيرك'});
    db.stories=db.stories.filter(x=>x.id!==st.id);save();broadcastAll({type:'storyDelete',id:st.id});
    return res.json({ok:true});}
  res.status(400).json({error:'إجراء مش معروف'});
});

// ===== ريلز + حائط الأصدقاء =====
function cleanCommentText(req,res){
  const text=String(req.body.text||'').trim().slice(0,300);
  if(!text){res.status(400).json({error:'اكتب تعليق الأول'});return null}
  if(bannedHit(text)){res.status(400).json({error:'في كلمة محظورة في التعليق'});return null}
  return text;
}
function addComment(item,me,text){
  item.comments=item.comments||[];
  const c={id:crypto.randomUUID(),from:msgFrom(me),text,ts:Date.now()};
  item.comments.push(c); if(item.comments.length>200)item.comments=item.comments.slice(-200);
  return c;
}
function deleteCommentFrom(item,me,commentId,res){
  item.comments=item.comments||[];
  const c=item.comments.find(x=>x.id===commentId);
  if(!c){res.status(404).json({error:'التعليق مش موجود'});return false}
  if(c.from.id!==me.id&&item.from.id!==me.id&&RANKS[me.rank].power<80){
    res.status(403).json({error:'ما تقدرش تحذف تعليق غيرك'});return false}
  item.comments=item.comments.filter(x=>x.id!==c.id); return true;
}

// ===== تفاعلات البوستات: لايك / ديس لايك / حب / ضحك — تفاعل واحد لكل عضو، والضغط تاني يلغيه =====
const POST_REACTIONS=['👍','👎','❤️','😂'];
function togglePostReaction(item,me,emoji){
  if(!POST_REACTIONS.includes(emoji))return false;
  item.reactions=item.reactions||{};
  const had=(item.reactions[emoji]||[]).includes(me.nick);
  for(const e of Object.keys(item.reactions))
    item.reactions[e]=(item.reactions[e]||[]).filter(n=>n!==me.nick);
  if(!had){item.reactions[emoji]=item.reactions[emoji]||[];item.reactions[emoji].push(me.nick);}
  return had?'removed':'added';
}
// ===== الأخبار 📰: بوستات الإدارة (نص/صورة/فيديو/يوتيوب) + تفاعلات + تعليقات =====
app.post('/api/news',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  if(!systemFeatureOn('news',me))return res.status(403).json({error:'الأخبار مقفولة من المالك دلوقتي'});
  db.newsPosts=db.newsPosts||[];
  const {action}=req.body||{};
  if(action==='list')return res.json({news:db.newsPosts.slice().reverse().slice(0,50)});
  if(me.rank==='guest')return res.status(403).json({error:'التفاعل والتعليق في الأخبار للعضو المسجل بس'});
  if(action==='post'){
    if(me.rank!=='malik'&&me.rank!=='owner')
      return res.status(403).json({error:'نشر الأخبار للمالك والأونر بس'});
    const text=String(req.body.text||'').trim().slice(0,1000);
    const image=String(req.body.image||''); const video=String(req.body.video||'');
    const ytId=ytIdOf(req.body.ytId||'')||ytIdOf(req.body.ytUrl||'');
    if(!text&&!image&&!video&&!ytId)return res.status(400).json({error:'اكتب خبر أو ارفع صورة أو فيديو'});
    if(bannedHit(text))return res.status(400).json({error:'في كلمة محظورة'});
    if(image){const imgErr=storyImageError(image); if(imgErr)return res.status(400).json({error:imgErr});}
    if(video&&(!/^data:video\/(mp4|webm);base64,/.test(video)||video.length>3400000))
      return res.status(400).json({error:'فيديو الأخبار لازم MP4 أو WebM وأقل من 2.5 ميجا، أو الصق رابط يوتيوب'});
    if(image&&imageModerationOn(me)){queueImage(me,'news',{image,text,video,ytId});
      return res.json({ok:true,pending:true,pendingMessage:'🖼️ صورة الخبر اتبعتت لمراجعة المالك',
        news:db.newsPosts.slice().reverse().slice(0,50)});}
    const post={id:crypto.randomUUID(),from:msgFrom(me),text,image,video,ytId,
      reactions:{},comments:[],ts:Date.now()};
    db.newsPosts.push(post); if(db.newsPosts.length>200)db.newsPosts=db.newsPosts.slice(-200);
    save(); broadcastAll({type:'news',post});
    return res.json({ok:true,post,news:db.newsPosts.slice().reverse().slice(0,50)});
  }
  const post=db.newsPosts.find(x=>x.id===req.body.id);
  if(!post)return res.status(404).json({error:'الخبر مش موجود'});
  post.comments=post.comments||[]; post.reactions=post.reactions||{};
  if(action==='react'){
    const _e=String(req.body.emoji||''); const _r=togglePostReaction(post,me,_e);
    if(!_r) return res.status(400).json({error:'تفاعل غلط، اختار لايك أو ديس لايك أو حب أو ضحك'});
    save(); broadcastAll({type:'newsUpdate',post});
    if(_r==='added'&&_e==='❤️'&&post.from.id!==me.id)notify(post.from.id,'newsLike','❤️ '+me.nick+' عمل إعجاب قلب على خبرك',{fromId:me.id,fromNick:me.nick});
    return res.json({ok:true,post});
  }
  if(action==='comment'){
    const text=cleanCommentText(req,res); if(!text)return;
    const c=addComment(post,me,text); save();
    broadcastAll({type:'newsUpdate',post});
    if(post.from.id!==me.id)notify(post.from.id,'news',me.nick+' علق على خبرك 💬 '+text.slice(0,60));
    return res.json({ok:true,post,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(post,me,req.body.commentId,res))return;
    save(); broadcastAll({type:'newsUpdate',post}); return res.json({ok:true,post});
  }
  if(action==='delete'){
    if(post.from.id!==me.id&&RANKS[me.rank].power<80)
      return res.status(403).json({error:'ما تقدرش تحذف خبر غيرك'});
    db.newsPosts=db.newsPosts.filter(x=>x.id!==post.id); save();
    broadcastAll({type:'newsDelete',id:post.id}); return res.json({ok:true});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});

// ريلز: فيديو قصير عمودي من يوتيوب (شورتس/بحث/رابط) أو رفع صغير
app.post('/api/reels',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  if(!systemFeatureOn('reels',me))return res.status(403).json({error:'الريلز مقفولة من المالك دلوقتي'});
  db.reels=db.reels||[];
  const {action}=req.body||{};
  if(action==='list')return res.json({reels:db.reels.slice().reverse().slice(0,50)});
  if(me.rank==='guest')return res.status(403).json({error:'الريلز للعضو المسجل بس'});
  if(action==='post'){
    const caption=String(req.body.caption||'').trim().slice(0,200);
    if(bannedHit(caption))return res.status(400).json({error:'في كلمة محظورة في وصف الريلز'});
    const ytId=ytIdOf(req.body.ytId)||ytIdOf(req.body.url);
    const video=String(req.body.video||'');
    if(!ytId&&!video)return res.status(400).json({error:'حط رابط يوتيوب شورتس أو ارفع فيديو صغير'});
    if(video){
      const m=video.match(/^data:video\/(mp4|webm);base64,([A-Za-z0-9+/=\s]+)$/);
      if(!m)return res.status(400).json({error:'الفيديو لازم يكون MP4 أو WebM'});
      const bytes=Buffer.from(m[2],'base64').length;
      if(bytes>2500000)return res.status(400).json({error:'الفيديو كبير، خليه أقل من 2.5 ميجا أو حطه يوتيوب شورتس'});
    }
    const reel={id:crypto.randomUUID(),from:msgFrom(me),caption,
      ytId:video?'':ytId,video,likes:[],comments:[],shares:0,ts:Date.now()};
    db.reels.push(reel); if(db.reels.length>200)db.reels=db.reels.slice(-200);
    save(); broadcastAll({type:'reel',reel});
    return res.json({ok:true,reel,reels:db.reels.slice().reverse().slice(0,50)});
  }
  const reel=db.reels.find(x=>x.id===req.body.id);
  if(!reel)return res.status(404).json({error:'الريلز مش موجود'});
  reel.likes=reel.likes||[]; reel.comments=reel.comments||[];
  if(action==='like'){
    const i=reel.likes.indexOf(me.id);
    if(i>=0)reel.likes.splice(i,1);
    else{reel.likes.push(me.id);
      if(reel.from.id!==me.id)notify(reel.from.id,'reel',me.nick+' أعجب بالريلز بتاعك ❤️');}
    save(); broadcastAll({type:'reelUpdate',reel}); return res.json({ok:true,reel});
  }
  if(action==='comment'){
    if(isBlocked(reel.from.id,me.id)||isBlocked(me.id,reel.from.id))
      return res.status(403).json({error:'ما تقدرش تعلق على ريلز العضو ده'});
    const text=cleanCommentText(req,res); if(!text)return;
    const c=addComment(reel,me,text); save(); broadcastAll({type:'reelUpdate',reel});
    if(reel.from.id!==me.id)notify(reel.from.id,'reel',me.nick+' علق على الريلز بتاعك 💬 '+text.slice(0,60));
    return res.json({ok:true,reel,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(reel,me,req.body.commentId,res))return;
    save(); broadcastAll({type:'reelUpdate',reel}); return res.json({ok:true,reel});
  }
  if(action==='share'){
    reel.shares=(reel.shares||0)+1; save();
    return res.json({ok:true,reel,shareText:'🎬 ريلز من '+reel.from.nick+(reel.caption?': '+reel.caption:'')+
      (reel.ytId?' https://www.youtube.com/shorts/'+reel.ytId:'')});
  }
  if(action==='delete'){
    if(reel.from.id!==me.id&&RANKS[me.rank].power<80)
      return res.status(403).json({error:'ما تقدرش تحذف ريلز غيرك'});
    db.reels=db.reels.filter(x=>x.id!==reel.id); save();
    broadcastAll({type:'reelDelete',id:reel.id}); return res.json({ok:true});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});

// ===== تيك توك 🎵: تضمين رسمي فقط من روابط يضيفها المالك أو الأعضاء =====
// بصراحة: مافيش API عام مجاني لفييد «For You» الشخصي؛ القسم بيعرض الفيديوهات
// اللي الأعضاء يضيفوها بروابطها الرسمية، والتشغيل بيتم جوه مشغل تيك توك الرسمي.
function parseTikTokUrl(raw){
  let t=String(raw||'').trim().slice(0,600);
  if(!t)return null;
  if(!/^https?:\/\//i.test(t))t='https://'+t;
  let u;try{u=new URL(t)}catch(e){return null}
  const host=u.hostname.toLowerCase().replace(/^www\./,'');
  if(!['tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com'].includes(host))return null;
  const path=decodeURIComponent(u.pathname||'');
  if(/^\/@[A-Za-z0-9_.-]{1,40}\/photo\//.test(path))return null;
  let m=path.match(/^\/@([A-Za-z0-9_.-]{1,40})\/video\/(\d{8,30})\/?$/);
  if(m)return {videoId:m[2],author:'@'+m[1],url:'https://www.tiktok.com/@'+m[1]+'/video/'+m[2]};
  m=path.match(/^\/(?:embed\/v2|v)\/(\d{8,30})(?:\.html)?\/?$/);
  if(m)return {videoId:m[1],author:'',url:'https://www.tiktok.com/video/'+m[1]};
  m=path.match(/^\/video\/(\d{8,30})\/?$/);
  if(m)return {videoId:m[1],author:'',url:'https://www.tiktok.com/video/'+m[1]};
  if(host==='vm.tiktok.com'||host==='vt.tiktok.com'||/^\/t\/[A-Za-z0-9_-]+\/?$/.test(path))
    return {shortUrl:'https://'+host+path};
  return null;
}
async function resolveTikTok(raw){
  const first=parseTikTokUrl(raw);
  if(!first||first.videoId)return first;
  // روابط المشاركة القصيرة: بنتبع التحويلات على نطاقات تيك توك بس، من غير ما نجيب أي صفحة غريبة
  let cur=first.shortUrl;
  for(let i=0;i<4;i++){
    const ctrl=new AbortController();const to=setTimeout(()=>ctrl.abort(),6000);
    let r;
    try{
      r=await fetch(cur,{method:'GET',redirect:'manual',signal:ctrl.signal,
        headers:{'User-Agent':'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'}});
    }catch(e){return null}finally{clearTimeout(to)}
    const loc=r.headers.get('location')||'';
    try{if(r.body)await r.body.cancel()}catch(e){}
    if(!loc)return null;
    const next=new URL(loc,cur).toString();
    const parsed=parseTikTokUrl(next);
    if(parsed&&parsed.videoId)return parsed;
    if(!parsed)return null;
    cur=parsed.shortUrl||next;
  }
  return null;
}
app.post('/api/tiktok',async(req,res)=>{
  const me=auth(req,res);if(!me)return;
  if(!featureOn('tiktok',me))return res.status(403).json({error:'🎵 التيك توك مقفول من المالك دلوقتي'});
  db.tiktoks=db.tiktoks||[];
  const {action}=req.body||{};
  const list=()=>db.tiktoks.slice().reverse().slice(0,80);
  if(action==='list')return res.json({videos:list()});
  if(me.rank==='guest')return res.status(403).json({error:'إضافة فيديو تيك توك والتفاعل للعضو المسجل بس، وانت تقدر تتفرج وتقلب'});
  if(action==='post'){
    const caption=String(req.body.caption||'').trim().slice(0,200);
    if(bannedHit(caption))return res.status(400).json({error:'في كلمة محظورة في وصف الفيديو'});
    const parsed=await resolveTikTok(req.body.url);
    if(!parsed||!parsed.videoId)
      return res.status(400).json({error:'حط رابط فيديو تيك توك رسمي صح، زي رابط المشاركة من تطبيق تيك توك'});
    if(db.tiktoks.some(x=>x.videoId===parsed.videoId))
      return res.status(400).json({error:'الفيديو ده موجود في قسم التيك توك خلاص، قلب هتلاقيه 🎵'});
    const video={id:crypto.randomUUID(),videoId:parsed.videoId,url:parsed.url,author:parsed.author||'',
      caption,from:msgFrom(me),likes:[],comments:[],shares:0,ts:Date.now()};
    db.tiktoks.push(video);if(db.tiktoks.length>300)db.tiktoks=db.tiktoks.slice(-300);
    save();broadcastAll({type:'tiktok',video});
    return res.json({ok:true,video,videos:list()});
  }
  const video=db.tiktoks.find(x=>x.id===req.body.id);
  if(!video)return res.status(404).json({error:'الفيديو مش موجود'});
  video.likes=video.likes||[];video.comments=video.comments||[];
  if(action==='like'){
    const i=video.likes.indexOf(me.id);
    if(i>=0)video.likes.splice(i,1);
    else{video.likes.push(me.id);
      if(video.from.id!==me.id)notify(video.from.id,'tiktok',me.nick+' أعجب بفيديو التيك توك اللي ضفته ❤️');}
    save();broadcastAll({type:'tiktokUpdate',video});return res.json({ok:true,video});
  }
  if(action==='comment'){
    if(isBlocked(video.from.id,me.id)||isBlocked(me.id,video.from.id))
      return res.status(403).json({error:'ما تقدرش تعلق على فيديو العضو ده'});
    const text=cleanCommentText(req,res);if(!text)return;
    const c=addComment(video,me,text);save();broadcastAll({type:'tiktokUpdate',video});
    if(video.from.id!==me.id)notify(video.from.id,'tiktok',me.nick+' علق على فيديو التيك توك بتاعك 💬 '+text.slice(0,60));
    return res.json({ok:true,video,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(video,me,req.body.commentId,res))return;
    save();broadcastAll({type:'tiktokUpdate',video});return res.json({ok:true,video});
  }
  if(action==='share'){
    video.shares=(video.shares||0)+1;save();broadcastAll({type:'tiktokUpdate',video});
    return res.json({ok:true,video,shareText:'🎵 تيك توك '+(video.author?video.author+' ':'')+
      (video.caption?video.caption+' ':'')+video.url});
  }
  if(action==='delete'){
    if(video.from.id!==me.id&&RANKS[me.rank].power<80)
      return res.status(403).json({error:'ما تقدرش تحذف فيديو غيرك، الحذف لصاحبه أو الإدارة'});
    db.tiktoks=db.tiktoks.filter(x=>x.id!==video.id);save();
    broadcastAll({type:'tiktokDelete',id:video.id});return res.json({ok:true});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});

// ===== بث تيك توك مباشر 🔴: مشاهدة جوه الشات بمشغل تيك توك الرسمي =====
function parseTikTokLive(raw){
  let t=String(raw||'').trim().slice(0,600);
  if(!t)return null;
  const bare=t.replace(/^@/,'');
  if(/^[A-Za-z0-9_.-]{2,40}$/.test(bare)&&!t.includes('/'))
    return {username:bare,url:'https://www.tiktok.com/@'+bare+'/live',
      embedUrl:'https://www.tiktok.com/embed/@'+bare+'/live'};
  if(!/^https?:\/\//i.test(t))t='https://'+t;
  let u;try{u=new URL(t)}catch(e){return null}
  const host=u.hostname.toLowerCase().replace(/^www\./,'');
  if(!['tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com'].includes(host))return null;
  const path=decodeURIComponent(u.pathname||'');
  if(host==='vm.tiktok.com'||host==='vt.tiktok.com'||/^\/t\/[A-Za-z0-9_-]+\/?$/.test(path))
    return {needsResolve:true,url:'https://'+host+path};
  let m=path.match(/^\/@([A-Za-z0-9_.-]{2,40})(?:\/live)?\/?$/);
  if(!m)m=path.match(/^\/embed\/@([A-Za-z0-9_.-]{2,40})\/live\/?$/);
  if(!m)return null;
  return {username:m[1],url:'https://www.tiktok.com/@'+m[1]+'/live',
    embedUrl:'https://www.tiktok.com/embed/@'+m[1]+'/live'};
}
app.post('/api/tiktok-live',async(req,res)=>{
  const me=auth(req,res);if(!me)return;
  if(!featureOn('tiktokLive',me))return res.status(403).json({error:'🔴 بث تيك توك المباشر مقفول من المالك دلوقتي'});
  db.tiktokLives=db.tiktokLives||[];
  const {action}=req.body||{};
  const list=()=>db.tiktokLives.slice().sort((a,b)=>
    (b.featured?1:0)-(a.featured?1:0)||b.ts-a.ts).slice(0,60);
  if(action==='list')return res.json({lives:list()});
  if(me.rank==='guest')return res.status(403).json({error:'إضافة بث تيك توك والتفاعل للعضو المسجل بس، وانت تقدر تتفرج وتسمع من الشات'});
  if(action==='add'){
    let parsed=parseTikTokLive(req.body.url||req.body.username);
    if(parsed&&parsed.needsResolve)parsed=await resolvePlatformRedirect(parsed.url,TT_HOSTS,parseTikTokLive);
    if(!parsed)return res.status(400).json({error:'حط اسم مستخدم تيك توك أو رابط لايف رسمي صح، زي @username أو tiktok.com/@username/live'});
    const title=String(req.body.title||'').trim().slice(0,140);
    if(bannedHit(title))return res.status(400).json({error:'في كلمة محظورة في عنوان البث'});
    let live=db.tiktokLives.find(x=>x.username.toLowerCase()===parsed.username.toLowerCase()&&x.status!=='closed');
    if(live){live.title=title||live.title;live.ts=Date.now();}
    else{
      live={id:crypto.randomUUID(),username:parsed.username,url:parsed.url,embedUrl:parsed.embedUrl,
        title:title||('لايف @'+parsed.username),from:msgFrom(me),status:'live',featured:false,
        hearts:[],heartCount:0,comments:[],shares:0,watchers:[],ts:Date.now()};
      db.tiktokLives.push(live);if(db.tiktokLives.length>100)db.tiktokLives=db.tiktokLives.slice(-100);
    }
    save();broadcastAll({type:'tiktokLive',live});
    return res.json({ok:true,live,lives:list()});
  }
  const live=db.tiktokLives.find(x=>x.id===req.body.id);
  if(!live)return res.status(404).json({error:'البث مش موجود أو اتقفل'});
  live.hearts=live.hearts||[];live.comments=live.comments||[];live.watchers=live.watchers||[];
  const update=()=>{save();broadcastAll({type:'tiktokLiveUpdate',live});};
  if(action==='watch'){
    if(!live.watchers.includes(me.id))live.watchers.push(me.id);
    update();return res.json({ok:true,live});
  }
  if(action==='heart'){
    live.heartCount=(live.heartCount||0)+1;
    if(!live.hearts.includes(me.id))live.hearts.push(me.id);
    update();return res.json({ok:true,live});
  }
  if(action==='comment'){
    const text=cleanCommentText(req,res);if(!text)return;
    const c=addComment(live,me,text);update();
    return res.json({ok:true,live,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(live,me,req.body.commentId,res))return;
    update();return res.json({ok:true,live});
  }
  if(action==='share'){
    live.shares=(live.shares||0)+1;update();
    return res.json({ok:true,live,shareText:'🔴 بث تيك توك مباشر @'+live.username+
      (live.title?' · '+live.title:'')+' — شوفه واسمعه من قسم بث تيك توك جوه الشات 🎵 '+live.url});
  }
  if(action==='feature'||action==='close'){
    if(me.rank!=='malik')return res.status(403).json({error:'تثبيت أو قفل بث تيك توك للمالك بس 👑'});
    if(action==='feature')live.featured=!live.featured;
    else{live.status='closed';live.featured=false;}
    update();return res.json({ok:true,live,lives:list()});
  }
  if(action==='delete'){
    if(live.from.id!==me.id&&me.rank!=='malik')
      return res.status(403).json({error:'حذف بث تيك توك لصاحبه أو المالك بس'});
    db.tiktokLives=db.tiktokLives.filter(x=>x.id!==live.id);save();
    broadcastAll({type:'tiktokLiveDelete',id:live.id});return res.json({ok:true,lives:list()});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});


// ===== بث وسوشيال 📺: فيسبوك وإنستجرام ويوتيوب بتضمين رسمي جوه الشات =====
// v3.10.51: روابط المشاركة القصيرة (fb.watch و/share/v و/share/r) كانت بتتحول
// لعنوان غلط على facebook.com فالمشغل يقول «الفيديو غير متوفر». دلوقتي بنتبع
// التحويلات على نطاقات المنصة بس لحد الرابط الرسمي، وبعدين ننضف التتبع ونبني
// href رسمي للمشغل. الفيديو الخاص/المقيد بالدولة أو السن/اللي محتاج دخول ممكن
// فيسبوك نفسه يمنع تضمينه، وساعتها بنوضح السبب ونسيب فتح التطبيق حل أخير.
function socialInputUrl(raw){
  let t=String(raw||'').trim().slice(0,2000);
  const found=t.match(/https?:\/\/[^\s<>"']+/i)||t.match(/(?:www\.|m\.|web\.|mbasic\.|business\.)?(?:facebook\.com|fb\.watch|instagram\.com|instagr\.am|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|youtube\.com|youtu\.be)\/[^\s<>"']+/i);
  if(found)t=found[0].replace(/[),.;،]+$/,'');
  if(t&&!/^https?:\/\//i.test(t)&&t.includes('.'))t='https://'+t;
  return t;
}
function urlParts(raw){
  const t=socialInputUrl(raw);if(!t)return null;
  let u;try{u=new URL(t)}catch(e){return null}
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;
  let path='/';try{path=decodeURIComponent(u.pathname||'/')}catch(e){path=u.pathname||'/'}
  return {u,host:u.hostname.toLowerCase(),path};
}
const FB_HOSTS=new Set(['facebook.com','www.facebook.com','m.facebook.com','web.facebook.com','mbasic.facebook.com','business.facebook.com','touch.facebook.com','fb.watch','www.fb.watch','fb.com','www.fb.com','l.facebook.com','lm.facebook.com']);
const IG_HOSTS=new Set(['instagram.com','www.instagram.com','m.instagram.com','instagr.am','www.instagr.am','l.instagram.com']);
const TT_HOSTS=new Set(['tiktok.com','www.tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com']);
function facebookEmbed(canonical,kind){
  const vertical=kind==='reel';
  return 'https://www.facebook.com/plugins/video.php?height='+(vertical?720:500)+
    '&href='+encodeURIComponent(canonical)+'&show_text=false&width=500&t=0&autoplay=false';
}
function parseFacebookLink(raw){
  const x=urlParts(raw);if(!x||!FB_HOSTS.has(x.host))return null;
  const {u,path}=x;
  if(x.host==='l.facebook.com'||x.host==='lm.facebook.com'){
    const target=u.searchParams.get('u')||'';
    return target?parseFacebookLink(target):null;
  }
  if(/^\/(?:login\.php|checkpoint\/?)$/.test(path)){
    const next=u.searchParams.get('next')||'';
    return next?parseFacebookLink(next.startsWith('http')?next:'https://www.facebook.com'+next):null;
  }
  if(x.host.endsWith('fb.watch')||x.host.endsWith('fb.com')||/^\/share\/[vr]\/[A-Za-z0-9_-]+\/?$/.test(path))
    return {needsResolve:true,url:'https://'+x.host+path};
  let id='',page='',kind='video';
  let m=path.match(/^\/([A-Za-z0-9_.-]{1,80})\/videos\/(?:vb\.\d+\/|vl\.\d+\/)?(\d{5,30})(?:\/|$)/);
  if(m){page=m[1];id=m[2]}
  if(!id){m=path.match(/^\/videos\/(\d{5,30})(?:\/|$)/);if(m)id=m[1]}
  if(!id){m=path.match(/^\/(?:reel|reels)\/(\d{5,30})(?:\/|$)/);if(m){id=m[1];kind='reel'}}
  if(!id){m=path.match(/^\/([A-Za-z0-9_.-]{1,80})\/(?:reel|reels)\/(\d{5,30})(?:\/|$)/);
    if(m){page=m[1];id=m[2];kind='reel'}}
  if(!id&&/^\/(?:watch|watch\/live|video\.php|live|videos)\/?$/.test(path)){
    id=u.searchParams.get('v')||u.searchParams.get('video_id')||'';
    if(/live/.test(path))kind='live';
  }
  if(!id){m=path.match(/^\/([A-Za-z0-9_.-]{1,80})\/live\/(\d{5,30})(?:\/|$)/);
    if(m){page=m[1];id=m[2];kind='live'}}
  if(!/^\d{5,30}$/.test(id))return null;
  const canonical=kind==='reel'?'https://www.facebook.com/reel/'+id+'/'
    :(page&&!['watch','videos','reel','reels','live','share'].includes(page.toLowerCase())
      ?'https://www.facebook.com/'+encodeURIComponent(page)+'/videos/'+id+'/'
      :'https://www.facebook.com/watch/?v='+id);
  return {kind,author:page?'@'+page:'',videoId:id,url:canonical,embedUrl:facebookEmbed(canonical,kind),
    embedNote:'لو ظهر «الفيديو غير متوفر» فغالبًا الفيديو مش عام، أو مقيد بدولة أو سن، أو فيسبوك طالب تسجيل دخول ومنع التضمين. دوس فتح التطبيق للمشاهدة هناك.'};
}
function parseInstagramLink(raw){
  let t=String(raw||'').trim().slice(0,2000);
  if(/^@?[A-Za-z0-9_.]{2,40}$/.test(t)){
    const user=t.replace(/^@/,'');
    return {kind:'live',author:'@'+user,url:'https://www.instagram.com/'+user+'/live/',
      embedUrl:'https://www.instagram.com/'+user+'/live/embed/',
      embedNote:'لايف إنستجرام ممكن يطلب تسجيل دخول أو يمنع التضمين؛ لو ما ظهرش دوس فتح التطبيق.'};
  }
  const x=urlParts(t);if(!x||!IG_HOSTS.has(x.host))return null;
  const {u,path}=x;
  if(x.host==='l.instagram.com'){
    const target=u.searchParams.get('u')||'';
    return target?parseInstagramLink(target):null;
  }
  if(/^\/accounts\/login\/?$/.test(path)){
    const next=u.searchParams.get('next')||'';
    return next?parseInstagramLink(next.startsWith('http')?next:'https://www.instagram.com'+next):null;
  }
  if(/^\/share\/(?:reel\/)?[A-Za-z0-9_-]{5,80}\/?$/.test(path))
    return {needsResolve:true,url:'https://www.instagram.com'+path};
  let m=path.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})(?:\/embed(?:\/captioned)?)?\/?$/);
  if(!m){const um=path.match(/^\/([A-Za-z0-9_.]{2,40})\/(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})(?:\/embed(?:\/captioned)?)?\/?$/);
    if(um)m=[um[0],um[2],um[3],um[1]];}
  if(m){
    const type=m[1]==='p'?'p':'reel';
    const canonical='https://www.instagram.com/'+type+'/'+m[2]+'/';
    return {kind:type==='reel'?'reel':'post',author:m[3]?'@'+m[3]:'',url:canonical,
      embedUrl:canonical+'embed/',
      embedNote:'التضمين للبوستات والريلز العامة بس؛ الحساب الخاص أو تقييد الدولة والسن أو تسجيل الدخول ممكن يمنع الظهور، وساعتها دوس فتح التطبيق.'};
  }
  m=path.match(/^\/([A-Za-z0-9_.]{2,40})\/live\/?$/);
  if(m)return {kind:'live',author:'@'+m[1],url:'https://www.instagram.com/'+m[1]+'/live/',
    embedUrl:'https://www.instagram.com/'+m[1]+'/live/embed/',
    embedNote:'لايف إنستجرام ممكن يطلب تسجيل دخول أو يمنع التضمين؛ لو ما ظهرش دوس فتح التطبيق.'};
  return null;
}
function parseSocialLink(platform,raw){
  if(platform==='facebook')return parseFacebookLink(raw);
  if(platform==='instagram')return parseInstagramLink(raw);
  if(platform==='youtube'){
    const x=urlParts(raw);if(!x)return null;
    const host=x.host.replace(/^www\.|^m\./,''),path=x.path;let id='';
    if(host==='youtu.be')id=path.slice(1).split('/')[0];
    else if(['youtube.com','youtube-nocookie.com'].includes(host)){
      id=x.u.searchParams.get('v')||'';
      const m=path.match(/^\/(?:live|embed|shorts|v)\/([A-Za-z0-9_-]{6,20})/);
      if(m)id=m[1];
    }
    if(!/^[A-Za-z0-9_-]{6,20}$/.test(id))return null;
    return {kind:/\/live\//.test(path)?'live':'video',author:'',
      url:'https://www.youtube.com/watch?v='+id,
      embedUrl:'https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0',
      embedNote:'لو يوتيوب منع التشغيل هنا بسبب الخصوصية أو الدولة، دوس فتح التطبيق.'};
  }
  return null;
}
async function resolvePlatformRedirect(startUrl,allowedHosts,parser){
  let cur=startUrl;
  for(let i=0;i<6;i++){
    const x=urlParts(cur);
    if(!x||!allowedHosts.has(x.host))return null;
    const ctrl=new AbortController();const to=setTimeout(()=>ctrl.abort(),7000);
    let r;
    try{
      r=await fetch(cur,{method:'GET',redirect:'manual',signal:ctrl.signal,
        headers:{'User-Agent':'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
          'Accept-Language':'ar,en;q=0.8'}});
    }catch(e){return null}finally{clearTimeout(to)}
    const loc=r.headers.get('location')||'';
    try{if(r.body)await r.body.cancel()}catch(e){}
    if(!loc)return null;
    let next;try{next=new URL(loc,cur).toString()}catch(e){return null}
    const parsed=parser(next);
    if(parsed&&!parsed.needsResolve)return parsed;
    const nx=urlParts(next);
    if(!nx||!allowedHosts.has(nx.host))return null;
    cur=next;
  }
  return null;
}
async function resolveSocialLink(platform,raw){
  const parsed=parseSocialLink(platform,raw);
  if(!parsed||!parsed.needsResolve)return parsed;
  if(platform==='facebook')return resolvePlatformRedirect(parsed.url,FB_HOSTS,parseFacebookLink);
  if(platform==='instagram')return resolvePlatformRedirect(parsed.url,IG_HOSTS,parseInstagramLink);
  return null;
}
async function repairSocialItem(item){
  if(!item||!item.url)return item;
  let raw=item.url;
  // إصلاح عناصر اتحفظت قبل v3.10.51: fb.watch/code اتحولت غلط لfacebook.com/code
  if(item.platform==='facebook'){
    const x=urlParts(raw);
    if(x&&x.host==='www.facebook.com'&&/^\/[A-Za-z0-9_-]{6,40}\/?$/.test(x.path)&&
      !/^\/(watch|videos|reel|reels|live|share|profile\.php)\/?$/.test(x.path))
      raw='https://fb.watch'+x.path;
  }
  const parsed=await resolveSocialLink(item.platform,raw);
  if(parsed&&parsed.embedUrl&&(parsed.url!==item.url||parsed.embedUrl!==item.embedUrl)){
    item.url=parsed.url;item.embedUrl=parsed.embedUrl;item.kind=parsed.kind||item.kind;
    item.author=parsed.author||item.author||'';item.embedNote=parsed.embedNote||item.embedNote||'';
  }else if(parsed&&parsed.embedNote)item.embedNote=parsed.embedNote;
  return item;
}
const SOCIAL_FEATURE={facebook:'facebookLive',instagram:'instagramLive',youtube:'youtubeSocial'};
const SOCIAL_LABEL={facebook:'فيسبوك 📘',instagram:'إنستجرام 📸',youtube:'يوتيوب 📺'};
app.post('/api/social',async(req,res)=>{
  const me=auth(req,res);if(!me)return;
  db.socialStreams=db.socialStreams||[];
  const {action}=req.body||{};
  const platform=['facebook','instagram','youtube'].includes(req.body.platform)?req.body.platform:'';
  const list=()=>db.socialStreams.slice().sort((a,b)=>
    (b.featured?1:0)-(a.featured?1:0)||b.ts-a.ts).slice(0,80);
  if(action==='list'){
    const items=list().filter(x=>featureOn(SOCIAL_FEATURE[x.platform],me)||me.rank==='malik');
    await Promise.all(items.slice(0,20).map(x=>repairSocialItem(x).catch(()=>x)));
    return res.json({items});
  }
  if(platform&&!featureOn(SOCIAL_FEATURE[platform],me))
    return res.status(403).json({error:SOCIAL_LABEL[platform]+' مقفول من المالك دلوقتي'});
  if(me.rank==='guest')return res.status(403).json({error:'إضافة روابط السوشيال والتفاعل للعضو المسجل بس، وانت تقدر تتفرج من الشات'});
  if(action==='add'){
    if(!platform)return res.status(400).json({error:'اختار المنصة الأول'});
    const parsed=await resolveSocialLink(platform,req.body.url);
    if(!parsed)return res.status(400).json({error:'الرابط ده ما وصلناش منه لفيديو رسمي من '+SOCIAL_LABEL[platform]+
      '. انسخ رابط المشاركة من التطبيق نفسه، واتأكد إن الفيديو عام ومش محتاج تسجيل دخول'+
      (platform==='instagram'?'، أو @username للايف، أو رابط ريلز/بوست':'')});
    const title=String(req.body.title||'').trim().slice(0,140);
    if(bannedHit(title))return res.status(400).json({error:'في كلمة محظورة في العنوان'});
    let item=db.socialStreams.find(x=>x.platform===platform&&x.url===parsed.url&&x.status!=='closed');
    if(item){item.title=title||item.title;item.ts=Date.now();}
    else{
      item={id:crypto.randomUUID(),platform,kind:parsed.kind,author:parsed.author||'',
        url:parsed.url,embedUrl:parsed.embedUrl,embedNote:parsed.embedNote||'',title:title||(SOCIAL_LABEL[platform]+' '+(parsed.author||'')),
        from:msgFrom(me),status:'live',featured:false,hearts:[],heartCount:0,
        comments:[],shares:0,watchers:[],ts:Date.now()};
      db.socialStreams.push(item);if(db.socialStreams.length>150)db.socialStreams=db.socialStreams.slice(-150);
    }
    save();broadcastAll({type:'social',item});
    return res.json({ok:true,item,items:list()});
  }
  const item=db.socialStreams.find(x=>x.id===req.body.id);
  if(!item)return res.status(404).json({error:'الرابط مش موجود أو اتقفل'});
  if(!featureOn(SOCIAL_FEATURE[item.platform],me))
    return res.status(403).json({error:SOCIAL_LABEL[item.platform]+' مقفول من المالك دلوقتي'});
  item.hearts=item.hearts||[];item.comments=item.comments||[];item.watchers=item.watchers||[];
  const update=()=>{save();broadcastAll({type:'socialUpdate',item});};
  if(action==='watch'){
    await repairSocialItem(item).catch(()=>item);
    if(!item.watchers.includes(me.id))item.watchers.push(me.id);
    update();return res.json({ok:true,item});
  }
  if(action==='heart'){
    item.heartCount=(item.heartCount||0)+1;
    if(!item.hearts.includes(me.id))item.hearts.push(me.id);
    update();return res.json({ok:true,item});
  }
  if(action==='comment'){
    const text=cleanCommentText(req,res);if(!text)return;
    const c=addComment(item,me,text);update();return res.json({ok:true,item,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(item,me,req.body.commentId,res))return;
    update();return res.json({ok:true,item});
  }
  if(action==='share'){
    item.shares=(item.shares||0)+1;update();
    return res.json({ok:true,item,shareText:'📺 '+SOCIAL_LABEL[item.platform]+' '+
      (item.author?item.author+' ':'')+(item.title?item.title+' ':'')+
      '— شوفه من قائمة بث وسوشيال جوه الشات '+item.url});
  }
  if(action==='feature'||action==='close'){
    if(me.rank!=='malik')return res.status(403).json({error:'تمييز أو قفل روابط السوشيال للمالك بس 👑'});
    if(action==='feature')item.featured=!item.featured;
    else{item.status='closed';item.featured=false;}
    update();return res.json({ok:true,item,items:list()});
  }
  if(action==='delete'){
    if(item.from.id!==me.id&&me.rank!=='malik')
      return res.status(403).json({error:'حذف الرابط لصاحبه أو المالك بس'});
    db.socialStreams=db.socialStreams.filter(x=>x.id!==item.id);save();
    broadcastAll({type:'socialDelete',id:item.id});return res.json({ok:true,items:list()});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});


// ===== 🌉 جسر الشاتات: كل شات يفضل مكانه، والربط بموافقة صاحبه بس =====
// صاحب الشات الشريك يركب مفتاح API أو ويدجت عنده؛ من غير تركيبه وموافقته
// ما ينفعش نتصل بأي شات عشوائي ولا نسحب أعضاءه. الرسائل بتتنقل باسم الشات المصدر.
function bridgeStore(){db.bridges=db.bridges||[];db.bridgeLog=db.bridgeLog||[];return db.bridges}
function bridgeRoom(){
  let room=db.rooms.find(r=>r.id==='bridge');
  if(!room){room={id:'bridge',name:'جسر الشاتات 🌉',topic:'كلام مع شاتات شريكة وافقت على الربط',
    desc:'غرفة الجسر: رسائل من شاتات شريكة بموافقة أصحابها، وكل واحد يفضل في شاته',
    passHash:'',passSalt:'',closed:false};db.rooms.push(room);save();
    broadcastAll({type:'rooms',rooms:publicRooms()});}
  return room;
}
function bridgeAdminView(){
  return bridgeStore().map(b=>({id:b.id,name:b.name,url:b.url,webhookUrl:b.webhookUrl||'',
    enabled:b.enabled!==false,createdAt:b.createdAt,lastSeen:b.lastSeen||0,
    messages:b.messages||0,keyHint:b.keyHint||''}));
}
function bridgeAdminAction(me,req,res){
  if(me.rank!=='malik')return res.status(403).json({error:'ربط الشاتات الشريكة للمالك بس 👑'});
  const action=String(req.body.action||'');
  if(action==='bridgeAdd'){
    const name=String(req.body.name||'').trim().slice(0,60);
    const url=String(req.body.url||'').trim().slice(0,300);
    const webhookUrl=String(req.body.webhookUrl||'').trim().slice(0,400);
    if(!name)return res.status(400).json({error:'اكتب اسم الشات الشريك'});
    if(webhookUrl&&!/^https?:\/\/[^\s]+$/i.test(webhookUrl))
      return res.status(400).json({error:'رابط الويب هوك لازم يكون http أو https صح'});
    const key='FLASH-BRIDGE-'+crypto.randomBytes(24).toString('hex');
    const salt=crypto.randomBytes(16).toString('hex');
    const partner={id:crypto.randomUUID(),name,url,webhookUrl,enabled:true,
      keySalt:salt,keyHash:hashPass(key,salt),keyHint:key.slice(-6),
      createdAt:Date.now(),lastSeen:0,messages:0,by:me.nick};
    bridgeStore().push(partner);bridgeRoom();
    modLog(me,'bridgeAdd',name);save();
    return res.json({ok:true,partner:bridgeAdminView().find(x=>x.id===partner.id),key,
      warning:'المفتاح ده بيظهر مرة واحدة بس. اديه لصاحب الشات الشريك بس، ولو اتسرب اعمل إلغاء وولد واحد جديد'});
  }
  const partner=bridgeStore().find(b=>b.id===String(req.body.id||''));
  if(!partner)return res.status(404).json({error:'الشات الشريك مش موجود'});
  if(action==='bridgeToggle'){
    partner.enabled=req.body.enabled!==undefined?!!req.body.enabled:partner.enabled===false;
    modLog(me,'bridgeToggle',partner.name+' '+(partner.enabled?'شغال':'موقوف'));save();
    return res.json({ok:true,bridges:bridgeAdminView()});
  }
  if(action==='bridgeDelete'||action==='bridgeRevoke'){
    db.bridges=bridgeStore().filter(b=>b.id!==partner.id);
    modLog(me,'bridgeRevoke',partner.name);save();
    return res.json({ok:true,bridges:bridgeAdminView()});
  }
  return res.status(400).json({error:'إجراء جسر مش معروف'});
}
function bridgeAuth(req){
  const key=String(req.headers['x-bridge-key']||req.body.key||'');
  if(!key)return null;
  const partner=bridgeStore().find(b=>b.enabled!==false&&b.keyHash&&
    hashPass(key,b.keySalt)===b.keyHash);
  if(partner){partner.lastSeen=Date.now();}
  return partner||null;
}
const bridgeRate=new Map();
function bridgeRateOk(partner,ip){
  const key=partner.id+':'+ip,now=Date.now();
  const arr=(bridgeRate.get(key)||[]).filter(t=>now-t<60000);arr.push(now);
  bridgeRate.set(key,arr);return arr.length<=30;
}
async function bridgeWebhook(partner,payload){
  if(!partner.webhookUrl)return false;
  try{
    const ctrl=new AbortController();const to=setTimeout(()=>ctrl.abort(),6000);
    const r=await fetch(partner.webhookUrl,{method:'POST',signal:ctrl.signal,
      headers:{'content-type':'application/json','x-flashoo-bridge':partner.id},
      body:JSON.stringify(payload)}).finally(()=>clearTimeout(to));
    return r.ok;
  }catch(e){return false}
}
const bridgeRandomQueue=[]; // {partner,nick,gender,country,language,ts,sessionId}
const bridgeRandomSessions=new Map(); // sessionId -> {partner,externalNick,localId,localNick,ts}
app.post('/api/bridge/message',(req,res)=>{
  const partner=bridgeAuth(req);
  if(!partner)return res.status(401).json({error:'مفتاح الجسر غلط أو الربط موقوف من المالك'});
  const info=req._secInfo||clientInfo(req);
  if(!bridgeRateOk(partner,info.ip))return res.status(429).json({error:'رسائل الجسر سريعة زيادة، هدي شوية'});
  const nick=cleanNick(req.body.fromNick||req.body.nick)||'زائر';
  const text=String(req.body.text||'').trim().slice(0,800);
  if(!text)return res.status(400).json({error:'اكتب رسالة'});
  if(insultHit(text)||payloadScan(text).length||bannedHit(text)){
    securityAlert('bridge-block', {nick:nick+' · '+partner.name,rank:'guest',id:''},info,60,
      ['رسالة جسر مرفوضة من '+partner.name],'وقف الرسالة');
    return res.status(400).json({error:'الرسالة اتوقفت عشان فيها إساءة أو حمولة مشبوهة'});
  }
  const room=bridgeRoom();
  const msg={id:crypto.randomUUID(),room:room.id,
    from:{id:'bridge:'+partner.id,nick:nick+' 🌉 '+partner.name,rank:'guest',avatar:'',badge:'🌉'},
    text,sticker:'',stickerId:'',image:'',audio:'',format:null,reactions:{},quote:null,
    bridge:{partnerId:partner.id,partnerName:partner.name,fromNick:nick},ts:Date.now()};
  db.messages.push(msg);if(db.messages.length>2000)db.messages=db.messages.slice(-2000);
  partner.messages=(partner.messages||0)+1;
  db.bridgeLog.push({id:msg.id,partnerId:partner.id,partnerName:partner.name,nick,ts:msg.ts});
  if(db.bridgeLog.length>500)db.bridgeLog=db.bridgeLog.slice(-500);
  save();broadcastRoom(room.id,{type:'msg',...msg});
  res.json({ok:true,id:msg.id,room:room.name});
});
app.post('/api/bridge/random',(req,res)=>{
  const partner=bridgeAuth(req);
  if(!partner)return res.status(401).json({error:'مفتاح الجسر غلط أو الربط موقوف'});
  const nick=cleanNick(req.body.nick||req.body.fromNick)||'زائر';
  // شريك محلي مستني في النرد؟
  const local=[...diceQueue.values()].find(e=>e.ws.readyState===1);
  if(local){
    diceQueue.delete(local.user.id);
    const sessionId=crypto.randomUUID();
    bridgeRandomSessions.set(sessionId,{partner,externalNick:nick,
      localId:local.user.id,localNick:local.user.nick,ts:Date.now()});
    send(local.ws,{type:'randomPartner',action:'matched',
      partner:{id:'bridge:'+sessionId,nick:nick+' 🌉 '+partner.name,rank:'guest',
        rankDisplay:'شات شريك',avatar:'',bridgeSession:sessionId}});
    return res.json({ok:true,matched:true,sessionId,partner:local.user.nick,chat:'فلاشوو شات'});
  }
  const entry={partner,nick,gender:req.body.gender||'',country:req.body.country||'',
    language:req.body.language||'',ts:Date.now(),sessionId:crypto.randomUUID()};
  bridgeRandomQueue.push(entry);
  res.json({ok:true,waiting:true,sessionId:entry.sessionId,
    note:'هنبلغ الويب هوك أول ما شريك من فلاشوو شات يرمي النرد ويطابق'});
});
app.post('/api/bridge/random/message',(req,res)=>{
  const partner=bridgeAuth(req);
  if(!partner)return res.status(401).json({error:'مفتاح الجسر غلط أو الربط موقوف'});
  const session=bridgeRandomSessions.get(String(req.body.sessionId||''));
  if(!session||session.partner.id!==partner.id)
    return res.status(404).json({error:'جلسة الشريك العشوائي مش موجودة أو انتهت'});
  const text=String(req.body.text||'').trim().slice(0,800);
  if(!text||insultHit(text)||payloadScan(text).length)
    return res.status(400).json({error:'الرسالة فاضية أو اتوقفت للحماية'});
  sendTalkTo(session.localId,session.localNick,{type:'private',id:crypto.randomUUID(),
    from:{id:'bridge:'+req.body.sessionId,nick:session.externalNick+' 🌉 '+partner.name,rank:'guest',avatar:''},
    fromId:'bridge:'+req.body.sessionId,to:session.localNick,toId:session.localId,
    text,ts:Date.now(),bridgeSession:req.body.sessionId});
  res.json({ok:true});
});
app.get('/bridge-widget.js',(req,res)=>{
  res.type('application/javascript').send(
`// فلاشوو شات 🌉 ويدجت جسر الشاتات — يتركب بموافقة صاحب الموقع بس
(function(){var s=document.currentScript;var chat=(s&&s.dataset.chat)||'شات شريك';
var host=(s&&s.dataset.host)||location.origin;
var b=document.createElement('button');b.textContent='🌉 جسر فلاشوو شات';
b.style.cssText='position:fixed;bottom:16px;inset-inline-end:16px;z-index:99999;background:#d4a017;color:#231a00;border:0;border-radius:999px;padding:12px 16px;font-weight:900;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.3)';
b.onclick=function(){var f=document.createElement('iframe');
f.src=host+'/bridge-embed?chat='+encodeURIComponent(chat);
f.style.cssText='position:fixed;bottom:70px;inset-inline-end:16px;width:min(380px,94vw);height:min(560px,78vh);z-index:99999;border:2px solid #d4a017;border-radius:18px;background:#fff';
f.title='جسر فلاشوو شات';document.body.appendChild(f);b.remove();};
document.body.appendChild(b);})();`);
});
app.get('/bridge-embed',(req,res)=>{
  const chat=String(req.query.chat||'شات شريك').slice(0,60).replace(/[<>&"]/g,'');
  res.type('html').send(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>جسر فلاشوو شات</title><body style="font-family:system-ui;text-align:center;padding:28px">
<h2>🌉 جسر فلاشوو شات</h2><p>انت جاي من <b>${chat}</b>. كمل في غرفة جسر الشاتات
وكل واحد يفضل في شاته، والرسائل بتظهر باسم الشات المصدر.</p>
<p><a href="/" target="_blank" rel="noopener" style="background:#d4a017;color:#231a00;
padding:12px 18px;border-radius:12px;font-weight:900;text-decoration:none">افتح فلاشوو شات وادخل غرفة الجسر</a></p>
<p style="color:#666">الربط بيتم بموافقة صاحب الشات الشريك بس، والمالك يقدر يوقف أو يلغي أي ربط.</p>
</body></html>`);
});

// حائط الأصدقاء: منشورات الأصدقاء بس (والمالك للإشراف)
function canSeeWallPost(me,post){
  if(post.from.id!==me.id&&(isBlocked(me.id,post.from.id)||isBlocked(post.from.id,me.id)))return false;
  if(post.from.id===me.id||me.rank==='malik')return true;
  return areFriends(me.id,post.from.id);
}
app.post('/api/wall',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  if(!systemFeatureOn('wall',me))return res.status(403).json({error:'حائط الأصدقاء مقفولة من المالك دلوقتي'});
  db.wallPosts=db.wallPosts||[];
  const {action}=req.body||{};
  const visible=()=>db.wallPosts.filter(p=>canSeeWallPost(me,p)).slice().reverse().slice(0,50);
  if(action==='list')return res.json({posts:visible()});
  if(action==='post'){
    const text=String(req.body.text||'').trim().slice(0,500);
    const image=String(req.body.image||'');
    if(!text&&!image)return res.status(400).json({error:'اكتب منشور أو ارفع صورة'});
    if(bannedHit(text))return res.status(400).json({error:'في كلمة محظورة في المنشور'});
    if(image){const e=storyImageError(image); if(e)return res.status(400).json({error:e});}
    if(image&&imageModerationOn(me)){queueImage(me,'wall',{image,text});
      return res.json({ok:true,pending:true,pendingMessage:'🖼️ صورة المنشور اتبعتت لمراجعة المالك، هتتنشر أول ما يوافق عليها',posts:visible()});}
    const post={id:crypto.randomUUID(),from:msgFrom(me),text,image,likes:[],comments:[],ts:Date.now()};
    db.wallPosts.push(post); if(db.wallPosts.length>500)db.wallPosts=db.wallPosts.slice(-500);
    save();
    // إشعار للأصدقاء بس
    db.friends.filter(f=>f.status==='accepted'&&(f.a===me.id||f.b===me.id))
      .forEach(f=>notify(f.a===me.id?f.b:f.a,'wall',me.nick+' نشر على حائط الأصدقاء 🧱'));
    return res.json({ok:true,post,posts:visible()});
  }
  const post=db.wallPosts.find(x=>x.id===req.body.id);
  if(!post)return res.status(404).json({error:'المنشور مش موجود'});
  if(!canSeeWallPost(me,post))return res.status(403).json({error:'المنشور ده للأصدقاء بس'});
  post.likes=post.likes||[]; post.comments=post.comments||[];
  if(action==='like'){
    const i=post.likes.indexOf(me.id);
    if(i>=0)post.likes.splice(i,1);
    else{post.likes.push(me.id);
      if(post.from.id!==me.id)notify(post.from.id,'wall',me.nick+' أعجب بمنشورك على الحائط ❤️');}
    save(); return res.json({ok:true,post});
  }
  if(action==='comment'){
    const text=cleanCommentText(req,res); if(!text)return;
    const c=addComment(post,me,text); save();
    if(post.from.id!==me.id)notify(post.from.id,'wall',me.nick+' علق على منشورك 💬 '+text.slice(0,60));
    return res.json({ok:true,post,comment:c});
  }
  if(action==='deleteComment'){
    if(!deleteCommentFrom(post,me,req.body.commentId,res))return;
    save(); return res.json({ok:true,post});
  }
  if(action==='report'){
    db.reports.push({id:crypto.randomUUID(),from:me.nick,target:post.from.nick,
      reason:'منشور حائط: '+String(req.body.reason||'').slice(0,200),
      msgText:String(post.text||'').slice(0,300),resolved:false,ts:Date.now()});
    save(); return res.json({ok:true});
  }
  if(action==='delete'){
    if(post.from.id!==me.id&&RANKS[me.rank].power<80)
      return res.status(403).json({error:'ما تقدرش تحذف منشور غيرك'});
    db.wallPosts=db.wallPosts.filter(x=>x.id!==post.id); save();
    return res.json({ok:true,posts:visible()});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});

// بروفايل كامل + إعجاب
app.post('/api/profile-view',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  let u=findPerson(req.body.id||req.body.targetId,req.body.nick);
  if(!u){
    const rec=findDetectionRecord(req.body.id||req.body.targetId,req.body.nick,null);
    if(rec)u=personFromDetection(rec);
  }
  if(!u)return res.status(404).json({error:'مافيش سجل للاسم ده لسه، أول ما يدخل الشات هيظهر بروفايله هنا'});
  if(req.body.action==='like'){
    if(u.rank==='guest')return res.status(400).json({error:'الزائر ما عندوش بروفايل إعجاب، ابعتله خاص أو همس'});
    if(me.rank==='guest')return res.status(403).json({error:'الإعجاب للعضو المسجل بس'});
    if(u.id===me.id)return res.status(400).json({error:'ما ينفعش تعجب بنفسك'});
    u.likes=u.likes||[]; const i=u.likes.indexOf(me.id);
    if(i>=0)u.likes.splice(i,1);else{u.likes.push(me.id);notify(u.id,'profileLike','❤️ '+me.nick+' عمل إعجاب قلب على بروفايلك',{fromId:me.id,fromNick:me.nick});
      if(u.likes.length>=10)grantAchievement(u,'liked');}
    save();
  }
  const _selfOrMalik = me.id===u.id || me.rank==='malik';
  const friends=(!_selfOrMalik&&u.showFriends===false)?[]:db.friends.filter(f=>f.status==='accepted'&&(f.a===u.id||f.b===u.id))
    .map(f=>db.users.find(x=>x.id===(f.a===u.id?f.b:f.a))).filter(Boolean).map(publicUser);
  const gifts=(!_selfOrMalik&&u.showGifts===false)?[]:(db.giftLog||[]).filter(g=>g.to===u.nick||g.from===u.nick).slice(-50).reverse().map(g=>{const x={...g};if(!(me.rank==='malik'||g.from===me.nick||g.to===me.nick))delete x.secretMessage;return x;});
  res.json({user:{...publicUser(u),banInfo:u._banInfo||banInfoFor(u),banned:!!u.banned||!!(u._banInfo||banInfoFor(u)),voiceCard:u.voiceCard||'',voiceCardDur:u.voiceCardDur||0},likedByMe:(u.likes||[]).includes(me.id),friends,gifts,
    achievements:(u.achievements||[]).map(id=>({id,...ACHIEVEMENTS[id]})),
    badges:(u.achievements||[]).map(id=>ACHIEVEMENTS[id]).filter(Boolean),
    log:gifts.slice(0,20),stats:u.stats||{}});
});
// شريك عشوائي
const randomQueue=[]; const randomPairs=new Map(); // userId -> partnerId
function randomPartnerOf(id){return randomPairs.get(id)||null;}
app.post('/api/random',(req,res)=>{
  const me=memberOnly(req,res); if(!me)return;
  if(!systemFeatureOn('random',me))return res.status(403).json({error:'الشريك العشوائي مقفولة من المالك دلوقتي'});
  const {action}=req.body||{};
  const partnerId=randomPartnerOf(me.id);
  const partner=partnerId?db.users.find(u=>u.id===partnerId):null;
  if(action==='status')return res.json({waiting:randomQueue.includes(me.id),partner:partner?publicUser(partner):null});
  if(action==='leave'||action==='next'){
    if(partnerId){randomPairs.delete(me.id);randomPairs.delete(partnerId);
      for(const c of clients)if(c.user&&c.user.id===partnerId)send(c,{type:'random',action:'ended'});}
    const qi=randomQueue.indexOf(me.id); if(qi>=0)randomQueue.splice(qi,1);
    if(action==='leave')return res.json({ok:true,waiting:false,partner:null});
  }
  if(action==='join'||action==='next'){
    if(randomPartnerOf(me.id))return res.json({ok:true,partner:publicUser(db.users.find(u=>u.id===randomPartnerOf(me.id)))});
    const idx=randomQueue.findIndex(id=>id!==me.id&&!isBlocked(id,me.id)&&!isBlocked(me.id,id));
    if(idx>=0){const pid=randomQueue.splice(idx,1)[0];
      randomPairs.set(me.id,pid);randomPairs.set(pid,me.id);grantAchievement(me,'social');
      const p=db.users.find(u=>u.id===pid);
      for(const c of clients)if(c.user&&c.user.id===pid)send(c,{type:'random',action:'matched',partner:publicUser(me)});
      return res.json({ok:true,matched:true,partner:publicUser(p)});}
    if(!randomQueue.includes(me.id))randomQueue.push(me.id);
    return res.json({ok:true,waiting:true,partner:null});
  }
  if(action==='msg'){
    if(!partner)return res.status(400).json({error:'مافيش شريك دلوقتي، دوس ابدأ'});
    const text=String(req.body.text||'').slice(0,500);
    if(!text)return res.status(400).json({error:'اكتب رسالة'});
    if(bannedHit(text))return res.status(400).json({error:'في كلمة محظورة'});
    for(const c of clients)if(c.user&&c.user.id===partner.id)send(c,{type:'random',action:'msg',from:me.nick,text,ts:Date.now()});
    return res.json({ok:true});
  }
  if(action==='block'||action==='report'){
    if(partner){if(action==='block'&&!isBlocked(me.id,partner.id))db.blocks.push({a:me.id,b:partner.id,ts:Date.now()});
      if(action==='report')db.reports.push({id:crypto.randomUUID(),from:me.nick,target:partner.nick,reason:'شريك عشوائي: '+String(req.body.reason||'').slice(0,200),msgText:'',resolved:false,ts:Date.now()});
      randomPairs.delete(me.id);randomPairs.delete(partner.id);save();}
    return res.json({ok:true});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});
// رحب بالزوار
const WELCOMES=['نورت يا {n} ✨ أهلا بيك في فلاشوو شات','هلا وغلا يا {n} 🌹 الغرفة نورت بيك','يا مرحبا بـ {n} 🎉 عامل ايه النهارده','نورتنا يا {n} 💖 اتفضل عرفنا بنفسك','أهلا أهلا {n} 👑 دخولك عامل جو حلو'];
app.post('/api/welcome',(req,res)=>{
  const me=auth(req,res); if(!me)return;
  const recent=(db.recentJoiners||[]).slice(-30).reverse();
  if(req.body.action==='list')return res.json({recent,online:presenceFor(me)});
  if(req.body.action==='send'){
    const target=cleanNick(req.body.targetNick); if(!target)return res.status(400).json({error:'اختار زائر'});
    const room=db.rooms.find(r=>r.id===req.body.room)||db.rooms[0];
    const text=WELCOMES[Math.floor(Math.random()*WELCOMES.length)].replace('{n}','@'+target);
    const msg={id:crypto.randomUUID(),room:room.id,from:msgFrom(me),text,sticker:'',image:'',reactions:{},ts:Date.now()};
    db.messages.push(msg);save();broadcastRoom(room.id,{type:'msg',...msg});
    return res.json({ok:true,text});
  }
  res.status(400).json({error:'إجراء مش معروف'});
});
function sanitizeFormat(f){
  if(!f||typeof f!=='object')return null;
  const out={bold:!!f.bold,italic:!!f.italic,underline:!!f.underline,
    size:Math.min(20,Math.max(12,Number(f.size)||16)),
    color:/^#[0-9a-f]{6}$/i.test(f.color||'')?f.color:''};
  return (out.bold||out.italic||out.underline||out.color||out.size!==16)?out:null;
}
const radioState=new Map(); // room -> {on,index,by}
// بث صوتي WebRTC أصلي (من غير Jitsi اللي بيطلب تسجيل دخول المذيع)
const voiceRooms=new Map(); // roomId -> {roomId,title,host,chatRoom,participants:Set(nick),speakers:Set,hands:Set,ts}
function voicePublic(v){return {roomId:v.roomId,title:v.title,host:v.host,chatRoom:v.chatRoom,
  participants:[...v.participants],speakers:[...v.speakers],hands:[...v.hands],ts:v.ts,
  hearts:v.hearts||{},supporters:Object.entries(v.supporters||{}).map(([nick,gold])=>({nick,gold})).sort((a,b)=>b.gold-a.gold).slice(0,10),
  supportTotal:v.supportTotal||{}}}
function voiceList(){return [...voiceRooms.values()].map(voicePublic)}
function broadcastVoiceRooms(){broadcastAll({type:'voiceRooms',rooms:voiceList()})}
function sendVoiceState(v){for(const c of clients)if(c.user&&v.participants.has(c.user.nick))
  send(c,{type:'voiceState',room:voicePublic(v)})}
function leaveVoice(ws,quiet){
  for(const v of [...voiceRooms.values()]){
    if(!v.participants.has(ws.user.nick))continue;
    v.participants.delete(ws.user.nick);v.speakers.delete(ws.user.nick);v.hands.delete(ws.user.nick);
    if(v.host===ws.user.nick||!v.participants.size){
      voiceRooms.delete(v.roomId);
      if(!quiet)for(const c of clients)if(c.user)send(c,{type:'voiceEnded',roomId:v.roomId,by:ws.user.nick});
    }else if(!quiet)sendVoiceState(v);
  }
  if(!quiet)broadcastVoiceRooms();
}
function radioQueue(){
  const all=(db.songs||[]).map(x=>({...x,ytId:x.ytId||ytIdOf(x.url)})).filter(x=>x.ytId);
  const fresh=all.filter(x=>!x.played);
  const q=fresh.length?fresh:all;
  return q.slice().sort((a,b)=>(b.priority||0)-(a.priority||0));
}

// نسخة احتياطية للمالك
app.get('/api/backup', (req, res) => {
  const me = userByToken(req.headers['x-token'] || req.query.token || '');
  if (!me || me.rank !== 'malik') return res.status(403).json({ error: 'النسخة الاحتياطية للمالك بس' });
  res.setHeader('Content-Disposition', 'attachment; filename="flashoo-chat-backup.json"');
  res.json({ exportedAt: new Date().toISOString(), version: 'v3.10.3', db: {...db, sessions: []} });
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


// ===== v3.9.0 سجل المالك 📜 + رسالة الصراحة 💌 =====
// حدود الخصوصية ثابتة: السجل للمالك (malik) بس — حتى الأونر 100 لا.
// العام بيظهر بنصه (هو عام أصلا)، والخاص/الهمس بيانات وصفية بس (مين كلم مين وامتى)
// من غير أي محتوى، إلا رسالة خاصة أو صراحة اتبلغ عنها فبتوصل للمالك بنصها.
// رسالة الصراحة: المستقبل ما يعرفش المرسل أبدا، والمالك بس اللي يشوف مين بعت.
function sarahaInboxView(m){
  // من غير أي بيانات عن المرسل
  return { id:m.id, text:m.text, reply:m.reply||'', replyTs:m.replyTs||0,
    reported:!!m.reported, read:!!m.read, ts:m.ts };
}
function sarahaSentView(m){
  return { id:m.id, toNick:m.toNick, text:m.text, reply:m.reply||'', replyTs:m.replyTs||0,
    reported:!!m.reported, read:!!m.read, ts:m.ts };
}
const sarahaRate = new Map();
app.post('/api/saraha', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  if(!systemFeatureOn('saraha',me))return res.status(403).json({error:'رسالة الصراحة مقفولة من المالك دلوقتي'});
  db.saraha = db.saraha || []; db.sarahaBlocks = db.sarahaBlocks || [];
  const action = String(req.body.action || 'list');
  if (action === 'list') {
    const inbox = db.saraha.filter(m=>m.toId===me.id && !m.deletedByReceiver)
      .slice(-100).reverse().map(sarahaInboxView);
    const sent = db.saraha.filter(m=>m.fromId===me.id && !m.deletedBySender)
      .slice(-100).reverse().map(sarahaSentView);
    return res.json({ inbox, sent, unread: inbox.filter(m=>!m.read).length,
      acceptSaraha: me.acceptSaraha!==false,
      blockedCount: db.sarahaBlocks.filter(b=>b.receiverId===me.id).length,
      members: db.users.filter(u=>u.id!==me.id && !u.banned).map(u=>({nick:u.nick,rank:u.rank,badge:rankOf(u).badge})) });
  }
  if (action === 'send') {
    const target = db.users.find(u=>u.nick===cleanNick(req.body.toNick) || u.id===req.body.toId);
    const text = String(req.body.text || '').trim().slice(0, 500);
    if (!target) return res.status(404).json({ error: 'العضو مش موجود' });
    if (target.id === me.id) return res.status(400).json({ error: 'ما ينفعش تبعت رسالة صراحة لنفسك' });
    if (target.banned) return res.status(400).json({ error: 'العضو ده مش متاح دلوقتي' });
    if (!text) return res.status(400).json({ error: 'اكتب رسالة الصراحة الأول' });
    if (bannedHit(text)) return res.status(400).json({ error: 'في كلمة محظورة في رسالتك وما اتبعتتش' });
    if (me.mutedUntil && me.mutedUntil > Date.now()) return res.status(403).json({ error: 'انت مكتوم مؤقتا من الإدارة' });
    if (target.acceptSaraha === false)
      return res.status(403).json({ error: target.nick + ' قافل رسايل الصراحة في حسابه' });
    if (isBlocked(target.id, me.id) || db.sarahaBlocks.some(b=>b.receiverId===target.id && b.senderId===me.id))
      return res.status(403).json({ error: target.nick + ' مش بيستقبل رسايل صراحة منك دلوقتي' });
    const now = Date.now();
    const times = (sarahaRate.get(me.id)||[]).filter(t=>now-t<600000);
    if (times.length >= 5) return res.status(429).json({ error: 'هدي شوية: أقصى 5 رسايل صراحة كل 10 دقايق' });
    times.push(now); sarahaRate.set(me.id, times);
    const msg = { id: crypto.randomUUID(), fromId: me.id, fromNick: me.nick,
      toId: target.id, toNick: target.nick, text, reply:'', replyTs:0,
      reported:false, reportReason:'', read:false, deletedByReceiver:false, deletedBySender:false, ts: now };
    db.saraha.push(msg);
    if (db.saraha.length > 3000) db.saraha = db.saraha.slice(-3000);
    save();
    notify(target.id, 'saraha', '💌 وصلك رسالة صراحة جديدة من غير اسم، افتح حسابك واقراها');
    for (const c of clients) if (c.user && c.user.id === target.id)
      send(c, { type:'saraha', message: sarahaInboxView(msg) });
    return res.json({ ok:true, sent: sarahaSentView(msg),
      note:'وصلت من غير اسمك. تنبيه: المالك بس هو اللي يقدر يشوف مين بعتها لو حصل اختلاف.' });
  }
  const msg = db.saraha.find(m=>m.id===String(req.body.id||''));
  if (action === 'readAll') {
    db.saraha.forEach(m=>{ if (m.toId===me.id) m.read=true; });
    save(); return res.json({ ok:true });
  }
  if (action === 'unblockAll') {
    const before = db.sarahaBlocks.length;
    db.sarahaBlocks = db.sarahaBlocks.filter(b=>b.receiverId!==me.id);
    save(); return res.json({ ok:true, unblocked: before - db.sarahaBlocks.length });
  }
  if (!msg) return res.status(404).json({ error: 'الرسالة مش موجودة' });
  if (action === 'reply') {
    if (msg.toId !== me.id) return res.status(403).json({ error: 'الرد لصاحب الرسالة المستقبلة بس' });
    const reply = String(req.body.text || '').trim().slice(0, 500);
    if (!reply) return res.status(400).json({ error: 'اكتب الرد الأول' });
    if (bannedHit(reply)) return res.status(400).json({ error: 'في كلمة محظورة في ردك' });
    msg.reply = reply; msg.replyTs = Date.now(); msg.read = true;
    save();
    notify(msg.fromId, 'sarahaReply', '💌 ' + me.nick + ' رد على رسالة صراحتك');
    for (const c of clients) if (c.user && c.user.id === msg.fromId)
      send(c, { type:'sarahaReply', message: sarahaSentView(msg) });
    return res.json({ ok:true, message: sarahaInboxView(msg) });
  }
  if (action === 'report') {
    if (msg.toId !== me.id) return res.status(403).json({ error: 'الإبلاغ لصاحب الرسالة المستقبلة بس' });
    const reason = String(req.body.reason || '').slice(0, 300);
    msg.reported = true; msg.reportReason = reason; msg.read = true;
    db.reports = db.reports || [];
    // البلاغ في لوحة الإدارة من غير اسم المرسل: المالك بس يعرف مين من سجله
    db.reports.push({ id: crypto.randomUUID(), from: me.nick, fromId: me.id,
      target: 'رسالة صراحة مجهولة 💌', targetId: '', reason: 'صراحة: ' + reason,
      scope: 'saraha', sarahaId: msg.id, msgId: msg.id,
      msgText: msg.text.slice(0, 300), resolved: false, ts: Date.now() });
    save();
    return res.json({ ok:true, note:'وصل بلاغك للمالك بنص الرسالة، واسم اللي بعتها هيظهر للمالك بس' });
  }
  if (action === 'block') {
    if (msg.toId !== me.id) return res.status(403).json({ error: 'الحظر لصاحب الرسالة المستقبلة بس' });
    if (!db.sarahaBlocks.some(b=>b.receiverId===me.id && b.senderId===msg.fromId))
      db.sarahaBlocks.push({ receiverId: me.id, senderId: msg.fromId, ts: Date.now() });
    msg.read = true; save();
    return res.json({ ok:true, note:'اتحظر اللي بعتها من رسايل الصراحة ليك، من غير ما تعرف هو مين' });
  }
  if (action === 'delete') {
    if (msg.toId === me.id) msg.deletedByReceiver = true;
    else if (msg.fromId === me.id) msg.deletedBySender = true;
    else return res.status(403).json({ error: 'دي مش رسالتك' });
    save(); return res.json({ ok:true });
  }
  return res.status(400).json({ error: 'إجراء مش معروف' });
});

// سجل المالك: مين كلم مين ومين شتم مين وقاله ايه، عشان يتصرف من غير ما يظلم حد
app.post('/api/owner-log', (req, res) => {
  const me = auth(req, res); if (!me) return;
  if (me.rank !== 'malik') return res.status(403).json({ error: 'سجل المالك للمالك بس 👑' });
  const action = String(req.body.action || 'list');
  if (action === 'deleteMsg') {
    const msg = (db.messages||[]).find(m=>m.id===String(req.body.msgId||''));
    if (!msg) return res.status(404).json({ error: 'الرسالة مش موجودة' });
    db.messages = db.messages.filter(m=>m.id!==msg.id);
    modLog(me, 'deleteMsg', (msg.from?.nick||'') + ' من سجل المالك');
    save(); broadcastRoom(msg.room, { type:'msgDelete', msgId: msg.id, room: msg.room });
    return res.json({ ok:true });
  }
  if (action === 'resolveReport') {
    const r = (db.reports||[]).find(x=>x.id===String(req.body.id||''));
    if (r) { r.resolved = true; save(); }
    return res.json({ ok:true });
  }
  const q = String(req.body.q || '').trim().toLowerCase();
  const userQ = String(req.body.user || '').trim().toLowerCase();
  const roomQ = String(req.body.room || '').trim();
  const kind = String(req.body.kind || 'all');
  const fromTs = Number(req.body.fromTs) || 0;
  const toTs = Number(req.body.toTs) || 0;
  const limit = Math.min(300, Math.max(10, Number(req.body.limit) || 150));
  const roomName = id => (db.rooms.find(r=>r.id===id)||{}).name || id || '';
  const entries = [];
  if (kind==='all' || kind==='public') {
    for (const m of (db.messages||[])) {
      const text = String(m.text || '');
      const toNick = (m.quote && m.quote.nick) ||
        ((text.match(/@([^\s@]{1,30})/)||[])[1] || '');
      entries.push({ kind:'public', id:m.id, ts:m.ts||0, room:roomName(m.room),
        fromNick:(m.from&&m.from.nick)||'', fromId:(m.from&&m.from.id)||'', toNick,
        text: text || (m.sticker ? '😊 ملصق: '+String(m.sticker).slice(0,80) : m.image ? '🖼️ صورة' : m.audio ? '🎙️ مقطع صوتي' : '') });
    }
  }
  if (kind==='all' || kind==='private') {
    // بيانات وصفية بس: مين كلم مين وامتى ونوعها، من غير أي محتوى خاص
    for (const p of (db.privates||[])) {
      entries.push({ kind: p.type==='whisper' ? 'whisper' : 'private', id:p.id, ts:p.ts||0,
        room: roomName(p.room), fromNick:(p.from&&p.from.nick)||'', fromId:p.fromId||'',
        toNick:p.to||'', toId:p.toId||'', text:'', metaOnly:true });
    }
  }
  if (kind==='all' || kind==='reports') {
    for (const r of (db.reports||[])) {
      entries.push({ kind:'report', id:r.id, ts:r.ts||0, room:r.room||'',
        fromNick:r.from||'', fromId:r.fromId||'', toNick:r.target||'', toId:r.targetId||'',
        text:r.msgText||'', reason:r.reason||'', scope:r.scope||'public',
        sarahaId:r.sarahaId||'', resolved:!!r.resolved });
    }
  }
  if (kind==='all' || kind==='saraha') {
    for (const m of (db.saraha||[])) {
      entries.push({ kind:'saraha', id:m.id, ts:m.ts||0, room:'',
        fromNick:m.fromNick||'', fromId:m.fromId||'', toNick:m.toNick||'', toId:m.toId||'',
        text:m.text||'', reply:m.reply||'', reported:!!m.reported, reason:m.reportReason||'' });
    }
  }
  if (kind==='all' || kind==='mod') {
    for (const l of (db.modLog||[])) {
      entries.push({ kind:'mod', id:l.id, ts:l.ts||0, room:'', fromNick:l.actor||'', fromId:'',
        toNick:'', text:adminActionLabel(l.action) + adminLogDetail(l.detail) });
    }
  }
  const filtered = entries.filter(e=>{
    if (fromTs && e.ts < fromTs) return false;
    if (toTs && e.ts > toTs) return false;
    if (roomQ && e.room !== roomQ) return false;
    if (userQ && !(e.fromNick.toLowerCase().includes(userQ) || (e.toNick||'').toLowerCase().includes(userQ))) return false;
    if (q && !((e.text||'').toLowerCase().includes(q) || (e.reason||'').toLowerCase().includes(q) ||
                e.fromNick.toLowerCase().includes(q) || (e.toNick||'').toLowerCase().includes(q))) return false;
    return true;
  }).sort((a,b)=>b.ts-a.ts);
  return res.json({ entries: filtered.slice(0, limit), total: filtered.length,
    rooms: db.rooms.map(r=>r.name),
    counts: { public:(db.messages||[]).length, private:(db.privates||[]).length,
      reports:(db.reports||[]).length, reportsOpen:(db.reports||[]).filter(r=>!r.resolved).length,
      saraha:(db.saraha||[]).length, sarahaReported:(db.saraha||[]).filter(m=>m.reported).length } });
});

// لوحة الإدارة
app.post('/api/admin', async (req, res) => {
  const me = auth(req, res); if (!me) return;
  const myPower = RANKS[me.rank].power;
  if (myPower < 80) return res.status(403).json({ error: 'دي صلاحية إدارة بس' });
  const { action, targetId, value } = req.body || {};
  const modReason=String(req.body.reason||'').trim().slice(0,160);
  const modMinutes=Math.min(43200,Math.max(0,Math.floor(Number(value)||0)));
  // v3.10.65 المعرف صارم: كتم زائر Ahmed ما يكتمش العضو Ahmed والعكس
  const _targetMatches=targetId?[]:db.users.filter(u=>u.nick===cleanNick(req.body.targetNick));
  const target = targetId ? db.users.find(u => u.id === targetId)
                 : (_targetMatches.length===1?_targetMatches[0]:null);
  const targetAmbiguous=!targetId&&_targetMatches.length>1;

  if (action === 'list') {
    return res.json({
      users: db.users.filter(u=>canModerate(me,u)).map(u => ({ ...publicUser(u), banned: u.banned, muted: u.mutedUntil > Date.now(),
        ...(me.rank === 'malik' ? {
          ip: u.ip || 'غير معروف', detectedCountryCode: u.countryCode || '',
          detectedCountryName: countryNameAr(u.countryCode) || 'غير معروف', detectedFlag: flagEmoji(u.countryCode),
          displayCountryCode: validCountryCode(u.displayCountryCode), hideCountry: !!u.hideCountry,
          device: u.device || 'غير معروف', lastSeen: u.lastSeen || u.created, email: u.email || '',
        } : {}) })),
      reports: db.reports.slice(-100).reverse().map(r=>{const t=db.users.find(u=>u.id===r.targetId)||guests.get(r.targetId);const out={...r,targetRank:r.targetRank||(t&&t.rank)||'',targetKind:r.targetKind||(t&&t.rank==='guest'?'guest':'member')};return (me.rank!=='malik'&&(r.sarahaId||r.scope==='private'||r.scope==='whisper'))?{...out,msgText:'',snapshot:null,msgHidden:true}:out}),
      bannedWords: db.bannedWords,
      modLog: db.modLog.slice(-50).reverse(),
      settings: ownerSettings(), detectionAccess: canDetection(me),
      detectionSettings: canDetection(me)?detectionSettings():null,
      stats: me.rank==='malik'?adminStats():null,
      aiStatus: aiStatus(), imageSettings: imageSettings(),
      imageQueue: me.rank==='malik'?(db.imageQueue||[]).filter(x=>x.status==='pending').slice().reverse().slice(0,100)
        .map(x=>({id:x.id,kind:x.kind,kindLabel:IMAGE_KIND_LABEL[x.kind]||x.kind,nick:x.nick,userId:x.userId,image:x.image,
          kb:imageDataInfo(x.image).kb||0,text:(x.payload&&x.payload.text)||'',ts:x.ts})):[] ,
      dhikrSettings: dhikrSettings(), seoSettings: me.rank==='malik'?seoSettings():null, entranceSettings: entranceSettings(), funSettings: funSettings(), perksSettings: perksSettings(), nameStyleSettings: nameStyleSettings(), profileBgSettings: profileBgSettings(), quizSettings: quizSettings(), quizBoard: quizBoardTop(10), quizBankSize: QUIZ_BANK.length,
      rooms: publicRooms(),
      onlineGuests: [...guests.values()].filter(g=>[...clients].some(c=>c.user&&c.user.id===g.id))
        .map(g=>({id:g.id,nick:g.nick,rank:'guest',muted:(g.mutedUntil||0)>Date.now(),
          ...(me.rank==='malik'?{ip:g.ip||'غير معروف'}:{})})),
      thiefSettings:thiefSettings(), thiefLog:(db.thiefLog||[]).slice(-50).reverse(), forcedIgnores:(db.forcedIgnores||[]).filter(x=>x.active!==false).slice().reverse(),
      normalIgnores:(db.blocks||[]).map(x=>{const a=db.users.find(u=>u.id===x.a),b=db.users.find(u=>u.id===x.b);
        return (a&&b&&(me.rank==='malik'||(RANKS[a.rank].power<myPower&&RANKS[b.rank].power<myPower)))
          ?{aId:a.id,aNick:a.nick,bId:b.id,bNick:b.nick,ts:x.ts||0}:null;}).filter(Boolean).reverse(), bannedUsers: db.users.filter(u=>u.banned&&canModerate(me,u)).map(u=>({id:u.id,nick:u.nick,rank:u.rank,vpn:!!u.vpnBan})),
      guestBans: db.guestBans||[],
      vpnSettings: {...vpnSettings(),dalouaaBound:!!vpnSettings().dalouaaUserId,dalouaaNick:(db.users.find(u=>u.id===vpnSettings().dalouaaUserId)||{}).nick||''}, flagSettings: flagSettings(), security: securityAdminView(me), bridges: me.rank==='malik'?bridgeAdminView():[],
      vpnBans: me.rank==='malik'?(db.vpnBans||[]).filter(b=>b.active!==false).slice().reverse().slice(0,100):[],
      vpnLog: me.rank==='malik'?(db.vpnLog||[]).slice().reverse().slice(0,100):[],
      system: me.rank==='malik'?systemAdminView():me.rank==='owner'?systemAdminView(true):null,
    });
  }

  if (action === 'systemFeature') {
    if (me.rank!=='malik') return res.status(403).json({error:'أوامر النظام للمالك بس 👑'});
    const out=setSystemFeature(req.body.feature,!!req.body.enabled);
    if(!out)return res.status(400).json({error:'ميزة مش معروفة'});
    modLog(me,'systemFeature',out.label+' '+(out.enabled?'اشتغلت':'اتقفلت'));save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,feature:out,system:systemAdminView()});
  }
  if (action === 'systemCatalogAdd') {
    const kind=String(req.body.kind||'');
    if(!CATALOG_KINDS.includes(kind))return res.status(400).json({error:'نوع كتالوج غلط'});
    if(!canAddCatalog(me,kind))return res.status(403).json({error:(kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')?'إضافة الاستيكرات والفيسات المتحركة وقفشات السينما للمالك والأونر 100 بس 👑':'أوامر النظام للمالك بس 👑'});
    if(customCatalog(kind).length>=500)return res.status(400).json({error:'وصلت لحد العناصر المخصصة في الكتالوج ده'});
    const made=cleanCatalogItem(kind,req.body.item||{});
    if(made.error)return res.status(400).json({error:made.error});
    systemSettings().catalogs[kind].push(made.item);
    modLog(me,'systemCatalogAdd',kind+' · '+made.item.name);save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    const safeItem=kind==='animatedFaces'?safeAnimatedFace(made.item):kind==='cinemaStickers'?safeCinemaSticker(made.item):kind==='uploadedStickers'?safeUploadedSticker(made.item):{...made.item};if(safeItem.audio)safeItem.audio='/api/efehat/'+safeItem.id+'/audio';return res.json({ok:true,item:safeItem,system:systemAdminView(me.rank!=='malik')});
  }
  if (action === 'systemCatalogAddMany') {
    const kind=String(req.body.kind||'');
    if(kind!=='uploadedStickers')return res.status(400).json({error:'الرفع الجماعي للاستيكرات المرفوعة بس 📱'});
    if(!canAddCatalog(me,kind))return res.status(403).json({error:'رفع الاستيكرات للمالك والأونر 100 بس 👑'});
    const rawItems=Array.isArray(req.body.items)?req.body.items:[];
    if(!rawItems.length||rawItems.length>20)return res.status(400).json({error:'اختار من صورة واحدة لحد 20 صورة في المرة 📱'});
    if(customCatalog(kind).length+rawItems.length>500)return res.status(400).json({error:'وصلت لحد الاستيكرات المرفوعة، احذف شوية الأول'});
    const madeItems=[];
    for(const raw of rawItems){
      const made=cleanCatalogItem(kind,{...(raw||{}),subcat:req.body.subcat||(raw||{}).subcat});
      if(made.error)return res.status(400).json({error:made.error});
      if(madeItems.some(x=>x.id===made.item.id))return res.status(400).json({error:'فيه معرف مكرر في الصور المختارة، غيّر اسم صورة وحاول تاني'});
      madeItems.push(made.item);
    }
    systemSettings().catalogs[kind].push(...madeItems);
    modLog(me,'systemCatalogAddMany',kind+' · '+madeItems.length+' استيكر');save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,count:madeItems.length,items:madeItems.map(safeUploadedSticker),system:systemAdminView(me.rank!=='malik')});
  }
  if (action === 'systemCatalogEdit') {
    const kind=String(req.body.kind||''),id=String(req.body.id||'');
    if(!['efehat','comics','animatedFaces','cinemaStickers','uploadedStickers'].includes(kind)||!id)return res.status(400).json({error:'اختار إفيه أو كومكس أو فيس متحرك أو قفشة سينما أو استيكر مرفوع للتعديل'});
    if(!canEditDeleteCatalog(me,kind))return res.status(403).json({error:'تعديل الإفيهات والكومكس والفيسات المتحركة وقفشات السينما والاستيكرات المرفوعة للمالك والأونر 100 بس 👑'});
    const current=kind==='efehat'?efehatById(id):kind==='comics'?comicById(id):kind==='cinemaStickers'?cinemaStickerById(id):kind==='uploadedStickers'?uploadedStickerById(id):animatedFaceById(id);
    if(!current)return res.status(404).json({error:kind==='efehat'?'الإفيه مش موجود':kind==='comics'?'الكومكس مش موجود':kind==='cinemaStickers'?'قفشة السينما مش موجودة':kind==='uploadedStickers'?'الاستيكر المرفوع مش موجود':'الفيس المتحرك مش موجود'});
    // الصوت المرفوع الأصلي مش ظاهر في الكتالوج العام كـ base64، هاته من التخزين عشان ما يضيعش في التعديل
    const stored=customCatalog(kind).find(x=>x.id===id);
    const baseForEdit=stored?{...current,...stored,...(catalogEdit(kind,id)||{}),id,custom:true}:current;
    const made=cleanCatalogEdit(kind,baseForEdit,req.body.item||{});
    if(made.error)return res.status(400).json({error:made.error});
    systemSettings().edits[kind][id]=made.item;
    modLog(me,'systemCatalogEdit',kind+' · '+id+' · '+made.item.name);save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    const safeItem=kind==='animatedFaces'?safeAnimatedFace(made.item):kind==='cinemaStickers'?safeCinemaSticker(made.item):kind==='uploadedStickers'?safeUploadedSticker(made.item):{...made.item};if(safeItem.audio)safeItem.audio='/api/efehat/'+safeItem.id+'/audio';
    return res.json({ok:true,item:safeItem,system:systemAdminView(me.rank!=='malik')});
  }
  if (action === 'systemCatalogDelete') {
    const kind=String(req.body.kind||''),id=String(req.body.id||'');
    if(!CATALOG_KINDS.includes(kind)||!id)return res.status(400).json({error:'اختار عنصر للحذف'});
    if(!canEditDeleteCatalog(me,kind))return res.status(403).json({error:(kind==='efehat'||kind==='comics'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')?'حذف الإفيهات والكومكس والفيسات المتحركة وقفشات السينما والاستيكرات المرفوعة للمالك والأونر 100 بس 👑':'أوامر النظام للمالك بس 👑'});
    if(req.body.confirm!==true)return res.status(400).json({error:'الحذف محتاج تأكيد'});
    if(kind==='comics'&&!comicById(id))return res.status(404).json({error:'الكومكس مش موجود أو اتحذف قبل كده'});
    const y=systemSettings();const before=y.catalogs[kind].length;
    const deletedCustom=y.catalogs[kind].find(x=>x.id===id);
    if(deletedCustom&&(kind==='efehat'||kind==='comics'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')){
      const snapshot=applyCatalogEdit(kind,{...deletedCustom});
      y.deletedItems[kind]=y.deletedItems[kind].filter(x=>x.id!==id);y.deletedItems[kind].push(snapshot);
    }
    y.catalogs[kind]=y.catalogs[kind].filter(x=>x.id!==id);
    if(!y.removed[kind].includes(id))y.removed[kind].push(id);
    y.disabled[kind]=y.disabled[kind].filter(x=>x!==id);
    if(kind==='stickers'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')db.users.forEach(u=>{u.favStickers=(u.favStickers||[]).filter(x=>x!==id);
      u.recentStickers=(u.recentStickers||[]).filter(x=>x!==id);});
    modLog(me,'systemCatalogDelete',kind+' · '+id);save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,deleted:id,comicsVersion:kind==='comics'?comicsVersion():undefined,system:systemAdminView(me.rank!=='malik')});
  }
  if (action === 'systemCatalogToggle') {
    if (me.rank!=='malik') return res.status(403).json({error:'أوامر النظام للمالك بس 👑'});
    const kind=String(req.body.kind||''),id=String(req.body.id||'');
    if(!CATALOG_KINDS.includes(kind)||!id)return res.status(400).json({error:'اختار عنصر'});
    const y=systemSettings();
    if(req.body.enabled)y.disabled[kind]=y.disabled[kind].filter(x=>x!==id);
    else if(!y.disabled[kind].includes(id))y.disabled[kind].push(id);
    modLog(me,'systemCatalogToggle',kind+' · '+id+' '+(req.body.enabled?'اشتغل':'اتعطل'));save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,system:systemAdminView()});
  }
  if (action === 'systemCatalogRestore') {
    const kind=String(req.body.kind||''),id=String(req.body.id||'');
    if(!CATALOG_KINDS.includes(kind)||!id)return res.status(400).json({error:'اختار عنصر للاسترجاع'});
    if(!canEditDeleteCatalog(me,kind))return res.status(403).json({error:(kind==='efehat'||kind==='comics'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers')?'استرجاع الإفيهات والكومكس والفيسات المتحركة وقفشات السينما والاستيكرات المرفوعة للمالك والأونر 100 بس 👑':'أوامر النظام للمالك بس 👑'});
    const y=systemSettings();
    if(kind==='efehat'||kind==='comics'||kind==='animatedFaces'||kind==='cinemaStickers'||kind==='uploadedStickers'){
      const idx=y.deletedItems[kind].findIndex(x=>x.id===id);
      if(idx>=0){const item=y.deletedItems[kind][idx];y.deletedItems[kind].splice(idx,1);
        if(!y.catalogs[kind].some(x=>x.id===id))y.catalogs[kind].push(item);}
    }
    y.removed[kind]=y.removed[kind].filter(x=>x!==id);
    y.disabled[kind]=y.disabled[kind].filter(x=>x!==id);
    modLog(me,'systemCatalogRestore',kind+' · '+id);save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,system:systemAdminView(me.rank!=='malik')});
  }
  if (action === 'systemCatalogPrice') {
    if (me.rank!=='malik') return res.status(403).json({error:'أوامر النظام للمالك بس 👑'});
    const kind=String(req.body.kind||''),id=String(req.body.id||'');
    const price=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.price)||0)));
    if(!CATALOG_KINDS.includes(kind)||!id)return res.status(400).json({error:'اختار عنصر وسعر'});
    const custom=customCatalog(kind).find(x=>x.id===id);
    if(custom){if(kind==='shop'){delete custom.gems;custom.gold=price;}else custom.price=price;}
    else if(kind==='gifts'){if(!giftById(id))return res.status(404).json({error:'الهدية مش موجودة'});
      funSettings().giftPrices[id]=price;}
    else if(kind==='neon'){if(!neonById(id))return res.status(404).json({error:'اللون مش موجود'});
      const ns=nameStyleSettings();ns.neonPrices[id]=price;
      ns.neonFree=price===0?[...new Set([...ns.neonFree,id])]:ns.neonFree.filter(x=>x!==id);}
    else if(kind==='backgrounds'){if(!profileBgById(id))return res.status(404).json({error:'الخلفية مش موجودة'});
      const b=profileBgSettings();b.prices[id]=price;
      b.free=price===0?[...new Set([...b.free,id])]:b.free.filter(x=>x!==id);}
    else if(kind==='shop'){if(!shopItems().some(x=>x.id===id))return res.status(404).json({error:'منتج المتجر مش موجود'});
      systemSettings().prices.shop[id]={gold:price,gems:undefined};}
    else return res.status(400).json({error:'العنصر ده مالوش سعر'});
    modLog(me,'systemCatalogPrice',kind+' · '+id+' · '+price);save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,system:systemAdminView()});
  }
  if (String(action||'').startsWith('bridge')) {
    return bridgeAdminAction(me,req,res);
  }
  if (String(action||'').startsWith('security')||String(action||'').startsWith('banType')) {
    return securityAdminAction(me,req,res);
  }

  if (action === 'banDetection') {
    if (!canDetection(me)) return res.status(403).json({ error: '🚫 الحظر والكشف مش متاح لرتبتك، المالك يقدر يفتحه من إعدادات الكشف' });
    const q=req.body.q||'';
    const det=searchDetection(q,req.body.kind,req.body.limit);
    return res.json({bans:allBansView(q),detection:det.rows,detectionTotal:det.total,
      banTypes:securityStore().banTypes,scopeLabels:SECURITY_SCOPE_LABEL,
      note:'رقم IMEI أو IM بتاع الجهاز مش بيصل من المتصفح ولا من تطبيق الويب عادة، فبيظهر «غير متاح» وبنستخدم بصمة جهاز مهشرة بدل ما نخترع رقم. الدولة والمنطقة والمدينة بيظهروا بس لو وصلوا فعلا من الاستضافة أو GeoIP.'});
  }
  if (action === 'detection') {
    if (!canDetection(me)) return res.status(403).json({ error: '🔎 كشف الإدارة مش متاح لرتبتك، المالك يقدر يفتحه من إعدادات الكشف' });
    return res.json(searchDetection(req.body.q, req.body.kind, req.body.limit));
  }
  if (action === 'thiefSettings') {
    if (!isMalik(me)) return res.status(403).json({ error: '🎭 إعدادات بوت الحرامي للمالك بس' });
    const t=db.settings.thief=db.settings.thief||{};
    for(const k of ['enabled','min','max','fee','success','shieldPrice','shieldHours','cooldownSec'])
      if(req.body[k]!==undefined)t[k]=k==='enabled'?!!req.body[k]:Number(req.body[k]);
    const out=thiefSettings();
    modLog(me,'thiefSettings',JSON.stringify(out));save();
    return res.json({ok:true,thiefSettings:out});
  }
  if (action === 'normalIgnoreRemove') {
    // v3.10.69 الإدارة تفك تجاهل عادي قديم عالق بين عضوين
    if (myPower < 80) return res.status(403).json({ error: '🚫 فك التجاهل العادي من الإدارة للإدارة والمالك بس' });
    const a=db.users.find(u=>u.id===String(req.body.aId||''));
    const b=db.users.find(u=>u.id===String(req.body.bId||''));
    if(!a||!b)return res.status(404).json({error:'العضوين مش موجودين'});
    if(me.rank!=='malik'&&(RANKS[a.rank].power>=myPower||RANKS[b.rank].power>=myPower))
      return res.status(403).json({error:'ما تقدرش تفك تجاهل رتبة زيك أو أعلى منك'});
    const before=db.blocks.length;
    db.blocks=db.blocks.filter(x=>!(x.a===a.id&&x.b===b.id));
    if(db.blocks.length===before)return res.status(404).json({error:'مافيش تجاهل عادي بينهم أصلا'});
    modLog(me,'normalIgnoreRemove',a.nick+' كان متجاهل '+b.nick+' والإدارة فكت التجاهل العادي');
    notify(a.id,'forcedIgnore','✅ الإدارة فكت تجاهلك العادي عن '+b.nick);
    notify(b.id,'forcedIgnore','✅ الإدارة فكت التجاهل العادي اللي كان عليك من '+a.nick);
    save(); sendIgnoreUpdate(a.id); sendIgnoreUpdate(b.id); broadcastPresence();
    return res.json({ok:true,aNick:a.nick,bNick:b.nick});
  }
  if (action === 'forcedIgnoreAdd' || action === 'forcedIgnoreRemove') {
    if (myPower < 80) return res.status(403).json({ error: '🔒 التجاهل الإجباري للإدارة والمالك بس' });
    db.forcedIgnores=db.forcedIgnores||[];
    if(action==='forcedIgnoreRemove'){
      const item=db.forcedIgnores.find(x=>x.id===String(value||req.body.id||'')&&x.active!==false);
      if(!item)return res.status(404).json({error:'التجاهل الإجباري ده مش موجود أو اتفك'});
      item.active=false;item.removedBy=me.nick;item.removedById=me.id;item.removedAt=Date.now();
      modLog(me,'forcedIgnoreRemove',item.aNick+' ↔ '+item.bNick+' · كان من '+item.by);
      for(const uid of [item.aId,item.bId]){
        notify(uid,'forcedIgnore','🔓 الإدارة فكت التجاهل الإجباري بينك وبين '+(uid===item.aId?item.bNick:item.aNick));
        for(const c of clients)if(c.user&&c.user.id===uid)
          send(c,{type:'ignoreUpdate',forcedIgnoreIds:forcedIgnoreIdsFor(uid),
            blockedIds:db.blocks.filter(x=>x.a===uid).map(x=>x.b)});
      }
      save();broadcastPresence();
      return res.json({ok:true,item,forcedIgnores:db.forcedIgnores.filter(x=>x.active!==false)});
    }
    const a=db.users.find(u=>u.id===String(req.body.aId||targetId||''))
      ||db.users.find(u=>u.nick===cleanNick(req.body.aNick||req.body.targetNick));
    const b=db.users.find(u=>u.id===String(req.body.bId||req.body.secondId||''))
      ||db.users.find(u=>u.nick===cleanNick(req.body.bNick||req.body.secondNick));
    if(!a||!b)return res.status(404).json({error:'اختار عضوين مسجلين للتجاهل الإجباري'});
    if(a.id===b.id)return res.status(400).json({error:'اختار عضوين مختلفين'});
    if(a.rank==='malik'||b.rank==='malik')
      return res.status(403).json({error:'المالك محمي ومش بيتحط في تجاهل إجباري 👑'});
    if(me.rank!=='malik'&&(RANKS[a.rank].power>=myPower||RANKS[b.rank].power>=myPower))
      return res.status(403).json({error:'ما تقدرش تفرض تجاهل على رتبة زيك أو أعلى منك'});
    if(forcedIgnoreBetween(a.id,b.id))
      return res.status(400).json({error:'في تجاهل إجباري شغال بينهم بالفعل'});
    const item={id:crypto.randomUUID(),aId:a.id,aNick:a.nick,bId:b.id,bNick:b.nick,
      by:me.nick,byId:me.id,ts:Date.now(),reason:String(req.body.reason||'قرار إدارة').slice(0,160),active:true};
    db.forcedIgnores.push(item);
    db.friends=db.friends.filter(f=>!((f.a===a.id&&f.b===b.id)||(f.a===b.id&&f.b===a.id)));
    db.talkRequests=(db.talkRequests||[]).filter(t=>t.state!=='pending'
      ||!((t.fromId===a.id&&t.toId===b.id)||(t.fromId===b.id&&t.toId===a.id)));
    modLog(me,'forcedIgnoreAdd',a.nick+' ↔ '+b.nick+' · '+item.reason);
    for(const [uid,other] of [[a.id,b.nick],[b.id,a.nick]]){
      notify(uid,'forcedIgnore','🔒 الإدارة فرضت تجاهل إجباري بينك وبين '+other+'، فكه من الإدارة بس');
      for(const c of clients)if(c.user&&c.user.id===uid)
        send(c,{type:'ignoreUpdate',forcedIgnoreIds:forcedIgnoreIdsFor(uid),
          blockedIds:db.blocks.filter(x=>x.a===uid).map(x=>x.b)});
    }
    save();broadcastPresence();
    return res.json({ok:true,item,forcedIgnores:db.forcedIgnores.filter(x=>x.active!==false)});
  }
  if (action === 'detectionOne') {
    if (!canDetection(me)) return res.status(403).json({ error: '🔎 كشف الإدارة مش متاح لرتبتك، المالك يقدر يفتحه من إعدادات الكشف' });
    let person=findPerson(targetId,req.body.targetNick);
    let rec=findDetectionRecord(targetId,req.body.targetNick,person);
    if(!person&&rec)person=personFromDetection(rec);
    if(!person&&!rec)return res.status(404).json({error:'مافيش سجل كشف للاسم ده لسه، أول ما يدخل الشات هيتبنى سجله هنا'});
    const _detectRank=(person&&person.rank)||(rec&&rec.rank)||'';
    const _detectId=(person&&person.id)||(rec&&(rec.userId||rec.id))||'';
    if(!canModerate(me,{id:_detectId,rank:_detectRank}))
      return res.status(403).json({error:'الكشف متاح بس على رتبة أقل منك، ومش على نفسك أو المالك'});
    const onlineIds=detectionOnlineIds();
    let row=rec?detectionView(rec,onlineIds):null;
    if(!row){ // سجل لسه ما اتبنى: اعرض اللي السيرفر عارفه فعلا بدل ما الكشف يختفي
      row={id:'',kind:person.rank==='guest'?'guest':'member',userId:person.rank==='guest'?'':person.id,
        nick:person.nick,rank:person.rank,rankDisplay:rankDisplay(person),banned:!!person.banned,
        accountDeleted:false,online:personOnline(person.id),
        names:[{nick:person.nick,first:person.created||person.lastSeen||Date.now(),last:person.lastSeen||Date.now(),count:1}],namesCount:1,
        linkedNames:[],devices:[{ip:person.ip||'',countryCode:person.countryCode||'',
          countryName:countryNameAr(person.countryCode)||'غير متاح',flag:flagEmoji(person.countryCode),
          countrySource:person.countryCode?'ترويسة الاستضافة':'غير متاح',
          device:person.device||'غير معروف',browser:'غير معروف',os:'غير معروف',deviceType:'غير معروف',
          region:person.region||'',city:person.city||'',fingerprint:person.fingerprint||'',imei:'غير متاح',timezone:'غير متاح',language:'غير متاح',first:person.lastSeen||0,last:person.lastSeen||0,count:1}],
        events:[],entries:1,logouts:0,firstSeen:person.created||person.lastSeen||0,
        lastSeen:person.lastSeen||0,lastEntry:person.lastSeen||0,lastLogout:0,lastDisconnect:0,seeded:true};
    }
    return res.json({row,person:{...publicUser(person),banInfo:(row&&row.banInfo)||person._banInfo||banInfoFor(person),banned:!!((row&&row.banned)||person.banned),online:row?row.online:personOnline(person.id)},
      note:'الأسماء المرتبطة معناها نفس بصمة الجهاز والشبكة تقريبا، ومش إثبات قاطع إنها نفس الشخص.'});
  }
  if (action === 'setDetectionSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات كشف الإدارة للمالك بس 👑'});
    const d=detectionSettings();
    if(req.body.enabled!==undefined)d.enabled=!!req.body.enabled;
    if(req.body.geoIp!==undefined)d.geoIp=!!req.body.geoIp;
    if([80,90,99,100,1000].includes(Number(req.body.minPower)))d.minPower=Number(req.body.minPower);
    if(req.body.retentionDays!==undefined)
      d.retentionDays=Math.min(730,Math.max(30,Math.floor(Number(req.body.retentionDays)||180)));
    modLog(me,'setDetectionSettings',JSON.stringify(d)); pruneDetection(); save();
    return res.json({ok:true,detectionSettings:d});
  }
  if (action === 'deleteDetection') {
    if (me.rank!=='malik') return res.status(403).json({error:'حذف سجل كشف للمالك بس 👑'});
    const before=(db.detection||[]).length;
    db.detection=(db.detection||[]).filter(r=>r.id!==String(value||''));
    modLog(me,'deleteDetection',String(value||'')); save();
    return res.json({ok:true,deleted:before-db.detection.length});
  }
  if (action === 'setImageSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات الصور للمالك بس 👑'});
    const im=imageSettings();
    if(req.body.maxKb!==undefined){
      const v=Math.floor(Number(req.body.maxKb));
      if(!(v>=50&&v<=10240))return res.status(400).json({error:'حد حجم الصورة من 50 كيلوبايت لحد 10240 كيلوبايت (10 ميجا)'});
      im.maxKb=v;
    }
    if(req.body.moderation!==undefined)im.moderation=!!req.body.moderation;
    modLog(me,'setImageSettings',JSON.stringify(im)); save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,imageSettings:im});
  }
  if (action === 'reviewImage') {
    if (me.rank!=='malik') return res.status(403).json({error:'مراجعة الصور للمالك بس 👑'});
    const item=(db.imageQueue||[]).find(x=>x.id===String(value||'')&&x.status==='pending');
    if(!item)return res.status(404).json({error:'الصورة دي مش في طابور المراجعة، يمكن اتراجعت خلاص'});
    const decision=String(req.body.decision||'');
    if(decision==='approve'){
      const err=publishQueuedImage(item);
      if(err)return res.status(400).json({error:err});
      item.status='approved';
      if(!['avatar','cover','profileBgCustom'].includes(item.kind))
        notify(item.userId,'imageReview','✅ المالك وافق على صورتك واتنشرت');
    }else if(decision==='reject'){
      item.status='rejected';
      notify(item.userId,'imageReview','🖼️ المالك رفض صورتك ('+(IMAGE_KIND_LABEL[item.kind]||item.kind)+')، جرب صورة تانية');
    }else return res.status(400).json({error:'قرار مراجعة غلط'});
    item.reviewedAt=Date.now(); item.reviewedBy=me.nick;
    modLog(me,'reviewImage:'+decision,item.nick+' · '+(IMAGE_KIND_LABEL[item.kind]||item.kind));
    save(); broadcastPresence();
    return res.json({ok:true,decision,id:item.id});
  }
  if (action === 'setMemberImage') {
    if (me.rank!=='malik') return res.status(403).json({error:'إجراءات صورة العضو للمالك بس 👑'});
    if(!target)return res.status(404).json({error:'العضو مش موجود'});
    if(!canModerate(me,target))return res.status(403).json({error:'ما تقدرش تتصرف مع رتبة زيك أو أعلى منك'});
    const kind=String(req.body.kind||'');
    if(!['avatar','cover','profileBgCustom'].includes(kind))return res.status(400).json({error:'اختار صورة شخصية أو غلاف أو خلفية بروفايل'});
    const a=String(req.body.image||'');
    if(a){const e=imageError(a,kind==='avatar'?'الصورة الشخصية':'صورة الغلاف والخلفية');
      if(e)return res.status(400).json({error:e});}
    if(kind==='avatar')target.avatar=a;else setUnifiedProfileImage(target,a);
    notify(target.id,'imageReview',a?'👑 المالك غير '+(kind==='avatar'?'صورتك الشخصية':'صورة الغلاف والخلفية')
      :'👑 المالك شال '+(kind==='avatar'?'صورتك الشخصية':'صورة الغلاف والخلفية'));
    modLog(me,a?'setMemberImage':'removeMemberImage',target.nick+' · '+kind);
    save(); broadcastPresence();
    return res.json({ok:true,user:publicUser(target)});
  }
  if (action === 'setMemberCountry') {
    if (me.rank!=='malik') return res.status(403).json({error:'تغيير دولة العضو للمالك بس 👑'});
    if(!target)return res.status(404).json({error:'العضو مش موجود'});
    if(!canModerate(me,target))return res.status(403).json({error:'ما تقدرش تتصرف مع رتبة زيك أو أعلى منك'});
    if(req.body.displayCountryCode!==undefined&&!setDisplayCountry(target,req.body.displayCountryCode))
      return res.status(400).json({error:'🌍 اختار دولة صح من القائمة'});
    if(req.body.hideCountry!==undefined)target.hideCountry=!!req.body.hideCountry;
    const dc=displayCountryOf(target);
    notify(target.id,'country',target.hideCountry?'👑 المالك أخفى دولتك وعلمك من الشات':'👑 المالك ظبط دولتك الظاهرة: '+(dc.flag?dc.flag+' ':'')+(dc.name||'تلقائي من الاتصال'));
    modLog(me,'setMemberCountry',target.nick+' · '+(target.hideCountry?'مخفية':(dc.name||'تلقائي')));
    save(); broadcastPresence();
    return res.json({ok:true,user:publicUser(target)});
  }

  if (action === 'setAccountThemeDefault') {
    if (me.rank!=='malik') return res.status(403).json({error:'الثيم الافتراضي للمالك بس 👑'});
    const theme=validAccountTheme(req.body.theme);
    if(!theme)return res.status(400).json({error:'اختار ثيم صح 🎨'});
    ownerSettings().accountThemeDefault=theme;
    modLog(me,'setAccountThemeDefault',theme);save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,accountThemeDefault:theme});
  }
  if (action === 'setSite') {
    if (me.rank!=='malik') return res.status(403).json({error:'اسم وشعار الموقع للمالك بس 👑'});
    const st=ownerSettings();
    const name=String(req.body.name||'').trim().slice(0,40);
    if(name)st.site.name=name;
    if(req.body.logo!==undefined)st.site.logo=String(req.body.logo||'💬').trim().slice(0,8)||'💬';
    if(/^#[0-9a-f]{6}$/i.test(String(req.body.color||'')))st.site.color=String(req.body.color);
    if(req.body.tagline!==undefined)st.site.tagline=String(req.body.tagline||'').slice(0,100);
    modLog(me,'setSite',st.site.name+' '+st.site.color);save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,site:st.site});
  }
  if (action === 'setMaintenance') {
    if (me.rank!=='malik') return res.status(403).json({error:'وضع الصيانة للمالك بس 👑'});
    const st=ownerSettings();
    st.maintenance.enabled=!!req.body.enabled;
    if(req.body.message!==undefined)st.maintenance.message=String(req.body.message||'').trim().slice(0,300)||st.maintenance.message;
    modLog(me,'setMaintenance',st.maintenance.enabled?'on: '+st.maintenance.message:'off');save();
    broadcastAll({type:'settings',settings:publicSettings()});
    if(st.maintenance.enabled)for(const c of [...clients])
      if(c.user&&c.user.rank!=='malik')send(c,{type:'kicked',reason:'🛠️ '+st.maintenance.message});
    return res.json({ok:true,maintenance:st.maintenance});
  }
  if (action === 'emergency') {
    if (me.rank!=='malik') return res.status(403).json({error:'أزرار الطوارئ للمالك بس 👑'});
    if(value==='clearAllMessages'){
      const count=(db.messages||[]).length; db.messages=[]; db.pinned={};
      for(const r of db.rooms)broadcastRoom(r.id,{type:'clearRoom',room:r.id,text:'👑 المالك مسح رسائل كل الغرف'});
      modLog(me,'emergencyClearAll',count+' رسالة');save();
      return res.json({ok:true,cleared:count});
    }
    if(value==='clearBans'){
      let count=0; db.users.forEach(u=>{if(u.banned){u.banned=false;count++}u.securityBannedUntil=0});
      securityStore().bans.forEach(b=>{if(b.active!==false){b.active=false;count++}});
      count+=(db.guestBans||[]).length; db.guestBans=[];
      modLog(me,'emergencyClearBans',count+' حظر اتفك');save();broadcastPresence();
      return res.json({ok:true,unbanned:count});
    }
    if(value==='lockdown'){
      const st=ownerSettings(); st.maintenance.enabled=true;
      st.maintenance.message=String(req.body.message||st.maintenance.message).slice(0,300);
      st.allowGuests=false; st.allowRegistration=false;
      modLog(me,'emergencyLockdown',st.maintenance.message);save();
      broadcastAll({type:'settings',settings:publicSettings()});
      for(const c of [...clients])if(c.user&&c.user.rank!=='malik')
        send(c,{type:'kicked',reason:'🛠️ '+st.maintenance.message});
      return res.json({ok:true,settings:publicSettings()});
    }
    if(value==='unlockAll'){
      const st=ownerSettings(); st.maintenance.enabled=false; st.allowGuests=true; st.allowRegistration=true;
      modLog(me,'emergencyUnlockAll','');save();
      broadcastAll({type:'settings',settings:publicSettings()});
      return res.json({ok:true,settings:publicSettings()});
    }
    return res.status(400).json({error:'أمر طوارئ مش معروف'});
  }
  if (action === 'setPerksSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'مميزات العضوية للمالك بس 👑'});
    const p=perksSettings();
    if(req.body.enabled!==undefined)p.enabled=!!req.body.enabled;
    if(req.body.priceGold!==undefined)p.priceGold=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.priceGold)||0)));
    if(req.body.priceGems!==undefined)p.priceGems=Math.min(100000,Math.max(0,Math.floor(Number(req.body.priceGems)||0)));
    if(req.body.durationDays!==undefined)p.durationDays=Math.min(3650,Math.max(1,Math.floor(Number(req.body.durationDays)||30)));
    if(req.body.quizBonusPct!==undefined)p.quizBonusPct=Math.min(500,Math.max(0,Math.floor(Number(req.body.quizBonusPct)||0)));
    if(req.body.dailyBoostGold!==undefined)p.dailyBoostGold=Math.min(100000,Math.max(0,Math.floor(Number(req.body.dailyBoostGold)||0)));
    if(req.body.items&&typeof req.body.items==='object')
      for(const k of Object.keys(p.items))if(req.body.items[k]!==undefined)p.items[k]=!!req.body.items[k];
    modLog(me,'setPerksSettings',JSON.stringify(p));save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,perksSettings:p});
  }
  if (action === 'setEntranceSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'تأثيرات الدخول الملكية للمالك بس 👑'});
    const en=entranceSettings();
    if(req.body.enabled!==undefined)en.enabled=!!req.body.enabled;
    if(req.body.sound!==undefined)en.sound=!!req.body.sound;
    if(req.body.hologram!==undefined)en.hologram=!!req.body.hologram;
    if(req.body.volume!==undefined)en.volume=Math.min(100,Math.max(0,Math.floor(Number(req.body.volume)||0)));
    if(req.body.cooldownSec!==undefined)en.cooldownSec=Math.min(3600,Math.max(0,Math.floor(Number(req.body.cooldownSec)||0)));
    if(req.body.prices&&typeof req.body.prices==='object')
      for(const k of ENTRANCE_STYLES)if(req.body.prices[k]!==undefined){
        en.prices[k]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.prices[k])||0)));
        if(en.access[k])en.access[k].price=en.prices[k];}
    if(req.body.access&&typeof req.body.access==='object')
      for(const k of ENTRANCE_STYLES){const a=req.body.access[k];if(!a||typeof a!=='object')continue;
        if(a.enabled!==undefined)en.access[k].enabled=!!a.enabled;
        if(['free','price','vip','rank'].includes(a.mode))en.access[k].mode=a.mode;
        if(a.price!==undefined)en.access[k].price=Math.min(1000000,Math.max(0,Math.floor(Number(a.price)||0)));
        if(a.minPower!==undefined)en.access[k].minPower=Math.min(100,Math.max(0,Math.floor(Number(a.minPower)||0)));
        en.prices[k]=en.access[k].mode==='price'?en.access[k].price:0;}
    modLog(me,'setEntranceSettings',JSON.stringify(en));save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,entranceSettings:en});
  }
  if (action === 'setFunSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات المرح والأسعار للمالك بس 👑'});
    const f=funSettings();
    for(const k of ['battles','reactions','voiceCard','dailyTitles','radioPoints','roast','art','summary','exchange','secretGifts','groupGifts','soundboard','efehat','comics','liveSupport','liveHearts','giftHologram','giftHologramSound'])
      if(req.body[k]!==undefined)f[k]=!!req.body[k];
    for(const k of ['invisiblePriceGold','battlePoints','radioRequestPoints','radioListenPoints','exchangePointsPerGold','exchangePointsPerGem','exchangeDailyCap','soundboardCooldownSec','soundboardPriceGold','efehatCooldownSec','efehatPriceGold','comicsCooldownSec','comicsPriceGold','liveHeartCooldownSec','giftHologramCooldownSec'])
      if(req.body[k]!==undefined)f[k]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body[k])||0)));
    if(req.body.groupGiftMultiplier!==undefined)f.groupGiftMultiplier=Math.min(100,Math.max(1,Number(req.body.groupGiftMultiplier)||3));
    if(req.body.giftPrices&&typeof req.body.giftPrices==='object')
      for(const k of Object.keys(req.body.giftPrices))if(giftById(k))
        f.giftPrices[k]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.giftPrices[k])||0)));
    if(req.body.liveSupportPrices&&typeof req.body.liveSupportPrices==='object')
      for(const k of Object.keys(req.body.liveSupportPrices))if(LIVE_SUPPORT_GIFTS[k])
        f.liveSupportPrices[k]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.liveSupportPrices[k])||0)));
    modLog(me,'setFunSettings',JSON.stringify(f));save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,funSettings:f});
  }
  if (action === 'setNameStyleSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'تشكيل النيم للمالك بس 👑'});
    const ns=nameStyleSettings();
    for(const k of ['enabled','freeForVip','allowFonts','allowGradient','allowGlow','allowBold','allowDecorations','neonEnabled','neonAllowAnimated'])
      if(req.body[k]!==undefined)ns[k]=!!req.body[k];
    if(Array.isArray(req.body.neonFree))ns.neonFree=[...new Set(req.body.neonFree.filter(id=>neonById(id)))];
    if(req.body.neonPrices&&typeof req.body.neonPrices==='object')
      for(const id of Object.keys(req.body.neonPrices))if(neonById(id))
        ns.neonPrices[id]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.neonPrices[id])||0)));
    if(req.body.priceGold!==undefined)ns.priceGold=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.priceGold)||0)));
    if(req.body.priceGems!==undefined)ns.priceGems=Math.min(100000,Math.max(0,Math.floor(Number(req.body.priceGems)||0)));
    modLog(me,'setNameStyleSettings',JSON.stringify(ns));save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,nameStyleSettings:ns});
  }

  if (action === 'setProfileBgSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'خلفيات البروفايل للمالك بس 👑'});
    const bs=profileBgSettings();
    for(const k of ['enabled','uploadEnabled','uploadFreeForVip'])
      if(req.body[k]!==undefined)bs[k]=!!req.body[k];
    if(req.body.uploadPriceGold!==undefined)
      bs.uploadPriceGold=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.uploadPriceGold)||0)));
    if(Array.isArray(req.body.free))bs.free=[...new Set(req.body.free.filter(id=>profileBgById(id)))];
    if(Array.isArray(req.body.disabled))bs.disabled=[...new Set(req.body.disabled.filter(id=>profileBgById(id)))];
    if(req.body.prices&&typeof req.body.prices==='object')
      for(const id of Object.keys(req.body.prices))if(profileBgById(id))
        bs.prices[id]=Math.min(1000000,Math.max(0,Math.floor(Number(req.body.prices[id])||0)));
    modLog(me,'setProfileBgSettings',JSON.stringify(bs));save();
    broadcastAll({type:'settings',settings:publicSettings()});broadcastPresence();
    return res.json({ok:true,profileBgSettings:bs});
  }
  if (action === 'announce') {
    if (me.rank !== 'malik' && me.rank !== 'owner') return res.status(403).json({ error: 'الإعلان للمالك والأونر بس' });
    db.announcement = String(value || '').slice(0, 300);
    if(db.announcement.trim()){
      db.newsPosts=db.newsPosts||[];
      const post={id:crypto.randomUUID(),from:msgFrom(me),text:db.announcement,
        image:'',video:'',ytId:'',reactions:{},comments:[],ts:Date.now()};
      db.newsPosts.push(post); if(db.newsPosts.length>200)db.newsPosts=db.newsPosts.slice(-200);
      broadcastAll({type:'news',post});
    }
    save();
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
    if (me.rank !== 'malik' && me.rank !== 'owner') return res.status(403).json({ error: 'حذف الغرف للمالك والأونر بس' });
    if (db.rooms.length <= 1) return res.status(400).json({ error: 'لازم تفضل غرفة واحدة على الأقل' });
    db.rooms = db.rooms.filter(r => r.id !== value); save();
    broadcastAll({ type: 'rooms', rooms: publicRooms() });
    return res.json({ ok: true });
  }
  if (action === 'setRoomTopic') {
    if (myPower < 90) return res.status(403).json({ error: 'دي للادمن فأعلى' });
    const room = db.rooms.find(r => r.id === value);
    if (!room) return res.status(404).json({ error: 'الغرفة مش موجودة' });
    room.topic = String(req.body.topic || '').slice(0, 200); save();
    broadcastAll({ type: 'rooms', rooms: publicRooms() });
    return res.json({ ok: true });
  }
  if (action === 'resolveReport' || action === 'reopenReport') {
    const r = db.reports.find(x => x.id === value);
    if(!r)return res.status(404).json({error:'البلاغ مش موجود'});
    r.resolved = action==='resolveReport'; r.resolvedBy=me.nick; r.resolvedAt=Date.now();
    modLog(me,'resolveReport',r.target+' · '+(r.resolved?'اتعالج':'اتفتح تاني')); save();
    for(const c of clients)if(c.user&&RANKS[c.user.rank]&&RANKS[c.user.rank].power>=80)
      send(c,{type:'reportAlert',reportId:r.id,reportsOpen:(db.reports||[]).filter(x=>!x.resolved).length});
    return res.json({ ok: true, reportsOpen:(db.reports||[]).filter(x=>!x.resolved).length });
  }
  if (action === 'deleteReportedMessage') {
    const r=db.reports.find(x=>x.id===value);
    if(!r||!r.msgId)return res.status(404).json({error:'البلاغ مالوش رسالة عامة محفوظة'});
    if(r.scope==='private'||r.scope==='whisper')return res.status(403).json({error:'رسالة الخاص المبلّغ عنها ما بتتحذفش من البلاغ'});
    const msg=db.messages.find(x=>x.id===r.msgId);
    if(!msg)return res.status(404).json({error:'الرسالة اتحذفت قبل كده'});
    const author={id:(msg.from&&msg.from.id)||r.targetId,rank:(msg.from&&msg.from.rank)||r.targetRank};
    if(!canModerate(me,author))return res.status(403).json({error:'ما تقدرش تحذف رسالة رتبة زيك أو أعلى'});
    db.messages=db.messages.filter(x=>x.id!==msg.id); r.messageDeleted=true; r.messageDeletedBy=me.nick;
    modLog(me,'deleteMsg',(msg.from&&msg.from.nick||r.target)+' من بلاغ'); save();
    broadcastRoom(msg.room,{type:'msgDelete',msgId:msg.id,room:msg.room});
    return res.json({ok:true});
  }
  if (action === 'setRoomTheme' || action === 'setSlowMode') {
    if (me.rank!=='malik'&&me.rank!=='owner') return res.status(403).json({error:'ثيم الغرفة والوضع البطيء للمالك والأونر بس'});
    const room=db.rooms.find(r=>r.id===value); if(!room)return res.status(404).json({error:'الغرفة مش موجودة'});
    if(action==='setRoomTheme')room.theme=['default','night','rose','ocean','gold','forest'].includes(req.body.theme)?req.body.theme:'default';
    else room.slowMode=Math.min(60,Math.max(0,Number(req.body.seconds)||0));
    modLog(me,action,room.name);save();broadcastAll({type:'rooms',rooms:publicRooms()});
    return res.json({ok:true,rooms:publicRooms()});
  }

  if (action === 'setSeoSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات محركات البحث للمالك بس 👑'});
    const seo=seoSettings();
    if(req.body.googleVerification!==undefined)seo.googleVerification=String(req.body.googleVerification||'').trim();
    if(req.body.bingVerification!==undefined)seo.bingVerification=String(req.body.bingVerification||'').trim();
    if(req.body.rotateIndexNowKey)seo.indexNowKey=crypto.randomBytes(16).toString('hex');
    const clean=seoSettings();
    modLog(me,'setSeoSettings','جوجل '+(clean.googleVerification?'محطوط':'فاضي')+' · بينج '+(clean.bingVerification?'محطوط':'فاضي'));
    save();
    return res.json({ok:true,seoSettings:clean});
  }
  if (action === 'indexNowPing') {
    if (me.rank!=='malik') return res.status(403).json({error:'تنبيه محركات البحث للمالك بس 👑'});
    const seo=seoSettings(), origin=siteOrigin(req);
    let host=''; try{host=new URL(origin).host}catch(e){}
    if(!host)return res.status(400).json({error:'عنوان الموقع مش معروف'});
    try{
      const r=await fetch('https://api.indexnow.org/indexnow',{method:'POST',
        headers:{'Content-Type':'application/json; charset=utf-8'},
        body:JSON.stringify({host,key:seo.indexNowKey,
          keyLocation:origin+'/'+seo.indexNowKey+'.txt',
          urlList:Object.keys(SEO_PAGES).map(p=>origin+(p==='/'?'/':p))}),
        signal:AbortSignal.timeout(10000)});
      modLog(me,'indexNowPing','IndexNow رد '+r.status); save();
      return res.json({ok:r.status>=200&&r.status<300,status:r.status});
    }catch(e){ return res.json({ok:false,error:'ما وصلناش لخدمة IndexNow دلوقتي'}); }
  }
  if (action === 'setDhikrSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'شريط الذكر الذهبي للمالك بس 👑'});
    const d=dhikrSettings();
    if(req.body.enabled!==undefined)d.enabled=!!req.body.enabled;
    if(req.body.intervalMin!==undefined)d.intervalMin=Number(req.body.intervalMin);
    if(req.body.durationSec!==undefined)d.durationSec=Number(req.body.durationSec);
    if(req.body.prayerEnabled!==undefined)d.prayerEnabled=!!req.body.prayerEnabled;
    if(req.body.prayerDurationSec!==undefined)d.prayerDurationSec=Number(req.body.prayerDurationSec);
    if(req.body.defaultCity!==undefined)d.defaultCity=String(req.body.defaultCity||'').trim().slice(0,60);
    if(req.body.defaultCountryCode!==undefined)d.defaultCountryCode=validCountryCode(req.body.defaultCountryCode);
    if(req.body.defaultTimezone!==undefined)d.defaultTimezone=validTimezone(req.body.defaultTimezone);
    if(Array.isArray(req.body.items)){
      const items=cleanDhikrItems(req.body.items);
      if(!items||!items.length)return res.status(400).json({error:'لازم يفضل ذكر أو دعاء واحد على الأقل في الشريط'});
      d.items=items;
    }
    if(req.body.addText!==undefined){
      const text=String(req.body.addText||'').replace(/\s+/g,' ').trim().slice(0,240);
      if(!text)return res.status(400).json({error:'اكتب الذكر أو الدعاء الأول'});
      if(d.items.some(x=>x.text===text))return res.status(400).json({error:'الذكر ده موجود في الشريط أصلًا'});
      if(d.items.length>=100)return res.status(400).json({error:'وصلت لحد 100 ذكر ودعاء في الشريط'});
      d.items.push({id:'dhikr-'+crypto.randomUUID().slice(0,12),text});
    }
    if(req.body.deleteId!==undefined){
      const id=String(req.body.deleteId||'');
      if(!d.items.some(x=>x.id===id))return res.status(404).json({error:'الذكر ده مش موجود في الشريط'});
      if(d.items.length<=1)return res.status(400).json({error:'لازم يفضل ذكر أو دعاء واحد على الأقل، أو اقفل الشريط من التفعيل'});
      d.items=d.items.filter(x=>x.id!==id);
    }
    const clean=dhikrSettings();
    modLog(me,'setDhikrSettings',(clean.enabled?'شغال':'مقفل')+' · كل '+clean.intervalMin+' دقيقة · يظهر '+clean.durationSec+' ثانية · '+clean.items.length+' ذكر · تنبيه الصلاة '+(clean.prayerEnabled?'شغال':'مقفل')+' · الافتراضي '+clean.defaultCity+' '+clean.defaultCountryCode);
    save(); broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,dhikrSettings:clean});
  }
  if (action === 'setWelcomeVideo') {
    if (me.rank!=='malik') return res.status(403).json({error:'فيديو الترحيب للمالك بس'});
    db.settings=db.settings||{};
    const id=ytIdOf(req.body.id)||ytIdOf(req.body.url||'');
    const enabled=!!req.body.enabled;
    if(enabled&&!/^[\w-]{6,20}$/.test(id))return res.status(400).json({error:'حط رابط يوتيوب صح لفيديو الترحيب'});
    db.settings.welcomeVideo={enabled,id,title:String(req.body.title||'').slice(0,120),
      text:String(req.body.text||'أهلا بيكم في فلاشوو شات').slice(0,200),everyEntry:!!req.body.everyEntry};
    modLog(me,'setWelcomeVideo',db.settings.welcomeVideo.title||id);save();
    broadcastAll({type:'welcomeVideo',welcomeVideo:db.settings.welcomeVideo});
    return res.json({ok:true,welcomeVideo:db.settings.welcomeVideo});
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
  if (action === 'setBoardGameSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'جوائز لودو وإكس أو للمالك بس'});
    const bg=boardPrizeSettings();
    for(const k of ['xoGold','ludoGold','xoComputerGold','ludoComputerGold'])
      if(req.body[k]!==undefined)bg[k]=Math.min(100000,Math.max(0,Math.floor(Number(req.body[k])||0)));
    modLog(me,'setBoardGameSettings',JSON.stringify(bg));save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,boardGames:bg});
  }
  if (action === 'setDiceUploadSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات النرد والرفع للمالك بس'});
    const st=ownerSettings();
    if(req.body.diceEnabled!==undefined)st.diceGame.enabled=!!req.body.diceEnabled;
    for(const k of ['minBet','maxBet','cooldownSec','payoutMultiplier','pointsWin'])
      if(req.body[k]!==undefined)st.diceGame[k]=Number(req.body[k]);
    if(req.body.uploadsEnabled!==undefined)st.uploads.enabled=!!req.body.uploadsEnabled;
    if(req.body.uploadMaxKb!==undefined)st.uploads.maxKb=Number(req.body.uploadMaxKb);
    if(req.body.uploadMaxFiles!==undefined)st.uploads.maxFiles=Number(req.body.uploadMaxFiles);
    ownerSettings();modLog(me,'setDiceUploadSettings',JSON.stringify({diceGame:st.diceGame,uploads:st.uploads}));save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,diceGame:st.diceGame,uploads:st.uploads});
  }
  if (action === 'setAiSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات ذكاء ميلو للمالك بس'});
    const ai=aiSettings();
    if (req.body.enabled!==undefined) ai.enabled=!!req.body.enabled;
    if (req.body.instructions!==undefined) ai.instructions=String(req.body.instructions||'').slice(0,500);
    modLog(me,'setAiSettings',ai.enabled?'on':'off'); save();
    return res.json({ok:true,aiStatus:aiStatus()});
  }
  if (action === 'setQuizSettings') {
    if (me.rank!=='malik' && me.rank!=='owner') return res.status(403).json({error:'إعدادات المسابقات للمالك والأونر بس'});
    const q=quizSettings();
    if (req.body.enabled!==undefined) q.enabled=!!req.body.enabled;
    if (req.body.auto!==undefined) q.auto=!!req.body.auto;
    if (req.body.intervalSec!==undefined) q.intervalSec=Math.min(3600,Math.max(10,Number(req.body.intervalSec)||45));
    if (req.body.questionSec!==undefined) q.questionSec=Math.min(120,Math.max(10,Number(req.body.questionSec)||30));
    if (req.body.gold!==undefined) q.gold=Math.min(100000,Math.max(0,Math.floor(Number(req.body.gold)||0)));
    if (req.body.gems!==undefined) q.gems=Math.min(1000,Math.max(0,Math.floor(Number(req.body.gems)||0)));
    if (req.body.points!==undefined) q.points=Math.min(10000,Math.max(0,Math.floor(Number(req.body.points)||0)));
    if (['الكل','عامة','دين','رياضة','جغرافيا','فن'].includes(req.body.category)) q.category=req.body.category;
    if (['الكل','سهل','متوسط','صعب'].includes(req.body.difficulty)) q.difficulty=req.body.difficulty;
    modLog(me,'setQuizSettings',JSON.stringify(q)); save(); broadcastQuizState();
    return res.json({ok:true,quizSettings:q});
  }
  if (action === 'quizControl') {
    if (myPower<80) return res.status(403).json({error:'التحكم في المسابقات للإدارة بس'});
    if (value==='start') startContest(me.nick);
    else if (value==='stop') stopContest(me.nick);
    else if (value==='next') { stopContest(me.nick); setTimeout(()=>startContest(me.nick),600); }
    return res.json({ok:true});
  }
  if (action === 'setVpnSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات حظر VPN للمالك بس 👑'});
    const v=vpnSettings();
    if(req.body.enabled!==undefined)v.enabled=!!req.body.enabled;
    if(req.body.blockHosting!==undefined)v.blockHosting=!!req.body.blockHosting;
    let exemptChanged=false;
    if(req.body.dalouaaExempt!==undefined&&v.dalouaaExempt!==!!req.body.dalouaaExempt){
      v.dalouaaExempt=!!req.body.dalouaaExempt;exemptChanged=true;
    }
    if(req.body.resetDalouaaBinding===true){v.dalouaaUserId='';exemptChanged=true;}
    modLog(me,exemptChanged?'vpnExemptToggle':'setVpnSettings',
      'حظر VPN '+(v.enabled?'شغال':'مقفل')+' · استثناء ددلع '+(v.dalouaaExempt?'شغال':'مقفل')
      +(req.body.resetDalouaaBinding===true?' · اتفك ربط العضوية':'')); save();
    if(exemptChanged&&!v.dalouaaExempt&&v.dalouaaUserId)
      kickUser(v.dalouaaUserId,'المالك قفل استثناء VPN لعضوية ددلع، سجل دخول من غير VPN');
    return res.json({ok:true,vpnSettings:{...v,dalouaaBound:!!v.dalouaaUserId}});
  }
  if (action === 'setFlagSettings') {
    if (me.rank!=='malik') return res.status(403).json({error:'إعدادات علم الدولة للمالك بس 👑'});
    const f=flagSettings();
    if(req.body.public!==undefined)f.public=!!req.body.public;
    if(req.body.list!==undefined)f.list=!!req.body.list;
    modLog(me,'setFlagSettings','عام:'+(f.public?'ظاهر':'مخفي')+' قائمة:'+(f.list?'ظاهر':'مخفي')); save();
    broadcastAll({type:'settings',settings:publicSettings()}); broadcastPresence();
    return res.json({ok:true,flagSettings:f});
  }
  if (action === 'vpnUnban') {
    if (me.rank!=='malik') return res.status(403).json({error:'فك حظر VPN للمالك بس 👑'});
    const ban=(db.vpnBans||[]).find(b=>b.id===String(value||''));
    if(!ban)return res.status(404).json({error:'حظر VPN ده مش موجود'});
    const _un=unbanAllLayers(me,unbanIdentityFromBanId(ban.id));
    modLog(me,'unban',_un.nick+' · اتفكت '+_un.total+' طبقة حظر');
    save(); moderationNotice(me,_un.nick,'unban',0,'');
    if(_un.user){notify(_un.user.id,'ban','✅ '+me.nick+' فك حظرك، أهلا بيك تاني');broadcastBanStatus(_un.user);}else broadcastPresence();
    return res.json({ok:true,targetNick:_un.nick,cleared:_un.cleared});
  }
  if (action === 'setSettings') {
    if (me.rank!=='malik' && me.rank!=='owner') return res.status(403).json({error:'دي للمالك والأونر بس'});
    const st=ownerSettings(); aiSettings(); quizSettings(); db.quizBoard=db.quizBoard||{}; db.miloMemory=db.miloMemory||{}; st.welcomeVideo=Object.assign({enabled:false,id:'',title:'',text:'أهلا بيكم في فلاشوو شات',everyEntry:false},st.welcomeVideo||{});
    const ownerOnly=['allowRegistration','antiSpam','features'];
    if(me.rank!=='malik'&&ownerOnly.some(k=>req.body[k]!==undefined))
      return res.status(403).json({error:'التسجيل ومكافحة الإزعاج ومفاتيح الميزات للمالك بس 👑'});
    if (req.body.allowGuests!==undefined) st.allowGuests=!!req.body.allowGuests;
    if (req.body.miloEnabled!==undefined) st.miloEnabled=!!req.body.miloEnabled;
    if (req.body.allowRegistration!==undefined) st.allowRegistration=!!req.body.allowRegistration;
    if (req.body.antiSpam&&typeof req.body.antiSpam==='object'){
      const a=req.body.antiSpam;
      if(a.enabled!==undefined)st.antiSpam.enabled=!!a.enabled;
      if(a.maxPer5s!==undefined)st.antiSpam.maxPer5s=Math.min(30,Math.max(1,Number(a.maxPer5s)||6));
      if(a.slowSec!==undefined)st.antiSpam.slowSec=Math.min(120,Math.max(0,Number(a.slowSec)||0));
      if(a.blockDuplicates!==undefined)st.antiSpam.blockDuplicates=!!a.blockDuplicates;
      if(a.blockLinks!==undefined)st.antiSpam.blockLinks=!!a.blockLinks;
    }
    if (req.body.features&&typeof req.body.features==='object')
      for(const k of ['live','calls','games','shop','tiktok','tiktokLive','facebookLive','instagramLive','youtubeSocial','ludo','xo'])
        if(req.body.features[k]!==undefined)st.features[k]=!!req.body.features[k];
    modLog(me,'setSettings',JSON.stringify({allowGuests:st.allowGuests,allowRegistration:st.allowRegistration,miloEnabled:st.miloEnabled,accountThemeDefault:st.accountThemeDefault,accountThemes:ACCOUNT_THEMES,antiSpam:st.antiSpam,features:st.features})); save();
    broadcastAll({type:'settings',settings:publicSettings()});
    return res.json({ok:true,settings:st});
  }
  if (action === 'unbanAll' || action === 'unbanGuest') {
    // v3.10.68 فك حظر موحّد من الحظر والكشف/البروفايل: كل الطبقات مرة واحدة
    if (myPower < 80) return res.status(403).json({error:'فك الحظر للإدارة بس'});
    const identity=unbanIdentityFromBanId(value||req.body.banId)||
      {userId:req.body.targetId||'',nick:cleanNick(req.body.targetNick)||String(value||''),
       ip:req.body.ip||'',fingerprint:req.body.fingerprint||''};
    const _tu=identity.userId?db.users.find(u=>u.id===identity.userId):null;
    if(_tu&&!canModerate(me,_tu))return res.status(403).json({error:'ما تقدرش تفك حظر رتبة زيك أو أعلى منك'});
    if(!identity.userId&&!identity.nick&&!identity.ip)
      return res.status(404).json({error:'المحظور ده مش موجود'});
    const _un=unbanAllLayers(me,identity);
    modLog(me,'unban',_un.nick+' · اتفكت '+_un.total+' طبقة حظر (أمني '+_un.cleared.security+' · VPN '+_un.cleared.vpn+' · زائر '+_un.cleared.guest+' · حساب '+_un.cleared.account+')');
    save(); moderationNotice(me,_un.nick,'unban',0,modReason);
    if(_un.user){notify(_un.user.id,'ban','✅ '+me.nick+' فك حظرك، أهلا بيك تاني');broadcastBanStatus(_un.user);}
    else broadcastPresence();
    return res.json({ok:true,targetNick:_un.nick,targetId:_un.user?_un.user.id:'',
      targetKind:_un.user?'member':'guest',cleared:_un.cleared,banned:false});
  }
  // إجراءات على زائر متصل (كتم/طرد/حظر بالاسم والآي بي)
  const _guestMatches=!target&&!targetId?[...guests.values()].filter(g=>g.nick===cleanNick(req.body.targetNick)):[];
  const guestTarget = !target ? (targetId ? guests.get(targetId)
    : (_guestMatches.length===1?_guestMatches[0]:null)) : null;
  if(targetAmbiguous&&['mute','unmute','kick','ban','unban','setRank','grantGold','grantGems','setLevel','renameMember','forceLogout','deleteMember'].includes(action))
    return res.status(409).json({error:'في أكتر من عضوية بنفس الاسم، اختار العضو من القائمة عشان الإجراء يروح للمعرف الصح'});
  if (guestTarget && ['mute','unmute','kick','ban'].includes(action)) {
    if(!canModerate(me,guestTarget))return res.status(403).json({error:'ما تقدرش تتصرف مع رتبة زيك أو أعلى منك'});
    const mins=action==='mute'?(modMinutes||10):modMinutes;
    if (action==='mute') guestTarget.mutedUntil=Date.now()+mins*60000;
    if (action==='unmute') unmuteAllLayers(guestTarget);
    if (action==='ban'){ db.guestBans=db.guestBans||[];
      guestTarget.banned=true;guestTarget.banReason=modReason||'حظر بقرار الإدارة';
      guestTarget.banExpires=mins?Date.now()+mins*60000:0;guestTarget.banBy=me.nick;
      db.guestBans.push({id:crypto.randomUUID(),nick:guestTarget.nick,ip:guestTarget.ip||'',by:me.nick,
        reason:guestTarget.banReason,expires:guestTarget.banExpires,ts:Date.now()});
      revokeAllSessions(guestTarget.id);
      const bt=banTypeForTrigger('manual');
      if(bt)createSecurityBan(me,bt,guestTarget,{ip:guestTarget.ip,fingerprint:guestTarget.fingerprint,countryCode:guestTarget.countryCode,region:guestTarget.region},
        {evidence:['حظر يدوي من الإدارة'],reason:guestTarget.banReason,durationMin:mins,scopes:['account','ip','device']});
    }
    modLog(me,action+'Guest',guestTarget.nick+(mins?' '+mins+' دقيقة':'')+(modReason?' · '+modReason:'')); save();
    moderationNotice(me,guestTarget.nick,action,mins,modReason);
    if(action==='kick')kickUser(guestTarget.id,'اتطردت من الشات'+(modReason?' · '+modReason:''));
    if(action==='ban')kickUser(guestTarget.id,'لقد تم حظرك',banPayload(guestTarget,guestTarget.banReason,mins,me.nick));
    if(['mute','unmute'].includes(action))broadcastBanStatus(guestTarget);else broadcastPresence();
    return res.json({ok:true,targetNick:guestTarget.nick,targetId:guestTarget.id,targetKind:'guest',muted:(guestTarget.mutedUntil||0)>Date.now(),banned:!!guestTarget.banned,ban:action==='ban'?banPayload(guestTarget,guestTarget.banReason,mins,me.nick):undefined});
  }
  if (!target) return res.status(404).json({ error: 'العضو مش موجود' });
  if (target.rank === 'malik') return res.status(403).json({ error: 'المالك محمي ومحدش يقدر يمسه' });
  if (!canModerate(me,target)) return res.status(403).json({ error: 'ما تقدرش تتصرف مع نفسك أو رتبة زيك أو أعلى منك' });

  if (action === 'setRank') {
    if (!RANKS[value] || value === 'malik' || value === 'guest') return res.status(400).json({ error: 'رتبة غلط' });
    if (value === 'owner' && me.rank !== 'malik') return res.status(403).json({ error: 'رتبة اونر 100 المالك بس اللي يمنحها' });
    if (RANKS[value].power >= myPower) return res.status(403).json({ error: 'ما تقدرش ترقي حد لرتبتك أو أعلى' });
    target.rank = value;
    notify(target.id,'rank','⬆️ رتبتك بقت '+RANKS[value].label+(RANKS[value].rankNo?' · رتبة '+RANKS[value].rankNo:''));
  } else if (action === 'mute') {
    target.mutedUntil = Date.now() + (modMinutes || 10) * 60000;
    notify(target.id,'mute','🔇 '+me.nick+' كتمك لمدة '+modDurationLabel(modMinutes||10)+(modReason?' · السبب: '+modReason:''));
  } else if (action === 'unmute') {
    unmuteAllLayers(target);
    notify(target.id,'mute','🔊 '+me.nick+' فك كتمك، تقدر تتكلم وتهمس وتبعت خاص وهدايا');
  } else if (action === 'ban') {
    target.banned = true; target.banKind='manual'; target.bannedAt=Date.now();
    target.banReason=modReason||'حظر بقرار الإدارة'; target.banBy=me.nick;
    target.banExpires=modMinutes?Date.now()+modMinutes*60000:0;
    target.securityBannedUntil=target.banExpires;
    delete target.vpnBan; revokeAllSessions(target.id);
    const bt=banTypeForTrigger('manual');
    if(bt)createSecurityBan(me,bt,target,{ip:target.ip,fingerprint:target.fingerprint,countryCode:target.countryCode,region:target.region},
      {evidence:['حظر يدوي من الإدارة'],reason:target.banReason,durationMin:modMinutes,scopes:['account','ip','device']});
  } else if (action === 'unban') {
    const _un=unbanAllLayers(me,{userId:target.id,nick:target.nick,ip:target.ip||'',fingerprint:target.fingerprint||''});
    modLog(me,'unbanLayers',target.nick+' · اتفكت '+_un.total+' طبقة حظر');
    notify(target.id,'ban','✅ '+me.nick+' فك حظرك، أهلا بيك تاني');
  } else if (action === 'kick') {
    notify(target.id,'ban','👢 '+me.nick+' طردك من الشات'+(modReason?' · السبب: '+modReason:''));
  } else if (action === 'deleteMember') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'حذف العضوية للمالك بس' });
    recordDetection(target,req,'forceLogout');
    (db.detection||[]).forEach(r=>{if(r.userId===target.id)r.accountDeleted=true;});
    db.users = db.users.filter(u => u.id !== target.id);
    revokeAllSessions(target.id);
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
  } else if (action === 'grantGems') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح الجواهر للمالك بس' });
    let amount=Math.floor(Number(value)||0); if(!amount)return res.status(400).json({error:'اكتب كمية جواهر صح'});
    amount=Math.max(-MALIK_GOLD_CAP,Math.min(MALIK_GOLD_CAP,amount));
    target.gems=Math.max(0,(target.gems||0)+amount);
    notify(target.id,'gems','👑 المالك منحك '+amount+' جوهرة من كنزه');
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
    const _oldNick=target.nick; target.nick = n;
    recordDetection(target,req,'rename');
    modLog(me,'renameHistory',_oldNick+' ← '+n);
  } else if (action === 'grantVip') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح VIP للمالك بس 👑' });
    const days=Math.min(3650,Math.max(1,Math.floor(Number(value)||perksSettings().durationDays)));
    target.vipUntil=Math.max(Date.now(),target.vipUntil||0,target.premiumUntil||0)+days*86400000;
    target.vipSource='منحة المالك';
    notify(target.id,'vip','👑 المالك منحك مميزات VIP 💎 لمدة '+days+' يوم');
  } else if (action === 'revokeVip') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'سحب VIP للمالك بس 👑' });
    target.vipUntil=0; target.premiumUntil=0; target.vipSource='';
    notify(target.id,'vip','👑 المالك سحب مميزات VIP من عضويتك');
  } else if (action === 'grantNameStyle') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح تشكيل النيم للمالك بس 👑' });
    target.nameStyleUnlocked=true;
    notify(target.id,'nameStyle','👑 المالك منحك تشكيل النيم 🎨 خطوط وألوان وزخارف');
  } else if (action === 'revokeNameStyle') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'سحب تشكيل النيم للمالك بس 👑' });
    target.nameStyleUnlocked=false;
    notify(target.id,'nameStyle','👑 المالك سحب فتح تشكيل النيم من عضويتك');
  } else if (action === 'grantNeon') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح ألوان النيون للمالك بس 👑' });
    const id=String(value||'');
    target.neonOwned=target.neonOwned||[];
    if(id==='all'){target.neonOwned=neonColors().map(x=>x.id);
      notify(target.id,'neon','👑 المالك منحك كل ألوان النيون 🌈 اختار لونك من حسابك');}
    else if(neonById(id)){if(!target.neonOwned.includes(id))target.neonOwned.push(id);
      notify(target.id,'neon','👑 المالك منحك لون نيون خاص: '+neonById(id).name+' 🌈');}
    else return res.status(400).json({error:'لون نيون غلط'});
  } else if (action === 'revokeNeon') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'سحب ألوان النيون للمالك بس 👑' });
    target.neonOwned=[];
    if(target.nameStyle)target.nameStyle={...cleanNameStyle(target.nameStyle),neonId:''};
    notify(target.id,'neon','👑 المالك سحب ألوان النيون الممنوحة من عضويتك');

  } else if (action === 'grantProfileBg') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح خلفيات البروفايل للمالك بس 👑' });
    const id=String(value||'');
    target.profileBgOwned=target.profileBgOwned||[];
    if(id==='all'){target.profileBgOwned=profileBgs().map(x=>x.id);target.profileBgUploadUnlocked=true;
      notify(target.id,'profileBg','👑 المالك منحك كل خلفيات البروفايل ورفع خلفية خاصة 🖼️');}
    else if(id==='upload'){target.profileBgUploadUnlocked=true;
      notify(target.id,'profileBg','👑 المالك منحك رفع خلفية بروفايل خاصة 🖼️');}
    else if(profileBgById(id)){if(!target.profileBgOwned.includes(id))target.profileBgOwned.push(id);
      notify(target.id,'profileBg','👑 المالك منحك خلفية بروفايل خاصة: '+profileBgById(id).name+' 🖼️');}
    else return res.status(400).json({error:'خلفية بروفايل غلط'});
  } else if (action === 'revokeProfileBg') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'سحب خلفيات البروفايل للمالك بس 👑' });
    target.profileBgOwned=[];target.profileBgUploadUnlocked=false;
    if(target.profileBg&&target.profileBg!=='custom'&&profileBgPrice(target.profileBg)>0)target.profileBg='';
    if(target.profileBg==='custom')target.profileBg='';
    notify(target.id,'profileBg','👑 المالك سحب خلفيات البروفايل الممنوحة من عضويتك');
  } else if (action === 'grantEntrance') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'منح تأثير الدخول للمالك بس 👑' });
    const style=String(value||'royal');
    if(!ENTRANCE_STYLES.includes(style))return res.status(400).json({error:'ستايل دخول غلط'});
    target.inventory=target.inventory||[]; target.equipped=target.equipped||{};
    if(!target.inventory.includes('entrance-'+style))target.inventory.push('entrance-'+style);
    target.equipped.entrance='entrance-'+style; target.entranceOn=true;
    notify(target.id,'entrance','👑 المالك منحك تأثير دخول ملكي: '+style+' — هيظهر مشهد فيلم هولوغرام سينمائي يملأ الشات واسمك يخرج من حركته لما تدخل الغرفة');
  } else if (action === 'revokeEntrance') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'سحب تأثير الدخول للمالك بس 👑' });
    target.inventory=(target.inventory||[]).filter(x=>!String(x).startsWith('entrance-'));
    if(target.equipped)delete target.equipped.entrance;
    notify(target.id,'entrance','👑 المالك سحب تأثيرات الدخول الملكية من عضويتك');
  } else if (action === 'forceLogout') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'تسجيل خروج العضو للمالك بس' });
    recordDetection(target,req,'forceLogout');
    revokeAllSessions(target.id);
    kickUser(target.id,'الإدارة سجلت خروجك');
  } else if (action === 'forcePassChange') {
    if (me.rank !== 'malik') return res.status(403).json({ error: 'للمالك بس' });
    target.mustChangePass = true;
    kickUser(target.id, 'الإدارة طلبت تغيير كلمة سرك، سجل دخول وغيرها');
  } else {
    return res.status(400).json({ error: 'إجراء مش معروف' });
  }
  modLog(me, action, target.nick+(modMinutes?' '+modMinutes+' دقيقة':'')+(modReason?' · '+modReason:''));
  save();
  if(['mute','unmute','kick','ban','unban'].includes(action))
    moderationNotice(me,target.nick,action,action==='mute'?(modMinutes||10):modMinutes,modReason);
  if(action==='ban')kickUser(target.id,'لقد تم حظرك',banPayload(target,target.banReason,modMinutes,me.nick));
  if(action==='kick')kickUser(target.id,'اتطردت من الشات'+(modReason?' · '+modReason:''));
  if(['ban','unban','mute','unmute'].includes(action))broadcastBanStatus(target);else broadcastPresence();
  res.json({ ok: true, targetNick: target.nick, targetId:target.id, targetKind:'member',
    muted:(target.mutedUntil||0)>Date.now(), banned:!!target.banned,
    ban:action==='ban'?banPayload(target,target.banReason,modMinutes,me.nick):undefined, user: publicUser(target) });
});

app.post('/api/owner-recovery', (req, res) => {
  const me=auth(req,res); if(!me)return;
  if(me.rank!=='malik')return res.status(403).json({error:'استرجاع العضوية ده للمالك بس 👑'});
  const action=String(req.body.action||'status');
  if(action==='status')return res.json({ok:true,recovery:ownerRecoveryStatus(me)});
  if(action==='generate'){
    if(hashPass(String(req.body.password||''),me.salt)!==me.passHash)
      return res.status(401).json({error:'اكتب كلمة سر المالك الحالية عشان تولد أكواد استرجاع'});
    const codes=[]; me.recoveryCodes=[];
    for(let i=0;i<10;i++){
      const code=makeRecoveryCode(),salt=crypto.randomBytes(16).toString('hex');
      codes.push(code);
      me.recoveryCodes.push({id:crypto.randomUUID(),salt,hash:hashPass(normRecoveryCode(code),salt),
        createdAt:Date.now(),usedAt:0});
    }
    modLog(me,'ownerRecoveryCodes','اتولدت 10 أكواد استرجاع واتلغت القديمة');
    securityAlert('owner-recovery-codes',me,req._secInfo||{},20,['توليد أكواد استرجاع مالك'],'تنبيه تدقيق');
    save();
    return res.json({ok:true,codes,recovery:ownerRecoveryStatus(me),
      warning:'الأكواد دي بتظهر مرة واحدة بس. احفظها بره الشات في مكان آمن، وكل كود بيشتغل مرة واحدة'});
  }
  if(action==='setLock'){
    const lock=ownerRecoveryState(me);
    if(req.body.enabled!==undefined)lock.enabled=!!req.body.enabled;
    if(req.body.threshold!==undefined)lock.threshold=Math.min(20,Math.max(3,Math.floor(Number(req.body.threshold)||5)));
    if(req.body.lockMin!==undefined)lock.lockMin=Math.min(1440,Math.max(5,Math.floor(Number(req.body.lockMin)||15)));
    if(req.body.unlock===true){lock.lockedUntil=0;lock.failed=0;}
    modLog(me,'ownerRecovery','قفل دخول المالك '+(lock.enabled?'شغال':'مقفل'));
    save(); return res.json({ok:true,recovery:ownerRecoveryStatus(me)});
  }
  if(action==='revokeSession'){
    const id=String(req.body.sessionId||'');
    const before=(db.sessions||[]).length;
    db.sessions=(db.sessions||[]).filter(x=>!(x.userId===me.id&&x.id===id));
    modLog(me,'ownerSessionRevoke','إلغاء جلسة مالك');save();
    return res.json({ok:true,revoked:before-db.sessions.length,recovery:ownerRecoveryStatus(me)});
  }
  if(action==='revokeAllSessions'){
    const keepCurrent=req.body.keepCurrent!==false;
    revokeAllSessions(me.id,keepCurrent?(req.headers['x-token']||''):'');
    if(!keepCurrent)kickUser(me.id,'اتلغت كل جلسات المالك من إعدادات الاسترجاع');
    modLog(me,'ownerSessionRevoke',keepCurrent?'إلغاء كل الجلسات ما عدا الحالية':'إلغاء كل الجلسات');
    save(); return res.json({ok:true,recovery:ownerRecoveryStatus(me)});
  }
  return res.status(400).json({error:'إجراء استرجاع مش معروف'});
});
app.post('/api/owner-recovery/reset', (req, res) => {
  const nick=cleanNick(req.body.nick);
  const code=normRecoveryCode(req.body.code);
  const newPass=String(req.body.newPassword||'');
  const info=req._secInfo||clientInfo(req);
  const u=db.users.find(x=>x.rank==='malik'&&(!nick||x.nick===nick||(x.email&&x.email.toLowerCase()===nick.toLowerCase())));
  if(!u)return res.status(404).json({error:'عضوية المالك مش موجودة بالاسم ده'});
  if(newPass.length<8)return res.status(400).json({error:'كلمة السر الجديدة للمالك لازم 8 حروف على الأقل'});
  ownerRecoveryState(u);
  const rec=u.recoveryCodes.find(c=>!c.usedAt&&crypto.timingSafeEqual(
    Buffer.from(hashPass(code,c.salt),'hex'),Buffer.from(c.hash,'hex')));
  if(!rec){
    ownerLoginFailed(u,info);
    return res.status(401).json({error:'كود الاسترجاع غلط أو اتستخدم قبل كده'});
  }
  rec.usedAt=Date.now();
  u.salt=crypto.randomBytes(16).toString('hex');
  u.passHash=hashPass(newPass,u.salt);
  u.banned=false;u.securityBannedUntil=0;
  const lock=ownerRecoveryState(u);lock.failed=0;lock.lockedUntil=0;
  revokeAllSessions(u.id,'');
  kickUser(u.id,'اتغيرت كلمة سر المالك بكود استرجاع واتلغت كل الجلسات');
  const _info=captureConn(u,req);
  if(_info&&_info.fingerprint&&!u.knownFingerprints.includes(_info.fingerprint))
    u.knownFingerprints.push(_info.fingerprint);
  u.loginAlerts.push({kind:'recovery-reset',ts:Date.now(),ip:info.ip||'',device:info.device||'',
    countryCode:info.countryCode||'',region:info.region||''});
  modLog(u,'ownerRecovery','إعادة تعيين طارئة بكود استرجاع وإلغاء كل الجلسات');
  securityAlert('owner-recovery-reset',u,info,90,['استخدام كود استرجاع مالك'],'تغيير كلمة السر وإلغاء الجلسات');
  recordDetection(u,req,'login',_info);save();
  res.json({ok:true,token:issueToken(u.id,_info),user:privateUser(u),
    message:'رجعت عضوية المالك واتلغت كل الجلسات القديمة. ولّد أكواد استرجاع جديدة واحفظها بره الشات'});
});
app.post('/api/change-password', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  const { oldPass, newPass } = req.body || {};
  if (hashPass(String(oldPass || ''), me.salt) !== me.passHash) return res.status(401).json({ error: 'كلمة السر الحالية غلط' });
  if (String(newPass || '').length < 4) return res.status(400).json({ error: 'كلمة السر الجديدة قصيرة' });
  me.salt = crypto.randomBytes(16).toString('hex');
  me.passHash = hashPass(String(newPass), me.salt);
  me.mustChangePass = false;
  revokeAllSessions(me.id,req.headers['x-token']||'');
  if(me.rank==='malik'){modLog(me,'ownerRecovery','تغيير كلمة سر المالك وإلغاء الجلسات التانية');
    securityAlert('owner-password-change',me,req._secInfo||{},30,['تغيير كلمة سر المالك'],'إلغاء الجلسات التانية');}
  save();
  res.json({ ok: true });
});

app.post('/api/delete-account', (req, res) => {
  const me = memberOnly(req, res); if (!me) return;
  if (me.rank === 'malik') return res.status(403).json({ error: 'المالك ما يقدرش يحذف عضويته' });
  if (hashPass(String(req.body.password || ''), me.salt) !== me.passHash)
    return res.status(401).json({ error: 'كلمة السر غلط' });
  recordDetection(me,req,'logout');
  (db.detection||[]).forEach(r=>{if(r.userId===me.id)r.accountDeleted=true;});
  db.users = db.users.filter(u => u.id !== me.id);
  db.friends = db.friends.filter(f => f.a !== me.id && f.b !== me.id);
  save(); kickUser(me.id, 'عضويتك اتحذفت');
  res.json({ ok: true });
});

// v3.10.41: خطأ في رسالة واحدة ما يوقعش الشات كله تحت الضغط
process.on('uncaughtException', e => console.error('uncaught', e && e.message));
process.on('unhandledRejection', e => console.error('unhandled', e && e.message));
const server = http.createServer(app);
// v3.10.41 ضغط عالي: ضغط WebSocket للرسائل الكبيرة (قائمة الحضور بالذات بتتكرر وبتتضغط جامد)
const wss = new WebSocketServer({ server, maxPayload: 16*1024*1024,
  perMessageDeflate: { threshold: 262144, zlibDeflateOptions: { level: 3 } } });
const roomClients = new Map(); // roomId -> Set<ws> فهرس غرف بدل لف على كل العملاء
function roomSet(room) { let st = roomClients.get(room); if (!st) { st = new Set(); roomClients.set(room, st); } return st; }
function addClient(ws) { clients.add(ws); if (ws.room) roomSet(ws.room).add(ws); }
function removeClient(ws) { clients.delete(ws); const st = roomClients.get(ws.room); if (st) st.delete(ws); }
function setRoom(ws, room) { const st = roomClients.get(ws.room); if (st) st.delete(ws); ws.room = room; roomSet(room).add(ws); }

function send(ws, obj) { if (ws.readyState === 1 && ws.bufferedAmount < 8*1024*1024) ws.send(JSON.stringify(obj)); }
// dropIfBusy: رسائل غير حرجة (حضور/كتابة) بتتسقط عند العميل البطيء بدل ما تخنق ذاكرة السيرفر
function sendRaw(ws, str, dropIfBusy) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > (dropIfBusy ? 512*1024 : 4*1024*1024)) return;
  ws.send(str);
}
function broadcastAll(obj) { const str = JSON.stringify(obj); for (const c of clients) sendRaw(c, str); }
// v3.10.41: تجميع رسائل الغرفة — في الزحمة رسائل 40ms بتتبعت إطار واحد لكل عميل
// بدل إطار لكل رسالة، وده بيقلل شغل الشبكة والضغط على السيرفر والموبايل جامد.
const _roomBatch = new Map();
function flushRoomBatch(room) {
  const b = _roomBatch.get(room); if (!b) return;
  _roomBatch.delete(room); clearTimeout(b.timer);
  const str = b.msgs.length === 1
    ? JSON.stringify(b.msgs[0])
    : JSON.stringify({ type: 'msgs', room, messages: b.msgs });
  const st = roomClients.get(room);
  if (st) for (const c of st) sendRaw(c, str);
}
function broadcastRoom(room, obj) {
  if (obj && obj.type === 'msg') {
    let b = _roomBatch.get(room);
    if (!b) { b = { msgs: [], timer: setTimeout(() => flushRoomBatch(room), 40) }; _roomBatch.set(room, b); }
    b.msgs.push(obj);
    if (b.msgs.length >= 100) flushRoomBatch(room);
    return;
  }
  flushRoomBatch(room); // حافظ على ترتيب الرسائل قبل أي حدث تاني في الغرفة
  const str = JSON.stringify(obj);
  const st = roomClients.get(room);
  if (st) { for (const c of st) sendRaw(c, str); return; }
  for (const c of clients) if (c.room === room) sendRaw(c, str);
}
// v3.10.41: حضور خفيف — اللي واجهة قائمة الأعضاء وكارت العضو محتاجينه بس.
// قبل كده كل حضور كان بيبعت publicUser كامل (دهب/مخزون/إنجازات/نيون...) لكل عميل،
// فتكلفة الدخول الواحد كانت بتكبر تربيعيا مع عدد المتصلين.
function presenceUser(u) {
  const dc = displayCountryOf(u);
  // الحقول الفاضية/الافتراضية ما بتتبعتش أصلا — الواجهة بتتعامل مع غيابها
  const o = { id: u.id, nick: u.nick, rank: RANKS[u.rank] ? u.rank : 'member',
    rankDisplay: rankDisplay(u), badge: rankOf(u).badge,
    color: u.nameColor || u.color || rankOf(u).color, level: level(u) };
  const av = imgUrl(u, 'avatar'); if (av) { o.avatar = av; o.avatarPos = cleanImgPos(u.avatarPos, 35); }
  const cov = unifiedProfileImage(u);
  if (cov) { o.cover = imgUrl({ id: u.id, cover: cov }, 'cover'); o.profileBg = effectiveProfileBg(u); }
  if (u.statusText) o.statusText = u.statusText;
  const dt = dailyTitle(u); if (dt) o.dailyTitle = dt;
  if (dc.flag) { o.flag = dc.flag; o.countryCode = dc.code; }
  if (u.hideCountry) o.hideCountry = true;
  if (u.age) o.age = u.age;
  if (u.gender) o.gender = u.gender;
  if (u.equipped && Object.keys(u.equipped).length) o.equipped = u.equipped;
  if (isVip(u)) o.vip = true;
  if (isPremium(u)) o.premium = true;
  const ns = effectiveNameStyle(u);
  if (ns && (ns.neonId || ns.gradient || ns.glow || ns.decoration !== 'none' || ns.font !== 'Cairo' || ns.color || ns.color2)) o.nameStyle = ns;
  if (u.title) o.title = u.title;
  o.rankLabel = rankOf(u).label;
  if((u.mutedUntil||0)>Date.now())o.muted=true;
  if(u.banned)o.banned=true;
  return o;
}
function msgFrom(u) { return { ...presenceUser(u), points: u.points || 0, gold: goldOf(u) }; }
function presenceList() {
  const seen = new Map();
  for (const c of clients) {
    if (!c.user) continue;
    const u = userById(c.user.id) || c.user;
    seen.set(u.id, { pub: { ...presenceUser(u), room: c.room }, hidden: !!u.hidden, id: u.id });
  }
  return [...seen.values()];
}
function presenceFor(viewer) {
  return presenceList()
    .filter(e => !e.hidden || RANKS[viewer.rank].power >= 80 || e.id === viewer.id)
    .map(e => e.pub);
}
let _presenceTimer = null, _lastPresence = null;
function presencePayloads(list) {
  return {
    staff: JSON.stringify({ type: 'presence', members: list.map(e => e.pub) }),
    normal: JSON.stringify({ type: 'presence', members: list.filter(e => !e.hidden).map(e => e.pub) }),
  };
}
function broadcastPresence() {
  // v3.10.41: تجميع الحضور + دلتا — موجة دخول/خروج بتتبعت مرة كل 250ms،
  // وبعد أول قائمة كاملة بيتبعت اللي اتغير بس (دخل/خرج/اتعدل) بدل القائمة كلها لكل عميل.
  if (_presenceTimer) return;
  _presenceTimer = setTimeout(() => {
    _presenceTimer = null;
    const list = presenceList();
    const cur = new Map(list.map(e => [e.id, { key: JSON.stringify(e.pub) + (e.hidden ? '|h' : ''), e }]));
    const hiddenIds = new Set(list.filter(e => e.hidden).map(e => e.id));
    let staffStr, normalStr;
    if (!_lastPresence) {
      ({ staff: staffStr, normal: normalStr } = presencePayloads(list));
    } else {
      const upStaff = [], upNormal = [], removed = [];
      for (const [id, v] of cur) {
        const prev = _lastPresence.get(id);
        if (!prev || prev.key !== v.key) {
          upStaff.push(v.e.pub);
          if (!v.e.hidden) upNormal.push(v.e.pub); else removed.push(id);
        }
      }
      for (const id of _lastPresence.keys()) if (!cur.has(id)) removed.push(id);
      if (!upStaff.length && !removed.length) { _lastPresence = cur; return; }
      // لو التغيير كبير (استعادة نسخة/مسح) القائمة الكاملة أبسط وأأمن
      if (upStaff.length + removed.length > Math.max(50, list.length * 0.6)) {
        ({ staff: staffStr, normal: normalStr } = presencePayloads(list));
      } else {
        staffStr = JSON.stringify({ type: 'presenceDelta', upsert: upStaff, remove: removed });
        normalStr = JSON.stringify({ type: 'presenceDelta', upsert: upNormal, remove: removed });
      }
    }
    _lastPresence = cur;
    let fullStaff = null, fullNormal = null;
    for (const c of clients) {
      if (!c.user) continue;
      if (!c._presenceSynced) {
        // داخل جديد: القائمة الكاملة مرة واحدة (مبنية مرة ومشتركة بين كل الجداد في نفس الدفعة)
        if (!fullStaff) ({ staff: fullStaff, normal: fullNormal } = presencePayloads(list));
        const staffC = RANKS[c.user.rank] && RANKS[c.user.rank].power >= 80;
        if (staffC) sendRaw(c, fullStaff, true);
        else if (hiddenIds.has(c.user.id))
          send(c, { type: 'presence', members: list.filter(e => !e.hidden || e.id === c.user.id).map(e => e.pub) });
        else sendRaw(c, fullNormal, true);
        c._presenceSynced = true;
        continue;
      }
      if (RANKS[c.user.rank] && RANKS[c.user.rank].power >= 80) sendRaw(c, staffStr, true);
      else if (hiddenIds.has(c.user.id))
        send(c, { type: 'presence', members: list.filter(e => !e.hidden || e.id === c.user.id).map(e => e.pub) });
      else sendRaw(c, normalStr, true);
    }
  }, 250);
  if (_presenceTimer.unref) _presenceTimer.unref();
}
// عميل جديد لازم ياخد القائمة الكاملة مرة، وبعدها توصله الدلتا زي الباقيين
function sendFullPresence(ws) {
  const list = presenceList();
  const staff = ws.user && RANKS[ws.user.rank] && RANKS[ws.user.rank].power >= 80;
  send(ws, { type: 'presence', members: list.filter(e => staff || !e.hidden || e.id === ws.user.id).map(e => e.pub) });
}
function kickUser(userId, reason, ban) {
  for (const c of [...clients]) if (c.user && c.user.id === userId) {
    send(c, ban?{type:'banned',reason:'لقد تم حظرك',ban}:{type:'kicked',reason});
    setTimeout(()=>{try{c.close(4003,ban?'banned':'kicked')}catch(e){}},80);
  }
}
function sysMsg(room, text) { broadcastRoom(room, { type: 'system', room, text, ts: Date.now() }); }
// v3.10.2 تأثيرات دخول ملكية VIP Entrance: بنر متحرك بدل رسالة الدخول، من غير إزعاج إعادة الاتصال
const lastEntrance=new Map();
function announceEntrance(ws,u,roomId,opts){
  const style=entranceStyleFor(u);
  if(!style)return false;
  if(u.hidden)return true; // دخول مخفي: لا بنر ولا رسالة دخول
  const en=entranceSettings();
  if(!en.enabled&&!isMalik(u))return false;
  const fresh=!!(opts&&opts.fresh);
  // v3.10.65: تسجيل دخول فعلي جديد يتجاوز منع التكرار والسوكيت القديم اللي لسه ما اتقفلش بعد الخروج
  const already=[...clients].some(c=>c!==ws&&c.user&&c.user.id===u.id&&c.room===roomId&&c.readyState===1);
  if(already&&!fresh)return true;
  const now=Date.now(), last=lastEntrance.get(u.id);
  const cool=Math.min((en.cooldownSec??90)*1000,30000);
  if(!fresh&&last&&((last.room===roomId&&now-last.ts<cool)||now-last.ts<8000))return true;
  lastEntrance.set(u.id,{ts:now,room:roomId});
  const meta=ENTRANCE_META[style]||ENTRANCE_META.royal;
  const payload={type:'vipEntrance',room:roomId,userId:u.id,fresh:!!(opts&&opts.fresh),nick:u.nick,avatar:imgUrl(u,'avatar'),avatarPos:cleanImgPos(u.avatarPos,35),
    badge:rankOf(u).badge,rank:u.rank,rankDisplay:rankDisplay(u),title:u.title||'',
    style,icon:meta.icon,label:meta.label,allChat:isMalik(u),sound:en.sound!==false,hologram:en.hologram!==false,volume:en.volume??80,ts:now};
  if(isMalik(u))broadcastAll(payload);else broadcastRoom(roomId,payload);
  return true;
}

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
function miloSay(room, text, yt) {
  // v3.10.3: لو الرد فيه رابط يوتيوب يتحول لمشغل مضمّن بس، من غير رابط خام ولا عنوان طويل
  let cleanText=String(text||''), ytObj=(yt&&/^[\w-]{6,20}$/.test(yt.id||''))?{id:yt.id}:null;
  if(!ytObj){const id=ytIdOf(cleanText); if(id)ytObj={id};}
  if(ytObj)cleanText=cleanText.replace(/https?:\/\/[^\s]+/g,'').replace(/\s{2,}/g,' ').trim().slice(0,80);
  const msg={ type: 'msg', id: crypto.randomUUID(), room, from: MILO_USER,
    text: cleanText, sticker: '', image: '', audio:'', format:null, quote:null,
    yt: ytObj, reactions: {}, ts: Date.now() };
  if(ytObj){db.messages.push(msg); if(db.messages.length>2000)db.messages=db.messages.slice(-2000); save();}
  broadcastRoom(room, msg);
}
function miloReply(room, toNick) {
  setTimeout(() => miloSay(room, miloLine(toNick)), 700);
}
const MILO_VIDEO_IDEAS = [
  'فيلم قصير رومانسي: اتنين اتعرفوا في شات، وأول لقاء على كورنيش النيل وقت الغروب 🎬',
  'مشهد كوميدي: واحد بيحاول يبهر حبيبته بطبخة، والمطبخ بيقلب سيرك 😂',
  'فيديو تحدي: مين يكسب مسابقة ميلو وياخد التاج الدهبي 👑',
  'قصة خيال علمي: رسالة من المستقبل وصلت لفلاشوو قبل ما تحصل بيوم 🚀',
  'كليب أغنية: سهرة في الغرفة العامة وكل عضو بيغني سطر 🎵',
  'فيلم غموض قصير: مين سرق دهب المتجر؟ وكل الأعضاء متهمين 🔎',
  'مشهد فرح مصري: زفة ورقص وطبل بلدي لحد الفجر 🥁',
  'فيديو سفر: جولة في غرف الدول، كل غرفة تحكي حكاية من بلدها 🌍',
];
let miloIdeaIdx = 0;
function miloVideoIdea(room, toNick) {
  const idea = MILO_VIDEO_IDEAS[miloIdeaIdx++ % MILO_VIDEO_IDEAS.length];
  setTimeout(() => miloSay(room, '🎬 فكرة فيديو ليك يا ' + toNick + ': ' + idea + ' — لو عايز فكرة تانية اكتب فكرة فيديو'), 600);
}

// بنك أسئلة بوت المسابقات: 5 فئات × 45 سؤال = 225 سؤال (أول 15 سهل، اللي بعدهم متوسط، آخر 15 صعب)
const QUIZ_BANK_RAW = {
'عامة': [
['ما عاصمة مصر؟',['القاهرة']],['كم عدد أيام الأسبوع؟',['7','سبعة']],['ما أكبر كوكب في المجموعة الشمسية؟',['المشتري']],
['ما أسرع حيوان بري؟',['الفهد']],['كم ساعة في اليوم؟',['24']],['ما لون السماء في يوم صافٍ؟',['أزرق','الازرق']],
['ما الحيوان الملقب بسفينة الصحراء؟',['الجمل']],['كم عدد ألوان قوس قزح؟',['7','سبعة']],['ما أول شهر في السنة الميلادية؟',['يناير']],
['ما المعدن السائل في درجة حرارة الغرفة؟',['الزئبق']],['كم عدد قارات العالم؟',['7','سبعة']],['ما أقرب كوكب إلى الشمس؟',['عطارد']],
['ما الغاز الذي نتنفسه للبقاء؟',['الأكسجين','الاكسجين']],['كم دقيقة في الساعة؟',['60','ستين']],['ما أكبر عضو في جسم الإنسان؟',['الجلد']],
['من اخترع المصباح الكهربائي العملي؟',['توماس إديسون','اديسون']],['كم عدد عظام جسم الإنسان البالغ؟',['206']],['ما أطول عظمة في جسم الإنسان؟',['عظمة الفخذ','الفخذ']],
['ما العنصر الكيميائي ورمزه H؟',['الهيدروجين']],['كم عدد أسنان الإنسان البالغ عادة؟',['32']],['ما أسرع طائر في العالم؟',['الصقر الشاهين','الشاهين']],
['ما الحيوان الذي يسمى ملك الغابة؟',['الأسد','الاسد']],['في أي عام هبط الإنسان على القمر أول مرة؟',['1969']],['ما أصغر دولة في العالم؟',['الفاتيكان']],
['كم عدد أضلاع المثلث؟',['3','ثلاثة']],['ما اللغة الأكثر تحدثا في العالم كلغة أم؟',['الصينية','الماندرين']],['ما أكبر محيط في العالم؟',['المحيط الهادي','الهادي']],
['من رسم لوحة الموناليزا؟',['ليوناردو دافنشي','دافنشي']],['كم عدد حروف الأبجدية العربية؟',['28']],['ما وحدة قياس شدة التيار الكهربائي؟',['الأمبير','الامبير']],
['ما أثقل معدن طبيعي؟',['الأوزميوم','الاوزميوم']],['كم يبلغ عدد ألوان علم مصر؟',['3','ثلاثة']],['ما الحيوان الذي لا ينام تقريبا؟',['النمل']],['من مؤسس شركة مايكروسوفت مع بول ألين؟',['بيل جيتس']],
['ما أقدم جامعة في العالم ما زالت تعمل؟',['جامعة القرويين','القرويين']],['كم عدد النجوم في علم الاتحاد الأوروبي؟',['12']],['ما العنصر الأكثر وفرة في الكون؟',['الهيدروجين']],
['ما اسم أول قمر صناعي أطلق للفضاء؟',['سبوتنيك 1','سبوتنيك']],['كم عدد المربعات في رقعة الشطرنج؟',['64']],['ما أعمق نقطة في محيطات الأرض؟',['خندق ماريانا','ماريانا']],
['من كتب مسرحية هاملت؟',['شكسبير','ويليام شكسبير']],['ما سرعة الضوء تقريبا كم/ثانية؟',['300000','300 ألف','ثلاثمائة ألف']],['كم عدد دول مجلس التعاون الخليجي؟',['6','ستة']],
['ما أطول حيوان بري؟',['الزرافة']],['في أي عام تأسست الأمم المتحدة؟',['1945']],
],
'دين': [
['كم عدد سور القرآن الكريم؟',['114']],['ما أول سورة في القرآن؟',['الفاتحة']],['كم عدد أركان الإسلام؟',['5','خمسة']],
['في أي شهر يصوم المسلمون؟',['رمضان']],['ما أطول سورة في القرآن؟',['البقرة']],['كم عدد الصلوات المفروضة في اليوم؟',['5','خمس']],
['ما اسم أول مسجد أسس في الإسلام؟',['مسجد قباء','قباء']],['من أول الأنبياء؟',['آدم','ادم']],['ما السورة الملقبة بقلب القرآن؟',['يس']],
['كم عدد أجزاء القرآن؟',['30','ثلاثون']],['ما اسم والدة النبي محمد ﷺ؟',['آمنة بنت وهب','آمنة']],['في أي مدينة ولد النبي محمد ﷺ؟',['مكة','مكة المكرمة']],
['ما أول ما نزل من القرآن؟',['اقرأ']],['كم عدد أبواب الجنة؟',['8','ثمانية']],['ما اسم الملك الموكل بالوحي؟',['جبريل']],
['من النبي الملقب بكليم الله؟',['موسى']],['من النبي الملقب بخليل الله؟',['إبراهيم','ابراهيم']],['كم سنة صام النبي ﷺ رمضان؟',['9','تسع']],
['ما أقصر سورة في القرآن؟',['الكوثر']],['ما السورة التي لا تبدأ بالبسملة؟',['التوبة']],['من أول من أسلم من الرجال؟',['أبو بكر الصديق','ابو بكر']],
['من أول من أسلم من النساء؟',['خديجة بنت خويلد','خديجة']],['كم عدد غزوات النبي ﷺ تقريبا؟',['27']],['ما اسم غار نزول الوحي؟',['غار حراء','حراء']],
['في أي عام هجري كانت غزوة بدر؟',['2','السنة الثانية']],['من الصحابي الملقب بسيف الله المسلول؟',['خالد بن الوليد']],['ما أطول آية في القرآن في سورة؟',['البقرة']],
['كم عدد مرات ذكر اسم محمد في القرآن؟',['4','أربع']],['من النبي الذي ابتلعه الحوت؟',['يونس']],['ما اسم زوجة فرعون المؤمنة؟',['آسية','اسية']],
['كم عدد أركان الإيمان؟',['6','ستة']],['ما السورة المسماة عروس القرآن؟',['الرحمن']],['من أول مؤذن في الإسلام؟',['بلال بن رباح','بلال']],
['في أي سورة وردت آية الكرسي؟',['البقرة']],['كم عدد آيات سورة الفاتحة؟',['7','سبع']],['من النبي الملقب بروح الله؟',['عيسى']],
['ما اسم ناقة النبي ﷺ؟',['القصواء']],['كم عمر النبي ﷺ عندما توفي؟',['63']],['من الصحابي الملقب بأمين الأمة؟',['أبو عبيدة بن الجراح','ابو عبيدة']],
['ما أول سورة نزلت كاملة؟',['المدثر']],['كم عدد حملة العرش؟',['8','ثمانية']],['من النبي الذي صنع السفينة؟',['نوح']],
['في أي شهر وقعت غزوة بدر؟',['رمضان']],['ما اسم أبو النبي ﷺ؟',['عبد الله','عبدالله']],['كم عدد السور المدنية تقريبا؟',['28']],
],
'رياضة': [
['كم عدد لاعبي فريق كرة القدم في الملعب؟',['11']],['كل كم سنة تقام كأس العالم لكرة القدم؟',['4','أربع']],['في أي رياضة يستخدم المضرب والكرة الصفراء؟',['التنس']],
['كم عدد الحلقات في شعار الأولمبياد؟',['5','خمس']],['ما طول سباق الماراثون تقريبا بالكيلومتر؟',['42']],['من فاز بكأس العالم 2022؟',['الأرجنتين','الارجنتين']],
['كم دقيقة مدة مباراة كرة القدم؟',['90']],['في أي بلد نشأت رياضة الجودو؟',['اليابان']],['كم عدد لاعبي فريق كرة السلة في الملعب؟',['5','خمسة']],
['ما الرياضة الملقبة باللعبة الشعبية الأولى؟',['كرة القدم']],['كم عدد أشواط مباراة كرة اليد؟',['2','شوطان']],['أين أقيمت أولمبياد 2024؟',['باريس']],
['من الهداف التاريخي لكأس العالم؟',['ميروسلاف كلوزه','كلوزه']],['كم وزن كرة القدم تقريبا بالجرام؟',['430']],['في أي رياضة يفوز من يصل إلى 21 نقطة؟',['الريشة الطائرة','تنس الريشة']],
['كم عدد لاعبي فريق الكرة الطائرة في الملعب؟',['6','ستة']],['ما أقدم بطولة تنس في العالم؟',['ويمبلدون']],['من أكثر لاعب فاز بالكرة الذهبية؟',['ليونيل ميسي','ميسي']],
['كم طول ملعب كرة القدم تقريبا بالمتر؟',['105']],['في أي عام أقيمت أول كأس عالم؟',['1930']],['ما البلد الأكثر فوزا بكأس العالم؟',['البرازيل']],
['كم عدد جولات مباراة الملاكمة الاحترافية القصوى؟',['12']],['ما الرياضة التي يمارسها لاعب الشطرنج؟',['الشطرنج']],['من فاز ببطولة أمم أوروبا 2024؟',['إسبانيا','اسبانيا']],
['كم ارتفاع سلة كرة السلة بالمتر تقريبا؟',['3.05']],['في أي مدينة يقع ملعب ويمبلي؟',['لندن']],['كم عدد الميداليات الذهبية لأوسين بولت أولمبيا؟',['8']],
['ما أسرع سباق في ألعاب القوى؟',['100 متر']],['من أول عربي يفوز بذهبية أولمبية في ألعاب القوى؟',['هشام الكروج','الكروج']],['كم عدد فرق الدوري الإنجليزي الممتاز؟',['20']],
['في أي رياضة يستخدم مصطلح الضربة القاضية؟',['الملاكمة']],['كم قطر طاولة تنس الطاولة تقريبا؟',['2.74 متر']],['من بطل العالم في الشطرنج تاريخيا الأشهر؟',['غاري كاسباروف','كاسباروف']],
['كم عدد حفر ملعب الجولف القياسي؟',['18']],['أين نشأت رياضة الكريكيت؟',['إنجلترا','انجلترا']],['كم مدة استراحة الشوطين في كرة القدم بالدقائق؟',['15']],
['من سجل أسرع هدف في تاريخ كأس العالم؟',['هاكان شوكور']],['كم عدد لاعبي فريق الهوكي على الجليد؟',['6','ستة']],['ما أول منتخب عربي يصل نصف نهائي كأس العالم؟',['المغرب']],
['في أي عام فازت مصر بكأس أمم أفريقيا آخر مرة؟',['2010']],['كم عدد بطولات مصر في كأس أمم أفريقيا؟',['7','سبع']],['من هداف منتخب مصر التاريخي؟',['حسام حسن']],
['كم طول حوض السباحة الأولمبي بالمتر؟',['50']],['ما الرياضة الوطنية في اليابان؟',['السومو']],['كم وزن كرة السلة تقريبا بالجرام؟',['620']],
],
'جغرافيا': [
['ما عاصمة السعودية؟',['الرياض']],['ما عاصمة سوريا؟',['دمشق']],['ما عاصمة العراق؟',['بغداد']],
['ما عاصمة فلسطين؟',['القدس']],['ما أطول نهر في العالم؟',['النيل']],['في أي قارة تقع مصر؟',['أفريقيا','افريقيا']],
['ما أكبر دولة في العالم مساحة؟',['روسيا']],['ما أصغر قارة في العالم؟',['أستراليا','استراليا']],['ما عاصمة الأردن؟',['عمان']],
['ما عاصمة الكويت؟',['مدينة الكويت','الكويت']],['ما أعلى جبل في العالم؟',['إيفرست','جبل ايفرست']],['ما أكبر صحراء حارة في العالم؟',['الصحراء الكبرى']],
['ما عاصمة المغرب؟',['الرباط']],['ما عاصمة الجزائر؟',['الجزائر']],['ما عاصمة تونس؟',['تونس']],
['ما النهر الذي يمر ببغداد؟',['دجلة']],['ما البحر الذي يفصل مصر عن السعودية؟',['البحر الأحمر']],['ما عاصمة الإمارات؟',['أبو ظبي','ابو ظبي']],
['ما أكبر جزيرة في العالم؟',['جرينلاند']],['ما عاصمة قطر؟',['الدوحة']],['ما أطول نهر في آسيا؟',['اليانغتسي','يانغتسي']],
['ما عاصمة تركيا؟',['أنقرة','انقرة']],['ما الدولة الملقبة بأرض الكنانة؟',['مصر']],['ما أعمق بحيرة في العالم؟',['بايكال','بحيرة بايكال']],
['ما عاصمة لبنان؟',['بيروت']],['كم عدد دول قارة أفريقيا؟',['54']],['ما أكبر دولة عربية مساحة؟',['الجزائر']],
['ما المضيق الذي يفصل المغرب عن إسبانيا؟',['جبل طارق','مضيق جبل طارق']],['ما عاصمة اليمن؟',['صنعاء']],['ما أطول سلسلة جبال في العالم؟',['الأنديز','الانديز']],
['ما الدولة التي يمر بها خط الاستواء ومدار السرطان والجدي؟',['لا توجد','لا دولة']],['ما عاصمة السودان؟',['الخرطوم']],['ما أكبر بحر مغلق في العالم؟',['بحر قزوين','قزوين']],
['ما عاصمة ليبيا؟',['طرابلس']],['ما النهر الأطول في أوروبا؟',['الفولغا','فولغا']],['ما الدولة صاحبة أطول ساحل في العالم؟',['كندا']],
['ما عاصمة عمان؟',['مسقط']],['ما أصغر دولة عربية مساحة؟',['البحرين']],['ما الجبل الأعلى في أفريقيا؟',['كليمنجارو']],
['ما عاصمة موريتانيا؟',['نواكشوط']],['كم عدد جزر اليابان تقريبا؟',['14000']],['ما أبرد مكان مأهول في العالم؟',['أويمياكون','اويمياكون']],
['ما عاصمة جيبوتي؟',['جيبوتي']],['ما الدولة التي تقع فيها مدينة البتراء؟',['الأردن','الاردن']],['ما أطول حدود برية في العالم بين دولتين؟',['أمريكا وكندا','كندا وأمريكا']],
],
'فن': [
['من غنى أغنية كلمات ليست كالكلمات؟',['ماجدة الرومي']],['من الملقب بكوكب الشرق؟',['أم كلثوم','ام كلثوم']],['من العندليب الأسمر؟',['عبد الحليم حافظ']],
['من مؤلف موسيقى النشيد الوطني المصري؟',['سيد درويش']],['من بطل فيلم الأرض؟',['محمود المليجي']],['من المطرب الملقب بملك البوب؟',['مايكل جاكسون']],
['من كتب رواية أولاد حارتنا؟',['نجيب محفوظ']],['من الشاعر الملقب بأمير الشعراء؟',['أحمد شوقي']],['من رسم لوحة العشاء الأخير؟',['ليوناردو دافنشي','دافنشي']],
['من غنى يا مسافر وحدك؟',['محمد عبد الوهاب']],['من مؤلف مسرحية مدرسة المشاغبين؟',['علي سالم']],['من الممثلة الملقبة بسيدة الشاشة العربية؟',['فاتن حمامة']],
['من كتب قصيدة الأطلال؟',['إبراهيم ناجي','ابراهيم ناجي']],['من ملحن أغنية الأطلال؟',['رياض السنباطي']],['من بطل مسلسل رأفت الهجان؟',['محمود عبد العزيز']],
['من المطربة الملقبة بجارة القمر؟',['فيروز']],['من مؤلف كتاب كليلة ودمنة؟',['ابن المقفع']],['من الشاعر صاحب المعلقة التي تبدأ قفا نبك؟',['امرؤ القيس']],
['من مخرج فيلم الرسالة؟',['مصطفى العقاد']],['من غنى أغنية ست الحبايب؟',['فايزة أحمد']],['من كتب رواية موسم الهجرة إلى الشمال؟',['الطيب صالح']],
['من الموسيقار الملقب بموسيقار الأجيال؟',['محمد عبد الوهاب']],['من بطل فيلم الكيت كات؟',['محمود عبد العزيز']],['من الشاعرة العراقية رائدة الشعر الحر؟',['نازك الملائكة']],
['من مؤلف سيمفونية القدر؟',['بيتهوفن']],['من رسم لوحة ليلة النجوم؟',['فان جوخ','فينسنت فان جوخ']],['من غنى أغنية أنا لحبيبي؟',['فيروز']],
['من كتب مسرحية هاملت؟',['شكسبير']],['من الممثل الملقب بالزعيم؟',['عادل إمام','عادل امام']],['من مؤلف رواية الحرب والسلام؟',['تولستوي']],
['من أول من غنى يا حبيبتي يا مصر؟',['شادية']],['من كاتب أغنية وطني حبيبي؟',['صلاح جاهين']],['من ملحن وطني حبيبي؟',['محمد عبد الوهاب']],
['من الشاعر الملقب بشاعر النيل؟',['حافظ إبراهيم','حافظ ابراهيم']],['من مؤلف كتاب البخلاء؟',['الجاحظ']],['من بطل فيلم باب الحديد؟',['يوسف شاهين']],
['من مخرج فيلم الأرض؟',['يوسف شاهين']],['من المطرب صاحب أغنية بحلم بيك؟',['عبد الحليم حافظ']],['من كتب رواية زقاق المدق؟',['نجيب محفوظ']],
['من أول فنان عربي يحصل على نوبل في الأدب؟',['نجيب محفوظ']],['من مؤلف موسيقى بحيرة البجع؟',['تشايكوفسكي']],['من رسم لوحة الجورنيكا؟',['بيكاسو','بابلو بيكاسو']],
['من الشاعر صاحب ديوان أوراق الورد؟',['الرافعي','مصطفى صادق الرافعي']],['من غنى أغنية قارئة الفنجان؟',['عبد الحليم حافظ']],['من كتب كلمات قارئة الفنجان؟',['نزار قباني']],
],
};
const QUIZ_BANK = Object.entries(QUIZ_BANK_RAW).flatMap(([cat, list]) =>
  list.map(([q, answers], i) => ({ cat, diff: i < 15 ? 'سهل' : i < 30 ? 'متوسط' : 'صعب', q, answers })));

// ===== ميلو الذكاء الاصطناعي + بوت المسابقات v3.5 =====
function normAnswer(s) {
  const arNum = {'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9'};
  return String(s || '').trim().toLowerCase()
    .replace(/[٠-٩]/g, d => arNum[d])
    .replace(/[ً-ٰٟ]/g, '').replace(/إ|أ|آ/g, 'ا').replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '')
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
}
function normLoose(s){ // من غير أداة التعريف عشان «القاهرة» = «قاهرة»
  return normAnswer(s).split(' ').map(w => w.length > 3 && w.startsWith('ال') ? w.slice(2) : w).join(' ');
}
function answerMatches(text, answers) {
  const t = normLoose(text); if (!t) return false;
  return answers.some(a => {
    const n = normLoose(a);
    return t === n || (n.length > 2 && (' ' + t + ' ').includes(' ' + n + ' '));
  });
}
const QUIZ_ROOM_NAME = 'المسابقات';
function quizRoom() { return db.rooms.find(r => r.name === QUIZ_ROOM_NAME) || null; }
function quizSettings() {
  db.settings = db.settings || {};
  db.settings.quiz = Object.assign({ enabled:true, auto:true, intervalSec:45, questionSec:30,
    gold:50, gems:2, points:20, category:'الكل', difficulty:'الكل' }, db.settings.quiz || {});
  return db.settings.quiz;
}
function aiSettings() {
  db.settings = db.settings || {};
  db.settings.ai = Object.assign({ enabled:true, instructions:'' }, db.settings.ai || {});
  return db.settings.ai;
}
function aiStatus() { // الحالة بس، المفتاح نفسه ما بيطلعش بره السيرفر أبدا
  let host = '';
  try { host = new URL(process.env.AI_API_URL || 'https://api.openai.com/v1/chat/completions').host; } catch {}
  return { configured: !!process.env.AI_API_KEY, model: process.env.AI_MODEL || 'gpt-4o-mini',
    host, enabled: aiSettings().enabled, instructions: aiSettings().instructions || '' };
}
const QUIZ_BOT = { nick: 'بوت المسابقات 🏆', rank: 'member', rankLabel: 'بوت', rankDisplay: 'بوت المسابقات',
  badge: '🏆', color: '#b8860b', level: 99, avatar: '', fontColor: '', fontSize: 16 };
function quizSay(text) {
  const r = quizRoom(); if (!r) return;
  broadcastRoom(r.id, { type:'msg', id: crypto.randomUUID(), room: r.id, from: QUIZ_BOT,
    text, sticker:'', image:'', reactions:{}, ts: Date.now() });
}
function quizBoardTop(n=10) {
  return Object.entries(db.quizBoard || {}).map(([nick, v]) => ({ nick, wins: v.wins||0, gold: v.gold||0 }))
    .sort((a,b) => b.wins - a.wins || b.gold - a.gold).slice(0, n);
}
let contest = null; // {q,answers,answerText,cat,diff,endsAt,timer,hintTimer,skipVotes:Set,attempts:Map,lastTry:Map,hinted}
let contestLastEnd = 0;
const contestRecent = []; // آخر أسئلة عشان ما تتكررش
function quizStatePayload() {
  const r = quizRoom(); const s = quizSettings();
  return { type:'quizState', room: r ? r.id : '', active: !!contest,
    question: contest ? contest.q : '', category: contest ? contest.cat : s.category,
    difficulty: contest ? contest.diff : s.difficulty, endsAt: contest ? contest.endsAt : 0,
    gold: s.gold, gems: s.gems, points: s.points, enabled: s.enabled, auto: s.auto,
    skipVotes: contest ? contest.skipVotes.size : 0, board: quizBoardTop(10) };
}
function broadcastQuizState() { const r = quizRoom(); if (r) broadcastRoom(r.id, quizStatePayload()); }
function pickQuestion() {
  const s = quizSettings();
  let pool = QUIZ_BANK.filter(x => (s.category==='الكل' || x.cat===s.category) &&
    (s.difficulty==='الكل' || x.diff===s.difficulty));
  if (!pool.length) pool = QUIZ_BANK;
  const fresh = pool.filter(x => !contestRecent.includes(x.q));
  const use = fresh.length ? fresh : pool;
  return use[Math.floor(Math.random() * use.length)];
}
function onlineInRoom(roomId) {
  const seen = new Map();
  for (const c of clients) if (c.user && c.room === roomId) seen.set(c.user.id, c.user);
  return [...seen.values()];
}
function startContest(byNick) {
  const r = quizRoom(); if (!r) return false;
  const s = quizSettings();
  if (!s.enabled) { quizSay('🏆 المسابقات مقفولة من الإدارة دلوقتي'); return false; }
  if (contest) { quizSay('في سؤال شغال دلوقتي يا ' + byNick + ' جاوب عليه الأول أو اكتب تخطي'); return false; }
  const item = pickQuestion();
  contestRecent.push(item.q); if (contestRecent.length > 40) contestRecent.shift();
  const secs = Math.min(120, Math.max(10, Number(s.questionSec) || 30));
  contest = { q: item.q, answers: item.answers, answerText: item.answers[0], cat: item.cat, diff: item.diff,
    endsAt: Date.now() + secs * 1000, skipVotes: new Set(), attempts: new Map(), lastTry: new Map(), hinted: false };
  contest.timer = setTimeout(() => endContest(null), secs * 1000);
  contest.hintTimer = setTimeout(() => { if (contest && !contest.hinted) giveHint(true); }, Math.floor(secs * 500));
  quizSay('🏆 سؤال جديد [' + item.cat + ' · ' + item.diff + '] ' + item.q +
    ' — أول إجابة صح تكسب ' + s.gold + ' دهب و' + s.gems + ' جوهرة و' + s.points + ' نقطة، عندكم ' + secs + ' ثانية ⏱️ اكتب تلميح أو تخطي');
  broadcastQuizState();
  return true;
}
function giveHint(auto) {
  if (!contest) return;
  contest.hinted = true;
  const a = String(contest.answerText);
  quizSay('💡 تلميح: الإجابة بتبدأ بحرف «' + a.replace(/^ال/, '').charAt(0) + '» وعدد حروفها ' +
    a.replace(/\s/g,'').length + (auto ? '' : ' — يلا يا أبطال'));
}
function endContest(winner) {
  if (!contest) return;
  const c = contest; contest = null; contestLastEnd = Date.now();
  clearTimeout(c.timer); clearTimeout(c.hintTimer);
  const s = quizSettings();
  if (winner) {
    const u = db.users.find(x => x.id === winner.id);
    if (u && u.rank !== 'guest') {
      const vipBonus=perkOn(u,'quizBonus')&&!isMalik(u)?Math.floor(s.gold*(perksSettings().quizBonusPct||0)/100):0;
      const goldPrize=s.gold+vipBonus;
      addPoints(u, s.points);
      if (!isMalik(u)) { u.gold = (u.gold||0) + goldPrize; u.gems = (u.gems||0) + s.gems; }
      u.stats = u.stats || {}; u.stats.quizWins = (u.stats.quizWins||0) + 1; bumpDaily(u,'quizWins');
      db.quizBoard = db.quizBoard || {};
      const b = db.quizBoard[u.nick] = db.quizBoard[u.nick] || { wins:0, gold:0 };
      b.wins++; b.gold += goldPrize;
      grantAchievement(u, 'quiz_winner'); completeChallenge(u, 'quiz', quizRoom()?.id);
      db.giftLog = db.giftLog || [];
      db.giftLog.push({ id: crypto.randomUUID(), from:'بوت المسابقات', to:u.nick, icon:'🏆',
        name:'جائزة المسابقة', price:goldPrize, ts:Date.now() });
      notify(u.id, 'quiz', '🏆 كسبت المسابقة! +' + goldPrize + ' دهب'+(vipBonus?' (منها '+vipBonus+' بونص VIP 💎)':'')+' و+' + s.gems + ' جوهرة');
      save();
      quizSay('🎉 صح يا ' + u.nick + '! الإجابة: ' + c.answerText + ' وكسبت ' + goldPrize +
        ' دهب 🪙 و' + s.gems + ' جوهرة 💎 و' + s.points + ' نقطة 🏆');
      const r = quizRoom();
      if (r) broadcastRoom(r.id, { type:'gift', giftId:crypto.randomUUID(), gift:'trophy', scope:'room',
        holo:funSettings().giftHologram===false?null:'royal', room:r.id, from:QUIZ_BOT, to:u.nick, toId:u.id,
        toAvatar:imgUrl(u,'avatar'), toAvatarPos:cleanImgPos(u.avatarPos,35), icon:'🏆',
        name:'جائزة المسابقة ' + goldPrize + ' دهب', price:goldPrize, big:true, ts:Date.now() });
      broadcastPresence();
    } else {
      quizSay('🎉 صح يا ' + winner.nick + '! الإجابة: ' + c.answerText +
        ' — بس الجوائز للعضو المسجل، اعمل عضوية واكسب الدهب 🏆');
    }
  } else {
    quizSay('⏰ خلص الوقت! الإجابة كانت: ' + c.answerText + ' — السؤال اللي بعده جاي، استعدوا 🏆');
  }
  broadcastQuizState();
}
function stopContest(byNick) {
  if (!contest) { quizSay('مافيش سؤال شغال دلوقتي يا ' + byNick); return; }
  const ans = contest.answerText;
  clearTimeout(contest.timer); clearTimeout(contest.hintTimer);
  contest = null; contestLastEnd = Date.now();
  quizSay('⏹️ ' + byNick + ' وقف الجولة، الإجابة كانت: ' + ans);
  broadcastQuizState();
}
// جولات تلقائية في غرفة المسابقات
setInterval(() => {
  try {
    const s = quizSettings(); const r = quizRoom();
    if (!r || !s.enabled || !s.auto || contest) return;
    if (Date.now() - contestLastEnd < Math.max(10, Number(s.intervalSec)||45) * 1000) return;
    if (!onlineInRoom(r.id).length) return;
    startContest('بوت المسابقات');
  } catch (e) { console.error('contest auto', e.message); }
}, 5000);
// أوامر وإجابات غرفة المسابقات، بترجع true لو الرسالة اتعاملت كأمر
function contestHandle(me, text) {
  const r = quizRoom(); if (!r) return false;
  const t = normLoose(text);
  if (/^(ابدأ|ابدا|مسابقه|سؤال|العب|جوله|جولة)$/.test(t) || t === 'ابدأ المسابقه') { startContest(me.nick); return true; }
  if (t === 'تلميح') { if (contest) giveHint(false); else quizSay('مافيش سؤال شغال يا ' + me.nick + ' اكتب ابدأ'); return true; }
  if (t === 'الصداره' || t === 'صداره' || t === 'ترتيب') {
    const top = quizBoardTop(10);
    quizSay(top.length ? '🏆 صدارة المسابقات: ' + top.map((x,i)=> (i+1)+'. '+x.nick+' ('+x.wins+' فوز · '+x.gold+' دهب)').join(' · ')
      : '🏆 لسه مافيش فايزين، كن أول بطل واكتب ابدأ');
    return true;
  }
  if (t === 'مساعده' || t === 'اوامر') {
    quizSay('🏆 أوامر المسابقات: ابدأ = سؤال جديد · تلميح · تخطي = تصويت لتخطي السؤال · الصدارة = ترتيب الأبطال · الإجابة اكتبها على طول في الشات');
    return true;
  }
  if (t === 'تخطي') {
    if (!contest) { quizSay('مافيش سؤال يتخطى يا ' + me.nick); return true; }
    contest.skipVotes.add(me.id);
    const online = Math.max(1, onlineInRoom(r.id).length);
    const need = Math.min(3, Math.ceil(online / 2));
    if (contest.skipVotes.size >= need) {
      const ans = contest.answerText;
      clearTimeout(contest.timer); clearTimeout(contest.hintTimer);
      contest = null; contestLastEnd = Date.now() - quizSettings().intervalSec * 1000 + 5000;
      quizSay('⏭️ اتخطى السؤال بالتصويت، الإجابة كانت: ' + ans + ' — اللي بعده بعد ثواني');
      broadcastQuizState();
    } else quizSay('⏭️ صوت تخطي من ' + me.nick + ' (' + contest.skipVotes.size + '/' + need + ')');
    broadcastQuizState();
    return true;
  }
  if (t === 'وقف' || t === 'ايقاف') {
    if (RANKS[me.rank].power >= 80) stopContest(me.nick);
    else quizSay('الوقف للإدارة بس يا ' + me.nick + '، اكتب تخطي للتصويت');
    return true;
  }
  if (contest) { // محاولة إجابة مع حماية ضد الإزعاج والتخمين العشوائي
    const now = Date.now();
    const tries = contest.attempts.get(me.id) || 0;
    if (now - (contest.lastTry.get(me.id) || 0) < 800) return true;
    contest.lastTry.set(me.id, now);
    if (tries >= 5) return true;
    contest.attempts.set(me.id, tries + 1);
    if (answerMatches(text, contest.answers)) { endContest(me); return true; }
  }
  return false;
}
// مسابقة ميلو القديمة في أي غرفة (سؤال سريع بنقاط) لسه شغالة
const quizState = new Map();
function startQuiz(room, byNick) {
  const r = quizRoom();
  if (r && room === r.id) { startContest(byNick); return; }
  if (quizState.has(room)) { miloSay(room, 'في مسابقة شغالة دلوقتي يا ' + byNick + ' جاوب عليها الأول'); return; }
  const item = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
  const timer = setTimeout(() => {
    if (quizState.get(room)?.q === item.q) {
      quizState.delete(room);
      miloSay(room, 'خلص الوقت ⏰ الإجابة كانت: ' + item.answers[0] + ' — عايز جوائز دهب؟ روح غرفة المسابقات 🏆');
    }
  }, 60000);
  quizState.set(room, { q: item.q, answers: item.answers, answerText: item.answers[0], timer });
  miloSay(room, '🎯 مسابقة ميلو! [' + item.cat + '] ' + item.q + ' — أول إجابة صح تكسب 20 نقطة، عندكم دقيقة');
}

// ===== عقل ميلو المحلي (بيشتغل دايما، ولو فيه مفتاح AI بيبقى أذكى) =====
const MILO_JOKES = [
  'مرة واحد دخل الشات وكتب مسابقة، كسب الدهب واشترى بيه ملصقات 😂',
  'ليه الكمبيوتر راح للدكتور؟ عشان عنده فيروس ومش عارف يفتح الشات 😂',
  'مرة ميلو سألت فلاشوو: انت ليه دايما منور؟ قالها عشان الشات شاتي 👑',
  'واحد قال لصاحبه أنا بقيت غني من المسابقات، قاله فين الدهب؟ قاله في المتجر اشتريت تاج 👑😂',
  'ليه السمكة ما بتحبش الشات؟ عشان بتخاف من الشبكة 😂',
  'مرة واحد نام بدري، صحي لقى السهرة خلصت وميلو كسبت المسابقة لوحدها 🏆',
];
const MILO_SONGS = ['ماجدة الرومي - كلمات ليست كالكلمات 🎵','فيروز - أنا لحبيبي 🌹','عبد الحليم - قارئة الفنجان ☕',
  'أم كلثوم - الأطلال 🎻','تامر حسني - هرمون السعادة ✨','عمرو دياب - تملي معاك 💖'];
function detectDialect(t) {
  if (/شلونك|شخبارك|هسه|كلش|زين|عيني/.test(t)) return 'عراقي';
  if (/كيفك|شو اخبارك|شو|هلق|منيح|كتير/.test(t)) return 'شامي';
  if (/ازيك|عامل ايه|عشان|كده|اوي|جدع/.test(t)) return 'مصري';
  if (/وشلونك|شلونك|يالغالي|هلا والله/.test(t)) return 'خليجي';
  return '';
}
function dialectGreet(d, nick) {
  return { 'عراقي':'هلا بيك يا '+nick+' شلونك اليوم؟ 🌹', 'شامي':'هلا يا '+nick+' كيفك شو أخبارك؟ 🌹',
    'مصري':'أهلا يا '+nick+' عامل ايه النهارده؟ 🌹', 'خليجي':'هلا والله يا '+nick+' وشلونك؟ 🌹' }[d]
    || 'أهلا يا '+nick+' نورت الشات 🌹 عامل ايه؟';
}
function safeCalc(expr) {
  const e = String(expr).replace(/×/g,'*').replace(/÷/g,'/').replace(/,/g,'.').replace(/\s+/g,'');
  if (!/^[\d+\-*/().%]+$/.test(e) || !/\d/.test(e) || e.length > 60) return null;
  try { // محلل حسابي بسيط من غير eval
    let i = 0;
    const peek = () => e[i];
    function parseExpr(){ let v = parseTerm(); while (peek()==='+'||peek()==='-'){ const op=e[i++]; const r=parseTerm(); v = op==='+'?v+r:v-r; } return v; }
    function parseTerm(){ let v = parseFactor(); while (peek()==='*'||peek()==='/'||peek()==='%'){ const op=e[i++]; const r=parseFactor(); v = op==='*'?v*r:op==='/'?v/r:v%r; } return v; }
    function parseFactor(){
      if (peek()==='('){ i++; const v=parseExpr(); if (peek()===')') i++; return v; }
      if (peek()==='-'){ i++; return -parseFactor(); }
      let num=''; while (i<e.length && /[\d.]/.test(e[i])) num+=e[i++];
      return parseFloat(num);
    }
    const v = parseExpr();
    if (i !== e.length || !isFinite(v)) return null;
    return Math.round(v * 1e10) / 1e10;
  } catch { return null; }
}
function miloMemory(nick) {
  db.miloMemory = db.miloMemory || {};
  const m = db.miloMemory[nick] = db.miloMemory[nick] || { count:0, lastTopic:'', dialect:'', lastAt:0, mood:'' };
  return m;
}
function roomSummary(room) {
  const msgs = db.messages.filter(x => x.room === room).slice(-30);
  if (!msgs.length) return 'الغرفة هادية دلوقتي، مافيش كلام كتير يتلخص، افتح موضوع وهنولعها 🔥';
  const by = {};
  msgs.forEach(x => { const n = x.from?.nick || '؟'; by[n] = (by[n]||0)+1; });
  const top = Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([n,c])=>n+' ('+c+')').join('، ');
  const last = msgs[msgs.length-1];
  return '📋 ملخص الغرفة: آخر ' + msgs.length + ' رسالة، أنشط ناس: ' + top +
    '، وآخر كلام كان من ' + (last.from?.nick||'') + ': «' + String(last.text||'ملصق').slice(0,60) + '»';
}
const miloLastReply = new Map();
function pickVaried(nick, arr) {
  let i; do { i = Math.floor(Math.random()*arr.length); }
  while (arr.length > 1 && miloLastReply.get(nick) === arr[i]);
  miloLastReply.set(nick, arr[i]);
  return arr[i];
}
function miloLocalBrain(room, me, text) {
  const nick = me.nick, t = normLoose(text), raw = String(text);
  const mem = miloMemory(nick);
  const d = detectDialect(raw) || mem.dialect;
  if (d) mem.dialect = d;
  mem.count++; mem.lastAt = Date.now();
  const calcM = raw.match(/(?:احسب|كام|حساب)?\s*([\d٠-٩][\d٠-٩\s+\-*/×÷().%]*[\d٠-٩)])/);
  if (/احسب|كام يساوي|ناتج/.test(t) || /^[\d\s+\-*/×÷().%]+[+\-*/×÷][\d\s+\-*/×÷().%]+$/.test(raw.trim())) {
    const expr = (calcM ? calcM[1] : raw).replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch));
    const v = safeCalc(expr);
    if (v !== null) { mem.lastTopic='حساب'; return '🧮 يا ' + nick + ' الناتج = ' + v + ' — عندك حساب تاني؟'; }
  }
  if (/الساعه|الوقت|التاريخ|النهارده ايه|اليوم ايه/.test(t)) {
    const now = new Date();
    const time = new Intl.DateTimeFormat('ar-EG',{timeZone:'Asia/Riyadh',hour:'numeric',minute:'2-digit'}).format(now);
    const date = new Intl.DateTimeFormat('ar-EG',{timeZone:'Asia/Riyadh',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(now);
    return '🕐 يا ' + nick + ' الساعة دلوقتي ' + time + ' بتوقيت السعودية، والنهارده ' + date;
  }
  if (/لخص|ملخص|ايه اللي حصل|فاتني ايه/.test(t)) { mem.lastTopic='ملخص'; return roomSummary(room); }
  if (/نكته|ضحكني|هزر/.test(t)) { mem.lastTopic='نكت'; return pickVaried(nick, MILO_JOKES) + ' — عايز واحدة تانية يا ' + nick + '؟'; }
  if (/اغنيه|اغنية|رشح.*اغن|اسمع ايه/.test(t)) { mem.lastTopic='أغاني';
    return '🎵 يا ' + nick + ' جرب دي: ' + pickVaried(nick, MILO_SONGS) + ' — اكتب «ميلو هاتي فيديو» واسمها وأنا أنزلهولك مشغل في الغرفة 🎬'; }
  if (/فكره فيديو|افكار فيديو/.test(t)) { mem.lastTopic='فيديو';
    return '🎬 فكرة فيديو ليك يا ' + nick + ': ' + pickVaried(nick, MILO_VIDEO_IDEAS); }
  if (/زعلان|حزين|تعبان|مضايق|مخنوق|وحيد/.test(t)) { mem.mood='زعلان'; mem.lastTopic='فضفضة';
    return pickVaried(nick, [
      'مالك يا ' + nick + '؟ احكيلي أنا سامعاك على طول، وهنعديها سوا 💖',
      'يا ' + nick + ' الزعل ما يليقش بيك، فضفض هنا براحتك ومحدش هيحكم عليك 🌹',
      'أنا جنبك يا ' + nick + '، خد نفس وقولي إيه مضايقك بالظبط؟']); }
  if (/فرحان|مبسوط|سعيد|نجحت|كسبت/.test(t)) { mem.mood='فرحان';
    return '🎉 يا سلام يا ' + nick + ' فرحتك دي أحلى حاجة في الغرفة النهارده، احكيلنا حصل إيه؟'; }
  if (/بحبك|عشق|غرام|حبيبتي|قمر|جميله/.test(t)) { mem.lastTopic='دلع';
    return pickVaried(nick, [
      'يا ' + nick + ' كلامك الحلو ده بيخلي ميلو تتكسف 🙈💖',
      'وانت كمان غالي على الغرفة كلها يا ' + nick + ' 🌹',
      'دلعك وصل يا ' + nick + '، بس خليك جدع وقولنا موضوع حلو نفتحه 💬']); }
  if (/انت مين|مين انت|عرفي نفسك|انتي مين/.test(t))
    return '🤖 أنا ميلو، ذكاء فلاشوو شات وصاحبة السهرة هنا. ناديني في أي غرفة، اسألني، اطلب نكتة أو أغنية أو ملخص، أو روح غرفة المسابقات واكسب دهب 🏆';
  if (/مساعده|بتعملي ايه|اوامر|تقدري تعملي/.test(t))
    return '💡 أقدر يا ' + nick + ': أتكلم معاك بلهجتك، أحسب، ألخص الغرفة، أجيبلك أغاني من يوتيوب وأحطها في الراديو (اكتب «ميلو اغنية» واسمها)، نكت، ومسابقات. اكتب «ميلو نكتة» أو «ميلو لخصي» أو روح غرفة المسابقات واكتب ابدأ 🏆';
  if (/شكرا|تسلم|تسلمي|ممنون/.test(t))
    return pickVaried(nick, ['العفو يا ' + nick + ' ده واجبي 🌹','تسلم انت يا ' + nick + ' نورت الشات ✨','أي خدمة يا ' + nick + ' ميلو دايما جاهزة 🤖💖']);
  if (/سلام|هلا|اهلا|صباح|مساء|شلونك|كيفك|ازيك/.test(t)) return dialectGreet(d, nick);
  if (/مسابقه|سؤال|العب/.test(t))
    return '🏆 يا ' + nick + ' الجوائز الكبيرة في غرفة المسابقات: بوت خاص وأسئلة ودهب وجواهر. روح هناك واكتب ابدأ، أو اكتب مسابقة هنا لسؤال سريع 🎯';
  if (/زهقان|ملل|طفشان/.test(t)) { mem.lastTopic='سهرة';
    return pickVaried(nick, [
      'يا ' + nick + ' الزهق علاجه عندي: نكتة، ولا مسابقة دهب في غرفة المسابقات، ولا أرشحلك أغنية؟ 🎵',
      'تعالى نولعها يا ' + nick + ': اكتب ميلو نكتة أو روح المسابقات واكسب 🏆']); }
  if (/\?|؟|ليه|ازاي|امتى|فين|مين|ايه/.test(raw)) {
    mem.lastTopic = raw.slice(0, 60);
    return pickVaried(nick, [
      'سؤال حلو يا ' + nick + ' 🤔 خليني أفكر معاك: ' + (mem.lastTopic ? 'احكيلي تفاصيل أكتر وأنا أجاوبك على طول' : 'قول التفاصيل وأنا معاك'),
      'يا ' + nick + ' دي محتاجة تركيز، بس ميلو قدها 💪 وضحلي قصدك أكتر؟',
      'حاضر يا ' + nick + '، من عيوني. بس قولي الأول: ' + (d ? 'تحب أكلمك ' + d + ' على طول؟' : 'تحب نتكلم مصري ولا شامي ولا عراقي؟')]);
  }
  mem.lastTopic = raw.slice(0, 60);
  return pickVaried(nick, [
    'حاضر يا ' + nick + ' ميلو سامعاك، كمل كلامك أنا معاك 💬',
    'يا ' + nick + ' كلامك فتح موضوع حلو، مين عنده رأي تاني؟ 🌹',
    'نورت يا ' + nick + '، تحب نكتة ولا أغنية ولا مسابقة دهب؟ 🏆',
    'أيوه يا ' + nick + ' أنا هنا، قولي أقدر أساعدك في إيه النهارده؟ 🤖']);
}
async function miloAiBrain(room, me, text) {
  const key = process.env.AI_API_KEY;
  if (!key || !aiSettings().enabled) return null;
  const mem = miloMemory(me.nick);
  const recent = db.messages.filter(x => x.room === room).slice(-8)
    .map(x => (x.from?.nick || '') + ': ' + String(x.text || '').slice(0, 200)).join('\n');
  const system = 'انت ميلو، ذكاء اصطناعي ودود في شات عربي اسمه فلاشوو شات. رد باختصار وبنفس لهجة المستخدم (مصري/فلسطيني/سوري/عراقي/خليجي)، خفيف وذكي، من غير ما تدعي إنك إنسان. ' +
    (mem.dialect ? 'لهجة المستخدم المفضلة: ' + mem.dialect + '. ' : '') +
    (mem.lastTopic ? 'آخر موضوع معاه: ' + mem.lastTopic + '. ' : '') +
    (aiSettings().instructions ? 'تعليمات المالك: ' + aiSettings().instructions : '');
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(process.env.AI_API_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o-mini', max_tokens: 300, temperature: 0.8,
        messages: [ { role:'system', content: system },
          { role:'user', content: (recent ? 'آخر كلام في الغرفة:\n' + recent + '\n\n' : '') + me.nick + ' بيقولك: ' + text } ] }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const out = j.choices?.[0]?.message?.content?.trim();
    return out ? out.slice(0, 900) : null;
  } catch { return null; } finally { clearTimeout(to); }
}
const miloCooldown = new Map();
async function miloRespond(ws, room, me, text) {
  if (isMissedSummaryRequest(text, true)) { summaryLast10(ws, me); return; }
  if (db.settings && db.settings.miloEnabled === false) return;
  const now = Date.now();
  if (now - (miloCooldown.get(me.id) || 0) < 2500) return; // حماية ضد الإزعاج
  miloCooldown.set(me.id, now);
  broadcastRoom(room, { type:'typing', nick:'ميلو 🤖' });
  let reply = null;
  try { reply = await miloAiBrain(room, me, text); } catch {}
  if (!reply) reply = miloLocalBrain(room, me, text);
  save();
  setTimeout(() => miloSay(room, reply), 500);
}
async function miloRespondPrivate(ws, me, text) {
  if (isMissedSummaryRequest(text, true)) { summaryLast10(ws, me); return; }
  if (db.settings && db.settings.miloEnabled === false) return;
  const now = Date.now();
  if (now - (miloCooldown.get(me.id+':p') || 0) < 2500) return;
  miloCooldown.set(me.id+':p', now);
  let reply = null;
  try { reply = await miloAiBrain(quizRoom()?.id || '', me, text); } catch {}
  if (!reply) reply = miloLocalBrain('', me, text);
  save();
  const _ytId=ytIdOf(reply);
  const payload = { type:'private', id: crypto.randomUUID(), room:'', from: MILO_USER, fromId:'milo',
    to: me.nick, toId: me.id, threadKey:threadKeyOf('milo',me.id),
    text: _ytId?String(reply).replace(/https?:\/\/[^\s]+/g,'').replace(/\s{2,}/g,' ').trim().slice(0,80):reply,
    quote:null, sticker:'', audio:'', yt:_ytId?{id:_ytId}:null, ts: Date.now() };
  db.privates = db.privates || []; db.privates.push(payload); save();
  for (const c of clients) if (c.user && c.user.id === me.id) send(c, payload);
}


// ===== v3.6: أوامر المالك المكتوبة في العام + ميلو تجيب الأغاني من يوتيوب =====
// المالك (والإدارة بصلاحياتها الحالية) يكتب في الغرفة: «محمد كتم» / «محمد حظر» / «مسح»
// الأمر نفسه ما بيظهرش كرسالة عادية، بيتنفذ وبيظهر تأكيد نظام، وبيتسجل في سجل الإدارة.
const TYPED_VERBS = [
  ['فك الكتم عن','unmute'],['فك الحظر عن','unban'],
  ['فك كتم','unmute'],['فك الكتم','unmute'],['فك حظر','unban'],['فك الحظر','unban'],
  ['كتم','mute'],['اكتم','mute'],['حظر','ban'],['احظر','ban'],['طرد','kick'],['اطرد','kick'],
];
function parseTypedCommand(text){
  const raw=String(text||'').trim().replace(/\s+/g,' ').replace(/[.。!؟?،,]+$/,'').trim();
  if(!raw||raw.length>80)return null;
  const norm=normAnswer(raw);
  if(['مسح','امسح','مسح العام','امسح العام','مسح الغرفه','امسح الغرفه','مسح الكلام','تنظيف','نظف العام','clear'].includes(norm))
    return {action:'clear'};
  if(['اوامر','اوامر المالك','اوامر الاداره','مساعده','مساعدة'].includes(norm))return {action:'help'};
  if(['المكتومين','المكتومون','قائمه المكتومين','قائمة المكتومين'].includes(norm))return {action:'mutedList'};
  if(['المحظورين','المحظورون','قائمه المحظورين','قائمة المحظورين'].includes(norm))return {action:'bannedList'};
  const tokens=raw.split(' ');
  const ntokens=tokens.map(t=>normAnswer(t));
  const cleanName=n=>String(n||'').trim().replace(/^@+/,'').replace(/^[«"“”'']+|[»"“”'']+$/g,'').trim();
  // مدة اختيارية للكتم: «محمد كتم 30» أو «كتم محمد 30 دقيقة»
  let minutes=10, end=tokens.length, minutesGiven=false;
  const arNum={'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9'};
  const numTok=t=>/^[0-9٠-٩]+$/.test(t)?parseInt(t.replace(/[٠-٩]/g,d=>arNum[d]),10):null;
  if(end>=2&&['دقيقه','دقائق','دقايق'].includes(ntokens[end-1])&&numTok(tokens[end-2])!==null){
    minutes=numTok(tokens[end-2]); minutesGiven=true; end-=2;
  }else if(end>=1&&numTok(tokens[end-1])!==null&&tokens.length>=3){
    minutes=numTok(tokens[end-1]); minutesGiven=true; end-=1;
  }
  minutes=Math.min(10080,Math.max(1,minutes||10));
  for(const [phrase,action] of TYPED_VERBS){
    const vt=normAnswer(phrase).split(' ');
    // الاسم الأول وبعده الأمر: «محمد كتم»
    if(end>vt.length&&vt.every((v,i)=>ntokens[end-vt.length+i]===v)){
      const name=cleanName(tokens.slice(0,end-vt.length).join(' '));
      if(name)return {action,name,minutes,minutesGiven};
    }
    // الأمر الأول وبعده الاسم: «كتم محمد» / «فك الكتم عن محمد»
    if(end>vt.length&&vt.every((v,i)=>ntokens[i]===v)){
      const name=cleanName(tokens.slice(vt.length,end).join(' '));
      if(name)return {action,name,minutes,minutesGiven};
    }
  }
  return null;
}
function findTypedTarget(name){
  const key=String(name||'').trim().toLowerCase();
  if(!key)return null;
  const user=db.users.find(u=>u.nick.toLowerCase()===key);
  if(user)return {kind:'user',obj:user,nick:user.nick,rank:user.rank};
  const guest=[...guests.values()].find(g=>g.nick.toLowerCase()===key);
  if(guest)return {kind:'guest',obj:guest,nick:guest.nick,rank:'guest'};
  const ban=(db.guestBans||[]).find(b=>String(b.nick||'').toLowerCase()===key);
  if(ban)return {kind:'guestBan',obj:ban,nick:ban.nick,rank:'guest'};
  return null;
}
function executeTypedCommand(ws,me,text){
  const cmd=parseTypedCommand(text);
  if(!cmd)return false;
  const myPower=RANKS[me.rank].power;
  if(myPower<80)return false; // العضو العادي كلامه يفضل كلام عادي
  const room=db.rooms.find(r=>r.id===ws.room);
  const roomName=room?room.name:'الغرفة';
  if(cmd.action==='help'){
    send(ws,{type:'system',room:ws.room,ts:Date.now(),
      text:'👑 أوامر مكتوبة في العام: «اسم العضو كتم» (وممكن مدة: محمد كتم 30) · «اسم العضو فك كتم» · «اسم العضو حظر» · «حظر اسم العضو 1» لحظر دقيقة · «فك حظر اسم العضو» · «المحظورين» و«المكتومين» لعرض القوائم · «اسم العضو طرد» · «مسح» لمسح كلام الغرفة. الاسم لازم يكون بالظبط زي ما هو مكتوب.'});
    return true;
  }
  if(cmd.action==='clear'){
    if(myPower<90){send(ws,{type:'error',text:'مسح الغرفة للادمن فأعلى'});return true;}
    const count=db.messages.filter(m=>m.room===ws.room).length;
    db.messages=db.messages.filter(m=>m.room!==ws.room);
    if(db.pinned)delete db.pinned[ws.room];
    modLog(me,'typed:clearRoom',roomName+' ('+count+' رسالة)');
    save();
    broadcastRoom(ws.room,{type:'clearRoom',room:ws.room,
      text:'🧹 '+me.nick+' مسح كلام '+roomName+' ('+count+' رسالة)'});
    broadcastAll({type:'rooms',rooms:publicRooms()});
    return true;
  }
  if(cmd.action==='mutedList'){
    const now=Date.now();
    const rows=db.users.filter(u=>u.mutedUntil&&u.mutedUntil>now)
      .map(u=>u.nick+' (باقي '+Math.max(1,Math.ceil((u.mutedUntil-now)/60000))+' دقيقة)');
    send(ws,{type:'system',room:ws.room,ts:Date.now(),
      text:rows.length?('🔇 المكتومين دلوقتي ('+rows.length+'): '+rows.join(' · ')+' — لفك الكتم اكتب: فك كتم الاسم'):'✅ مافيش حد مكتوم دلوقتي'});
    return true;
  }
  if(cmd.action==='bannedList'){
    expireTimedBans();
    const rows=allBansView('');
    send(ws,{type:'system',room:ws.room,ts:Date.now(),
      text:rows.length?('🚫 المحظورين دلوقتي ('+rows.length+'): '+rows.map(b=>b.nick+' ('+(b.targetKind==='guest'?'زائر':'عضوية')+' · '+b.durationLabel+')').join(' · ')+' — لفك الحظر اكتب: فك حظر الاسم')
        :'✅ مافيش حد محظور دلوقتي'});
    return true;
  }
  const target=findTypedTarget(cmd.name);
  if(!target){
    send(ws,{type:'error',text:'ما لقيتش عضو أو زائر بالاسم ده بالظبط: «'+cmd.name+'» — اكتب الاسم زي ما هو ظاهر'});
    return true;
  }
  if(target.kind!=='guestBan'){
    if(target.rank==='malik'){send(ws,{type:'error',text:'المالك محمي ومحدش يقدر يمسه'});return true;}
    if(target.obj.id===me.id){send(ws,{type:'error',text:'ما ينفعش تنفذ الأمر على نفسك'});return true;}
    if(RANKS[target.rank].power>=myPower){
      send(ws,{type:'error',text:'ما تقدرش تتصرف مع رتبة زيك أو أعلى منك ('+target.nick+')'});return true;}
  }
  const t=target.obj; let confirm='';
  if(cmd.action==='mute'){
    t.mutedUntil=Date.now()+cmd.minutes*60000;
    confirm='🔇 '+me.nick+' كتم '+target.nick+' لمدة '+cmd.minutes+' دقيقة';
    if(target.kind==='user')notify(t.id,'mute','🔇 الإدارة كتمتك '+cmd.minutes+' دقيقة');
  }else if(cmd.action==='unmute'){
    unmuteAllLayers(t);
    confirm='🔊 '+me.nick+' فك كتم '+target.nick;
    if(target.kind==='user')notify(t.id,'mute','🔊 الإدارة فكت كتمك، تقدر تتكلم وتهمس وتبعت خاص وهدايا');
    broadcastBanStatus(t);
  }else if(cmd.action==='kick'){
    confirm='👢 '+me.nick+' طرد '+target.nick+' من الشات';
    kickUser(t.id,'اتطردت من الغرفة');
  }else if(cmd.action==='ban'){
    const banMins=cmd.minutesGiven?cmd.minutes:0;
    t.banned=true;t.banKind='manual';t.bannedAt=Date.now();t.banReason='حظر بقرار الإدارة';t.banBy=me.nick;t.banExpires=banMins?Date.now()+banMins*60000:0;t.securityBannedUntil=t.banExpires;
    revokeAllSessions(t.id);
    if(target.kind==='user'){
      const _bt=banTypeForTrigger('manual');
      if(_bt)createSecurityBan(me,_bt,t,{ip:t.ip,fingerprint:t.fingerprint,countryCode:t.countryCode,region:t.region},
        {evidence:['حظر مكتوب من الإدارة'],reason:t.banReason,durationMin:banMins,scopes:['account','ip','device']});
    }else if(target.kind==='guest'){
      db.guestBans=db.guestBans||[];
      if(!db.guestBans.some(b=>b.nick===t.nick&&(!b.expires||b.expires>Date.now())))
        db.guestBans.push({id:crypto.randomUUID(),nick:t.nick,ip:t.ip||'',by:me.nick,reason:t.banReason,expires:t.banExpires||0,ts:Date.now()});
      const _bt=banTypeForTrigger('manual');
      if(_bt)createSecurityBan(me,_bt,t,{ip:t.ip,fingerprint:t.fingerprint,countryCode:t.countryCode,region:t.region},
        {evidence:['حظر مكتوب من الإدارة'],reason:t.banReason,durationMin:banMins,scopes:['account','ip','device']});
    }
    confirm='🚫 '+me.nick+' حظر '+target.nick+' من الشات'+(banMins?' لمدة '+banMins+' دقيقة':'');
    if(t.id)kickUser(t.id,'لقد تم حظرك',banPayload(t,t.banReason,banMins,me.nick));
  }else if(cmd.action==='unban'){
    const _un=unbanAllLayers(me,{userId:target.kind==='user'?t.id:'',nick:target.nick,
      ip:t.ip||'',fingerprint:t.fingerprint||''});
    confirm='✅ '+me.nick+' فك حظر '+target.nick+' من كل الطبقات';
    if(target.kind==='user'){notify(t.id,'ban','✅ الإدارة فكت حظرك، أهلا بيك تاني');broadcastBanStatus(t);}
  }
  modLog(me,'typed:'+cmd.action,target.nick+(cmd.action==='mute'?' '+cmd.minutes+' دقيقة':'')+' في '+roomName);
  save(); broadcastPresence();
  sysMsg(ws.room,confirm);
  return true;
}

// ميلو تجيب الأغنية/الفيديو من يوتيوب: «ميلو اغنية X» / «ميلو هاتي فيديو X» في العام أو الخاص
function parseMiloSongRequest(text){
  const raw=String(text||'').trim();
  if(!raw.includes('ميلو'))return null;
  let rest=raw.replace(/@?ميلو\s*(?:🤖)?/gu,' ').replace(/\s+/g,' ').trim();
  const n=normAnswer(rest);
  const mediaWords=['فيديو','فديو','كليب','مقطع','يوتيوب'];
  const songWords=['اغنيه','اغنية','اغنيات'];
  const verbs=['رشحي','رشح','هاتي','هات','جيبي','جيب','عايز','عاوز','بدي','ابغي','نفسي في','شغلي','شغل','سمعينا','سمعني','ابحثي عن','دوري علي','نزلي','نزل','اعرضي','اعرض','وريني','فرجيني','شغليلي'];
  const stripWords=(str,count)=>str.split(' ').slice(count).join(' ').trim()
    .replace(/^(لي|لينا|يا|من فضلك|لو سمحتي)\s+/,'').trim();
  const checkQ=q=>{
    if(/^(ايه|إيه|ما|مين|ليه|ازاي)\b/.test(q))return null; // سؤال مش طلب تشغيل
    return q.slice(0,120);
  };
  // «فيديو X» / «اغنية X» على طول، أو «هاتي فيديو X» / «عايز اغنية X»
  for(const kindWords of [['video',mediaWords],['song',songWords]]){
    const kind=kindWords[0];
    for(const w of kindWords[1]){
      const nw=normAnswer(w);
      if(n===nw)return {query:'',kind};
      if(n.startsWith(nw+' ')){const q=checkQ(stripWords(rest,1)); return q===null?null:{query:q,kind};}
      for(const v of verbs){
        const nv=normAnswer(v);
        if(n===nv+' '+nw)return {query:'',kind};
        if(n.startsWith(nv+' '+nw+' ')){
          const q=checkQ(stripWords(rest,v.split(' ').length+1));
          return q===null?null:{query:q,kind};
        }
      }
    }
  }
  // أفعال تشغيل/سماع من غير كلمة فيديو/اغنية: «ميلو شغلي X» = أغنية زي قبل كده
  const playVerbs=['شغليلي','شغلي','شغل','سمعينا','سمعني','عايز اسمع','عاوز اسمع','بدي اسمع','نفسي اسمع','اسمع'];
  for(const v of playVerbs){
    const nv=normAnswer(v);
    if(n===nv)return {query:'',kind:'song'};
    if(n.startsWith(nv+' ')){const q=checkQ(stripWords(rest,v.split(' ').length)); return q===null?null:{query:q,kind:'song'};}
  }
  return null;
}
const miloSongRate=new Map();
const MILO_SONG_LINES=[
  '🎵 حاضر يا {n}، جبتلك «{t}» من يوتيوب، دوس تشغيل واستمتع، وحطيتها في قائمة الراديو كمان 📻',
  '🎧 من عيوني يا {n}، دي «{t}» جاهزة، واتضافت لطلبات الأغاني والراديو 📻',
  '✨ طلبك أوامر يا {n}، «{t}» وصلت من يوتيوب وحطيتها في الراديو، سهرة حلوة 🎵',
  '🎶 يا سلام على ذوقك يا {n}، «{t}» قدامك تشتغل على طول، وفي قائمة الراديو كمان 📻',
];
function miloSongSay(room,me,text,isPrivate,yt){
  const ytObj=(yt&&/^[\w-]{6,20}$/.test(yt.id||''))?{id:yt.id}:null;
  if(isPrivate){
    const payload={type:'private',id:crypto.randomUUID(),room:'',from:MILO_USER,fromId:'milo',
      to:me.nick,toId:me.id,threadKey:threadKeyOf('milo',me.id),text,quote:null,sticker:'',audio:'',yt:ytObj,ts:Date.now()};
    db.privates=db.privates||[]; db.talkRequests=db.talkRequests||[];db.privates.push(payload);save();
    for(const c of clients)if(c.user&&c.user.id===me.id)send(c,payload);
  }else{
    const msg={id:crypto.randomUUID(),room,from:MILO_USER,text,sticker:'',image:'',audio:'',
      format:null,reactions:{},quote:null,yt:ytObj,ts:Date.now()};
    db.messages.push(msg);
    if(db.messages.length>2000)db.messages=db.messages.slice(-2000);
    save();broadcastRoom(room,{type:'msg',...msg});
  }
}
async function miloSongRequest(room,me,query,isPrivate,kind){
  if(db.settings&&db.settings.miloEnabled===false)return;
  const now=Date.now(), wait=RANKS[me.rank].power>=80?5000:15000;
  if(now-(miloSongRate.get(me.id)||0)<wait){
    miloSongSay(room,me,'🎵 استنى ثواني يا '+me.nick+' وأطلب اللي بعدها، ميلو بترتب السهرة واحدة واحدة 😄',isPrivate);
    return;
  }
  miloSongRate.set(me.id,now);
  broadcastRoom(room,{type:'typing',nick:'ميلو 🤖'});
  let q=String(query||'').trim();
  const isVideo=kind==='video';
  if(!q&&isVideo){miloSongSay(room,me,'🎬 قولي اسم الفيديو يا '+me.nick+' وأنا أجيبهولك على طول',isPrivate);return;}
  if(!q)q=pickVaried(me.nick,MILO_SONGS).replace(/[🎵🌹☕🎻✨💖]/g,'').trim();
  if(bannedHit(q)){
    miloSongSay(room,me,'🎵 دي مش هقدر أجيبها يا '+me.nick+'، اطلب '+(isVideo?'فيديو تاني':'أغنية تانية'),isPrivate);return;
  }
  let song=null;
  const directId=ytIdOf(q);
  if(directId)song={id:directId,title:(isVideo?'فيديو طلبه ':'أغنية طلبها ')+me.nick,url:'https://www.youtube.com/watch?v='+directId};
  else{
    try{const results=await searchYouTube(q);song=results[0]||null;}catch(e){song=null;}
  }
  if(!song){
    miloSongSay(room,me,pickVaried(me.nick,[
      '🎵 يوتيوب ما ردش عليا دلوقتي يا '+me.nick+'، جرب تاني بعد شوية أو الصق رابط الأغنية وأنا أشغلها',
      '🎧 دورت على «'+q+'» وما لقيتش نتيجة واضحة يا '+me.nick+'، اكتب اسم المغني مع الأغنية وهجيبها']),isPrivate);
    return;
  }
  const entry={id:crypto.randomUUID(),title:song.title||q,url:song.url||('https://www.youtube.com/watch?v='+song.id),
    ytId:song.id,from:me.nick,played:false,via:'milo',ts:Date.now()};
  if(!isVideo)db.songs.push(entry); // الفيديو مشغل بس، ما يدخلش قائمة الراديو
  if(me.rank!=='guest'){me.stats=me.stats||{};me.stats.songs=(me.stats.songs||0)+1;
    if(me.stats.songs>=5)grantAchievement(me,'song_star');
    completeChallenge(me,'song',room);}
  save();if(!isVideo)broadcastAll({type:'songs',songs:db.songs.slice(-30)});
  const st=isVideo?null:radioState.get(room);
  if(st&&st.on){const queue=radioQueue();
    const cur=queue.length?queue[((st.index%queue.length)+queue.length)%queue.length]:null;
    broadcastRoom(room,{type:'radio',room,on:true,by:st.by,index:st.index,total:queue.length,
      song:cur?{id:cur.id,title:cur.title,from:cur.from,url:cur.url,ytId:cur.ytId}:null});}
  // v3.10.3 طلب احمد: بس الفيديو/المشغل، سطر قصير بالكتير، من غير رابط خام ولا عنوان طويل
  const line=isVideo?('🎬 حاضر يا '+me.nick+' 👇'):('🎵 حاضر يا '+me.nick+' 👇');
  miloSongSay(room,me,line,isPrivate,{id:entry.ytId});
}


// ===== v3.6 مكالمات صوت وفيديو WebRTC أصلية (إشارة عبر السيرفر، من غير Jitsi) =====
const activeCalls=new Map(); // callId -> {id,from,to,video,state,ts,timer}
function iceServers(){
  const list=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}];
  if(process.env.TURN_URL)list.push({urls:process.env.TURN_URL,
    username:process.env.TURN_USERNAME||'',credential:process.env.TURN_CREDENTIAL||''});
  return list;
}
function callBusy(nick,id){return [...activeCalls.values()].some(c=>c.from===nick||c.to===nick||(id&&(c.fromId===id||c.toId===id)))}
function sendToNick(nick,obj,id){return sendPerson(id||'',nick,obj)}
function endCallRecord(call,action,by,reason){
  if(!activeCalls.has(call.id))return;
  clearTimeout(call.timer);activeCalls.delete(call.id);
  const payload={type:'call',action,callId:call.id,from:call.from,to:call.to,video:call.video,by,reason:reason||''};
  sendToNick(call.from,payload,call.fromId);sendToNick(call.to,payload,call.toId);
}
function handleCallSignal(ws,me,m){
  const action=String(m.action||'invite');
  if(action==='invite'){
    const target=findPerson(m.toId,m.to,true);
    const targetNick=target?target.nick:cleanNick(m.to);
    const fail=(act,reason)=>send(ws,{type:'call',action:act,from:me.nick,to:targetNick,toId:target?target.id:'',video:!!m.video,reason});
    if(!target||target.id===me.id)return fail('offline','اختار عضو أو زائر متصل تاني للمكالمة');
    if(targetNick.includes('ميلو'))return fail('offline','ميلو بوت، ناديها في الغرفة وهترد كتابة 🤖');
    const tUser=target.rank!=='guest'?target:null;
    if(tUser&&tUser.acceptCalls===false&&RANKS[me.rank].power<80)return fail('rejected',targetNick+' قافل المكالمات');
    if(tUser&&ignoreError(me,tUser))return fail('rejected',ignoreError(me,tUser));
    if(callBusy(me.nick,me.id))return fail('busy','انت في مكالمة دلوقتي');
    if(callBusy(targetNick,target.id))return fail('busy',targetNick+' في مكالمة دلوقتي، جرب بعد شوية');
    const online=personSessions(target.id,targetNick).length>0;
    if(!online)return fail('offline',targetNick+' مش متصل دلوقتي');
    const call={id:crypto.randomUUID(),from:me.nick,to:targetNick,fromId:me.id,toId:target.id,video:!!m.video,state:'ringing',ts:Date.now()};
    call.timer=setTimeout(()=>endCallRecord(call,'timeout',targetNick,'مافيش رد، المكالمة خلصت'),
      Number(process.env.CALL_RING_MS)||45000);
    activeCalls.set(call.id,call);
    send(ws,{type:'call',action:'ringing',callId:call.id,from:me.nick,to:targetNick,toId:target.id,video:call.video,iceServers:iceServers()});
    sendToNick(targetNick,{type:'call',action:'incoming',callId:call.id,from:me.nick,to:targetNick,fromId:me.id,toId:target.id,video:call.video,iceServers:iceServers()},target.id);
    if(target.rank!=='guest')notify(target.id,'call','📞 '+me.nick+' بيتصل بيك'+(call.video?' مكالمة فيديو':' مكالمة صوتية'),{fromId:me.id,fromNick:me.nick});
    return;
  }
  const call=activeCalls.get(String(m.callId||''));
  if(!call)return;
  const isCaller=me.id===call.fromId||me.nick===call.from;
  const isCallee=me.id===call.toId||me.nick===call.to;
  if(!isCaller&&!isCallee)return;
  const other=isCaller?call.to:call.from;
  const otherId=isCaller?call.toId:call.fromId;
  if(action==='accept'){
    if(!isCallee||call.state!=='ringing')return;
    call.state='active';clearTimeout(call.timer);
    sendToNick(call.from,{type:'call',action:'accepted',callId:call.id,from:call.from,to:call.to,fromId:call.fromId,toId:call.toId,video:call.video,iceServers:iceServers()},call.fromId);
    send(ws,{type:'call',action:'accepted',callId:call.id,from:call.from,to:call.to,fromId:call.fromId,toId:call.toId,video:call.video,self:true,iceServers:iceServers()});
    return;
  }
  if(action==='reject')return endCallRecord(call,'rejected',me.nick,me.nick+' رفض المكالمة');
  if(action==='cancel')return endCallRecord(call,'cancelled',me.nick,me.nick+' لغى المكالمة');
  if(action==='end')return endCallRecord(call,'ended',me.nick,'المكالمة خلصت');
  if(action==='signal'){
    if(call.state!=='active')return;
    const data=m.data||{};
    if(JSON.stringify(data).length>60000)return;
    sendToNick(other,{type:'call',action:'signal',callId:call.id,from:me.nick,to:other,fromId:me.id,toId:otherId,video:call.video,data},otherId);
    return;
  }
}
function dropCallsFor(nick,id,closingWs){
  const still=[...clients].some(c=>c!==closingWs&&c.user&&((id&&c.user.id===id)||c.user.nick===nick));
  if(still)return;
  for(const call of [...activeCalls.values()])
    if(call.from===nick||call.to===nick||(id&&(call.fromId===id||call.toId===id)))
      endCallRecord(call,'ended',nick,nick+' خرج، المكالمة خلصت');
}


// ===== v3.6 طلبات التحدث: عضو يطلب يتكلم خاص، والتاني يقبل أو يرفض =====
function talkListFor(me){
  const now=Date.now();
  db.talkRequests=(db.talkRequests||[]).filter(t=>t.state==='accepted'||now-t.ts<7*24*3600*1000);
  // v3.10.38: المطابقة بالـ id أو الاسم، عشان الزائر اللي رجع بـ id جديد ونفس الاسم
  // يلاقي طلب التحدث المعلق ظاهر عنده بعدد فوق أيقونة التحدث، مش يختفي.
  const mine=t=>(t.fromId&&t.fromId===me.id)||(t.toId&&t.toId===me.id)||
    ((!t.fromId&&t.from===me.nick)||(!t.toId&&t.to===me.nick));
  const pub=t=>({id:t.id,from:t.from,to:t.to,fromId:t.fromId||'',toId:t.toId||'',state:t.state,ts:t.ts});
  const accepted=db.talkRequests.filter(t=>t.state==='accepted'&&mine(t));
  const canon=(id,nick)=>{const p=findPerson(id,nick);return p?p.id:(id||'')};
  const pubCanon=t=>({...pub(t),fromId:canon(t.fromId,t.from),toId:canon(t.toId,t.to)});
  return {
    incoming:db.talkRequests.filter(t=>t.state==='pending'&&((t.toId&&t.toId===me.id)||(!t.toId&&t.to===me.nick))).map(pubCanon),
    outgoing:db.talkRequests.filter(t=>t.state==='pending'&&((t.fromId&&t.fromId===me.id)||(!t.fromId&&t.from===me.nick))).map(pubCanon),
    accepted:accepted.map(t=>(t.fromId===me.id||t.from===me.nick)?t.to:t.from),
    acceptedIds:accepted.map(t=>(t.fromId===me.id||t.from===me.nick)?canon(t.toId,t.to):canon(t.fromId,t.from)),
  };
}
function talkAcceptedBetween(a,b,aId,bId){
  return (db.talkRequests||[]).some(t=>t.state==='accepted'&&
    (((t.fromId&&aId&&t.fromId===aId)&&(t.toId&&bId&&t.toId===bId))||
     ((t.fromId&&bId&&t.fromId===bId)&&(t.toId&&aId&&t.toId===aId))||
     ((!t.fromId||!t.toId)&&((t.from===a&&t.to===b)||(t.from===b&&t.to===a)))));
}
// v3.10.38: توصيل حدث التحدث بالـ id أو الاسم لكل جلسات الشخص، مش بالاسم بس
function sendTalkTo(id,nick,obj){let n=0;for(const c of clients)
  if(c.user&&((id&&c.user.id===id)||(nick&&c.user.nick===nick))){send(c,obj);n++}return n}

// ===== 🎲 شريك عشوائي بالنرد: من كل غرف فلاشوو شات، خاص جوه الشات =====
// الشاتات الخارجية ما ينفعش نسحب أعضاءها من غير API أو إذن منها؛ الحل الشرعي
// دعوة/رابط مشاركة يجيبهم هنا، والمطابقة نفسها بين المتواجدين عندنا بس.
const diceQueue=new Map(); // userId -> {ws,user,filters,ts,avoid:Set}
const diceOffers=new Map(); // offerId -> {aId,bId,aNick,bNick,accepted:Set,ts}
const dicePairs=new Map(); // userId -> partnerId
function randomPartnerPublic(u,ws){
  const room=db.rooms.find(r=>r.id===(ws&&ws.room));
  return {id:u.id,nick:u.nick,rank:u.rank,rankDisplay:RANKS[u.rank]?RANKS[u.rank].label:u.rank,
    avatar:u.avatar||'',gender:u.gender||'',countryCode:u.hideCountry?'':(u.displayCountryCode||u.countryCode||''),
    room:room?room.name:'',age:u.age||''};
}
function randomFiltersOk(entry,other,otherWs){
  const f=entry.filters||{},u=other;
  if(f.gender&&u.gender&&u.gender!==f.gender)return false;
  if(f.gender&&!u.gender)return false;
  const cc=u.displayCountryCode||u.countryCode||'';
  if(f.country&&cc!==f.country)return false;
  const lang=(otherWs&&otherWs._detectInfo&&otherWs._detectInfo.language)||u.language||'';
  if(f.language&&!String(lang).toLowerCase().startsWith(f.language))return false;
  return true;
}
function randomCleanupUser(id){
  diceQueue.delete(id);
  for(const [oid,o] of [...diceOffers])
    if(o.aId===id||o.bId===id)diceOffers.delete(oid);
}
function handleRandomPartner(ws,me,m){
  const action=String(m.action||'join');
  const sendMe=obj=>send(ws,{type:'randomPartner',...obj});
  if(action==='cancel'||action==='end'){
    const partnerId=dicePairs.get(me.id);
    randomCleanupUser(me.id);dicePairs.delete(me.id);
    if(partnerId){dicePairs.delete(partnerId);
      sendTalkTo(partnerId,'',{type:'randomPartner',action:'ended',by:me.nick});}
    sendMe({action:'ended'});return;
  }
  if(action==='accept'||action==='decline'||action==='next'){
    const offer=diceOffers.get(String(m.offerId||''));
    if(!offer||(offer.aId!==me.id&&offer.bId!==me.id)){
      sendMe({action:'error',text:'العرض ده انتهى، ارمي النرد تاني 🎲'});return;}
    const otherId=offer.aId===me.id?offer.bId:offer.aId;
    const otherNick=offer.aId===me.id?offer.bNick:offer.aNick;
    if(action!=='accept'){
      diceOffers.delete(offer.id);
      sendTalkTo(otherId,otherNick,{type:'randomPartner',action:'declined',by:me.nick});
      if(action==='next')return handleRandomPartner(ws,me,{...m,action:'join',avoid:[otherId]});
      sendMe({action:'declined',by:me.nick});return;
    }
    offer.accepted.add(me.id);
    if(offer.accepted.size<2){sendMe({action:'waitingAccept',offerId:offer.id,partner:otherNick,partnerId:otherId});return;}
    diceOffers.delete(offer.id);
    const a=findPerson(offer.aId,offer.aNick),b=findPerson(offer.bId,offer.bNick);
    if(!a||!b){sendMe({action:'error',text:'الشريك خرج، ارمي النرد تاني 🎲'});return;}
    db.talkRequests=db.talkRequests||[];
    if(!talkAcceptedBetween(a.nick,b.nick,a.id,b.id)){
      db.talkRequests.push({id:crypto.randomUUID(),from:a.nick,to:b.nick,fromId:a.id,toId:b.id,
        state:'accepted',randomPartner:true,ts:Date.now()});save();
    }
    dicePairs.set(a.id,b.id);dicePairs.set(b.id,a.id);
    sendTalkTo(a.id,a.nick,{type:'randomPartner',action:'matched',partner:randomPartnerPublic(b,null)});
    sendTalkTo(b.id,b.nick,{type:'randomPartner',action:'matched',partner:randomPartnerPublic(a,null)});
    return;
  }
  if(action==='join'){
    if(me.rank!=='guest'&&me.privateMode==='closed'){
      sendMe({action:'error',text:'انت قافل الخاص، افتحه من حسابك الأول عشان النرد يوصلك بشريك'});return;}
    const filters={
      gender:['male','female'].includes(m.gender)?m.gender:'',
      country:/^[A-Z]{2}$/.test(String(m.country||'').toUpperCase())?String(m.country).toUpperCase():'',
      language:['ar','en','fr'].includes(m.language)?m.language:''};
    const avoid=new Set(Array.isArray(m.avoid)?m.avoid.slice(0,20):[]);
    const oldPartner=dicePairs.get(me.id);
    if(oldPartner){dicePairs.delete(me.id);dicePairs.delete(oldPartner);avoid.add(oldPartner);}
    randomCleanupUser(me.id);
    const entry={ws,user:me,filters,ts:Date.now(),avoid};
    const extIdx=bridgeRandomQueue.findIndex(e=>e.partner.enabled!==false&&
      (!filters.gender||!e.gender||e.gender===filters.gender)&&
      (!filters.country||!e.country||e.country===filters.country)&&
      (!filters.language||!e.language||String(e.language).startsWith(filters.language)));
    if(extIdx>=0){
      const ext=bridgeRandomQueue.splice(extIdx,1)[0];
      const sessionId=ext.sessionId||crypto.randomUUID();
      bridgeRandomSessions.set(sessionId,{partner:ext.partner,externalNick:ext.nick,
        localId:me.id,localNick:me.nick,ts:Date.now()});
      bridgeWebhook(ext.partner,{type:'random-matched',sessionId,partner:me.nick,chat:'فلاشوو شات'});
      sendMe({action:'matched',partner:{id:'bridge:'+sessionId,
        nick:ext.nick+' 🌉 '+ext.partner.name,rank:'guest',rankDisplay:'شات شريك',
        avatar:'',bridgeSession:sessionId}});
      return;
    }
    // دور على شريك مستني من أي غرفة
    const candidates=[...diceQueue.values()].filter(e=>
      e.user.id!==me.id&&e.ws.readyState===1&&!avoid.has(e.user.id)&&!e.avoid.has(me.id)&&
      !isBlocked(me.id,e.user.id)&&!isBlocked(e.user.id,me.id)&&
      randomFiltersOk(entry,e.user,e.ws)&&randomFiltersOk(e,me,ws));
    if(!candidates.length){
      diceQueue.set(me.id,entry);
      sendMe({action:'waiting',waiting:diceQueue.size});
      return;
    }
    const other=candidates[Math.floor(Math.random()*candidates.length)];
    diceQueue.delete(other.user.id);
    const offer={id:crypto.randomUUID(),aId:me.id,bId:other.user.id,
      aNick:me.nick,bNick:other.user.nick,accepted:new Set(),ts:Date.now()};
    diceOffers.set(offer.id,offer);
    setTimeout(()=>{if(diceOffers.delete(offer.id)){
      sendTalkTo(offer.aId,offer.aNick,{type:'randomPartner',action:'expired'});
      sendTalkTo(offer.bId,offer.bNick,{type:'randomPartner',action:'expired'});}},60000).unref();
    sendMe({action:'offer',offerId:offer.id,partner:randomPartnerPublic(other.user,other.ws)});
    send(other.ws,{type:'randomPartner',action:'offer',offerId:offer.id,
      partner:randomPartnerPublic(me,ws)});
    return;
  }
}

function handleTalk(ws,me,m){
  db.talkRequests=db.talkRequests||[];
  const action=String(m.action||'list');
  if(action==='list'){send(ws,{type:'talk',action:'list',...talkListFor(me)});return;}
  // v3.10.13: المالك بس يفتح خاص أي عضو/زائر مباشرة من غير طلب أو قبول.
  // ده بيفتح محادثة المالك نفسه طرف فيها بس، ومش بيديه أي وصول لخاص بين غيره.
  if(action==='direct'||(action==='request'&&isMalik(me))){
    const target=findPerson(m.toId,m.to,true);
    const targetNick=target?target.nick:cleanNick(m.to);
    const fail=text=>send(ws,{type:'talk',action:'failed',to:targetNick,toId:target?target.id:'',reason:text});
    if(!isMalik(me))return fail('الدخول المباشر للخاص للمالك بس 👑');
    if(!target||target.id===me.id)return fail('اختار عضو أو يوزر تاني تفتح خاصه');
    if(ignoreError(me,target))return fail(ignoreError(me,target));
    let req=db.talkRequests.find(t=>t.state==='accepted'&&
      ((t.fromId===me.id&&t.toId===target.id)||(t.fromId===target.id&&t.toId===me.id)||
       (t.from===me.nick&&t.to===targetNick)||(t.from===targetNick&&t.to===me.nick)));
    if(!req){
      req={id:crypto.randomUUID(),from:me.nick,to:targetNick,fromId:me.id,toId:target.id,
        state:'accepted',directByMalik:true,ts:Date.now()};
      db.talkRequests.push(req);save();
    }else if(!req.directByMalik){req.directByMalik=true;save();}
    send(ws,{type:'talk',action:'accepted',id:req.id,from:me.nick,to:targetNick,
      partner:targetNick,partnerId:target.id,direct:true,fromMalik:true});
    // العضو/اليوزر يعرف بوضوح إن المالك فتح معاه خاص، من غير ما نفتح النافذة غصب عنه.
    for(const c of clients)if(c.user&&c.user.id===target.id)
      send(c,{type:'talk',action:'direct',id:req.id,from:me.nick,to:targetNick,
        partner:me.nick,partnerId:me.id,direct:true,fromMalik:true});
    if(target.rank!=='guest')notify(target.id,'talk','👑 المالك فتح معاك محادثة خاصة مباشرة، افتح الخاص ورد عليه',{fromId:me.id,fromNick:me.nick});
    return;
  }
  if(action==='request'){
    const target=findPerson(m.toId,m.to,true);
    const targetNick=target?target.nick:cleanNick(m.to);
    const fail=text=>send(ws,{type:'talk',action:'failed',to:targetNick,toId:target?target.id:'',reason:text});
    if(!target||target.id===me.id)return fail('اختار عضو أو زائر تاني من المتصلين تطلب التحدث معاه');
    if(target.rank==='guest'&&!personOnline(target.id))return fail(targetNick+' مش متصل دلوقتي، جرب لما يدخل');
    if(ignoreError(me,target))return fail(ignoreError(me,target));
    if(target.rank!=='guest'&&target.privateMode==='closed'&&!isMalik(me))
      return fail(targetNick+' قافل طلبات التحدث');
    if(target.rank!=='guest'&&target.privateMode==='friends'&&!areFriends(me.id,target.id)&&!isMalik(me))
      return fail(targetNick+' بيستقبل طلبات التحدث من الأصدقاء بس');
    if(talkAcceptedBetween(me.nick,targetNick,me.id,target.id)){
      send(ws,{type:'talk',action:'accepted',from:targetNick,to:me.nick,partner:targetNick,partnerId:target.id});
      sendTalkTo(target.id,targetNick,{type:'talk',action:'accepted',from:me.nick,to:targetNick,partner:me.nick,partnerId:me.id});
      return;
    }
    const reverse=db.talkRequests.find(t=>t.state==='pending'&&
      ((t.fromId===target.id&&t.toId===me.id)||(t.from===targetNick&&t.to===me.nick)));
    if(reverse){
      reverse.state='accepted';reverse.fromId=target.id;reverse.toId=me.id;save();
      send(ws,{type:'talk',action:'accepted',id:reverse.id,from:targetNick,to:me.nick,partner:targetNick,partnerId:target.id});
      sendTalkTo(target.id,targetNick,{type:'talk',action:'accepted',id:reverse.id,from:me.nick,to:targetNick,partner:me.nick,partnerId:me.id});
      return;
    }
    let req=db.talkRequests.find(t=>t.state==='pending'&&
      ((t.fromId===me.id&&t.toId===target.id)||(t.from===me.nick&&t.to===targetNick)));
    if(!req){
      req={id:crypto.randomUUID(),from:me.nick,to:targetNick,fromId:me.id,toId:target.id,state:'pending',ts:Date.now()};
      db.talkRequests.push(req);
    }else{req.fromId=me.id;req.toId=target.id;req.ts=Date.now();}
    save();
    // v3.10.38: حتى لو الطلب كان معلق قبل كده، نبعته تاني للمستقبل عشان يظهر عنده
    // بعدد فوق أيقونة التحدث فوق وإشعار واضح قبول/رفض، مش يفضل مختفي.
    if(target.rank!=='guest')notify(target.id,'talk','💬 '+me.nick+' طالب التحدث معاك خاص، دوس أيقونة التحدث فوق واقبل أو ارفض',{fromId:me.id,fromNick:me.nick});
    sendTalkTo(target.id,targetNick,{type:'talk',action:'incoming',id:req.id,from:me.nick,to:targetNick,fromId:me.id,toId:target.id,ts:req.ts});
    send(ws,{type:'talk',action:'sent',id:req.id,from:me.nick,to:targetNick,toId:target.id});
    return;
  }
  const req=db.talkRequests.find(t=>t.id===String(m.id||''));
  if(!req||req.state!=='pending')return;
  const isTo=(req.toId&&req.toId===me.id)||req.to===me.nick;
  const isFrom=(req.fromId&&req.fromId===me.id)||req.from===me.nick;
  if(action==='accept'&&isTo){
    req.state='accepted';req.toId=me.id;save();
    send(ws,{type:'talk',action:'accepted',id:req.id,from:req.from,to:req.to,partner:req.from,partnerId:req.fromId||''});
    sendTalkTo(req.fromId,req.from,{type:'talk',action:'accepted',id:req.id,from:req.from,to:req.to,partner:req.to,partnerId:me.id});
    const sender=findPerson(req.fromId,req.from);
    if(sender&&sender.rank!=='guest')notify(sender.id,'talk','✅ '+me.nick+' قبل طلب التحدث، الخاص اتفتح بينكم',{fromId:me.id,fromNick:me.nick});
    return;
  }
  if(action==='reject'&&isTo){
    req.state='rejected';save();
    send(ws,{type:'talk',action:'list',...talkListFor(me)});
    sendTalkTo(req.fromId,req.from,{type:'talk',action:'rejected',id:req.id,from:req.from,to:req.to,
      reason:req.to+' رفض طلب التحدث دلوقتي'});
    return;
  }
  if(action==='cancel'&&isFrom){
    req.state='cancelled';save();
    send(ws,{type:'talk',action:'list',...talkListFor(me)});
    sendTalkTo(req.toId,req.to,{type:'talk',action:'cancelled',id:req.id,from:req.from,to:req.to});
    return;
  }
}

// حجر ورقة مقص
const rpsState = new Map(); // key nickA|nickB sorted -> {choices:{}, room}
const RPS_BEATS = { 'حجر': 'مقص', 'ورقة': 'حجر', 'مقص': 'ورقة' };

const GIFTS = { rose: { icon: '🌹', name: 'وردة', price: 5 }, balloon: { icon: '🎈', name: 'بالونة', price: 20 },
  cake: { icon: '🎂', name: 'تورتة', price: 30 }, heart: { icon: '❤️', name: 'قلب', price: 10 },
  crown: { icon: '👑', name: 'تاج', price: 50 }, diamond: { icon: '💎', name: 'ألماسة', price: 100 },
  car: { icon: '🚗', name: 'سيارة', price: 200 }, rocket: { icon: '🚀', name: 'صاروخ', price: 300 },
  palace: { icon: '🏰', name: 'قصر', price: 500 } };
const LIVE_SUPPORT_GIFTS={rose:{icon:'🌹',name:'وردة',price:1},heart:{icon:'❤️',name:'قلب',price:5},
 cake:{icon:'🎂',name:'تورتة',price:30},crown:{icon:'👑',name:'تاج',price:100},diamond:{icon:'💎',name:'ألماسة',price:300},
 car:{icon:'🚗',name:'سيارة',price:500},rocket:{icon:'🚀',name:'صاروخ',price:500},plane:{icon:'✈️',name:'طيارة',price:800},
 lion:{icon:'🦁',name:'أسد',price:1000},palace:{icon:'🏰',name:'قصر',price:1000},universe:{icon:'🌌',name:'يونيفرس',price:10000}};
const voiceHeartLast=new Map();
function liveSupportPrice(id){const f=funSettings();const g=LIVE_SUPPORT_GIFTS[id];
 return (f.liveSupportPrices&&f.liveSupportPrices[id]!==undefined)?f.liveSupportPrices[id]:(g?g.price:0);}
function giftPrice(id){const f=funSettings();const g=giftById(id);return (f.giftPrices&&f.giftPrices[id]!==undefined)?f.giftPrices[id]:(g?g.price:0);}
// v3.10.65 هدايا الهولوغرام كفيلم: كل هدية ليها مشهد سينمائي من فيديوهات الدخوليات بصوت حقيقي
const GIFT_HOLO={rose:'neon',balloon:'neon',heart:'fire',cake:'royal',crown:'royal',diamond:'diamond',
 car:'car',rocket:'rocket',plane:'plane',lion:'lion',palace:'malik',castle:'malik',universe:'neon',trophy:'royal'};
function giftHoloStyle(id,price){return GIFT_HOLO[String(id||'')]||(Number(price)>=500?'malik':Number(price)>=200?'royal':'neon');}
const giftHoloLast=new Map(); // userId -> ts آخر فيلم هدية (ضد الإزعاج)
function giftHoloFor(me,id,price){const f=funSettings();
  if(f.giftHologram===false)return null;
  const _style=giftHoloStyle(id,price);
  const _allowed=holoAccess(me,_style)?_style:holoFallback(me);
  if(!_allowed)return null;
  const cd=(f.giftHologramCooldownSec??3)*1000,now=Date.now();
  if(cd&&!isMalik(me)&&now-(giftHoloLast.get(me.id)||0)<cd)return null; // الهدية توصل، الفيلم بس يتهدّى
  giftHoloLast.set(me.id,now);
  return _allowed;}
// v3.10.65 هدية العضو غير المتصل: الفيلم يفضل معلق في سجل الهدية ويتعرض للمستلم أول دخول
function sendPendingGiftHolograms(ws,user){
  if(!user||user.rank==='guest')return;
  const pending=(db.giftLog||[]).filter(g=>g.toId===user.id&&g.pendingHolo&&!g.holoDelivered).slice(-4);
  if(!pending.length)return;
  for(const g of pending){
    g.holoDelivered=true;g.holoDeliveredAt=Date.now();
    send(ws,{type:'gift',giftId:g.id,gift:g.gift||'',scope:g.scope||'room',offlineReplay:true,
      holo:g.holo===undefined?giftHoloStyle(g.gift,g.price):g.holo,room:g.room||ws.room,
      from:{nick:g.from,avatar:g.fromAvatar||'',avatarPos:g.fromAvatarPos??35},fromId:g.fromId||'',
      to:g.to,toId:g.toId,toAvatar:imgUrl(user,'avatar'),toAvatarPos:cleanImgPos(user.avatarPos,35),
      icon:g.icon,name:g.name,price:g.price,group:!!g.group,hasSecret:!!g.secretMessage,
      big:!!g.group||Number(g.price)>=200,ts:g.ts});
  }
  save();
}
// مؤثرات صوتية مولّدة بالكامل في المتصفح (WebAudio) — مافيش أي مقطع من فيلم أو تسجيل محمي
const SOUNDBOARD = { clap:{icon:'👏',name:'تصفيق'}, shock:{icon:'😱',name:'صدمة'}, laugh:{icon:'😂',name:'ضحكة'},
  tabla:{icon:'🥁',name:'طبلة بلدي'}, zaghrouta:{icon:'🎉',name:'زغروطة'}, whistle:{icon:'🎵',name:'صفارة إعجاب'},
  drumroll:{icon:'🪘',name:'دقة طبل'}, boing:{icon:'🌀',name:'بونج'}, sad:{icon:'🎺',name:'واه واه واه'},
  yaSalam:{icon:'🌟',name:'يا سلااام'}, ehDa:{icon:'🤨',name:'إيه ده؟!'}, khalas:{icon:'✋',name:'خلاص بقى'},
  fanfare:{icon:'🏆',name:'سلام ملكي'}, heartbeat:{icon:'💓',name:'دقة قلب'} };
const soundFxLast = new Map(); // userId -> ts (حد زمني ضد الإزعاج)
const REACTIONS = ['🔥','😂','💥','👑','❤️','👍','😮']; // نار ضحك قصف تاج


// ===== ألعاب لوحية 🎲❌⭕: لودو وإكس أو ضد الكمبيوتر أو دعوة عضو لحظيا =====
// الحالة الحية في الذاكرة والسيرفر هو الحكم في كل نقلة؛ النقاط والدهب والإحصائيات تتحفظ في العضوية.
const boardGames=new Map();
const LUDO_SAFE=new Set([0,8,13,21,26,34,39,47]);
const LUDO_START=[0,26]; // أحمر ثم أصفر على لوحة 52 خانة
function boardPrizeSettings(){return ownerSettings().boardGames}
function boardPublic(g){
  if(!g)return null;
  const {cpuTimer,...rest}=g;
  return {...rest,players:g.players.map(p=>({...p})),
    board:g.board?[...g.board]:undefined,
    pieces:g.pieces?g.pieces.map(x=>[...x]):undefined,
    legal:[...(g.legal||[])],log:[...(g.log||[])].slice(-8),score:{...g.score}};
}
function boardSend(g,event){
  const payload={type:'boardGame',event:event||'state',game:boardPublic(g)};
  for(const p of g.players)if(p.id!=='cpu')sendToNick(p.nick,payload);
}
function boardLog(g,text){g.log=g.log||[];g.log.push(text);g.log=g.log.slice(-20);g.updated=Date.now()}
function boardCleanup(){
  const now=Date.now();
  for(const [id,g] of boardGames){
    if(g.status==='pending'&&now-g.created>2*60000){g.status='cancelled';boardLog(g,'انتهت مدة الدعوة');boardSend(g,'expired')}
    if(['finished','declined','cancelled'].includes(g.status)&&now-g.updated>30*60000){
      clearTimeout(g.cpuTimer);boardGames.delete(id);}
  }
}
function boardPlayerUser(p){return db.users.find(u=>u.id===p.id)||null}
function boardFinish(g,winnerIdx,reason){
  g.status='finished';g.winner=winnerIdx;g.draw=winnerIdx===null;g.dice=null;g.legal=[];
  g.rematchBy=null;clearTimeout(g.cpuTimer);
  if(winnerIdx===null){g.score.draws=(g.score.draws||0)+1;boardLog(g,'🤝 تعادل!')}
  else{
    const p=g.players[winnerIdx];g.score[p.nick]=(g.score[p.nick]||0)+1;
    boardLog(g,'🏆 '+p.nick+' كسب '+(g.kind==='ludo'?'اللودو 🎲':'إكس أو ❌⭕')+(reason?' ('+reason+')':''));
    const u=boardPlayerUser(p);
    if(u&&!g.prizeAwarded){
      g.prizeAwarded=true;
      const st=boardPrizeSettings();
      const gold=g.kind==='ludo'
        ?(g.mode==='computer'?st.ludoComputerGold:st.ludoGold)
        :(g.mode==='computer'?st.xoComputerGold:st.xoGold);
      g.prize=Math.max(0,Math.floor(Number(gold)||0));
      if(g.prize&&!isMalik(u))u.gold=(u.gold||0)+g.prize;
      addPoints(u,g.kind==='ludo'?30:10);
      u.stats=u.stats||{};const key=g.kind==='ludo'?'ludoWins':'xoWins';u.stats[key]=(u.stats[key]||0)+1;
      db.gameLog=db.gameLog||[];
      db.gameLog.unshift({nick:u.nick,text:'كسب '+(g.kind==='ludo'?'لودو 🎲':'إكس أو ❌⭕')+
        ' ضد '+g.players[1-winnerIdx].nick+(g.prize?' وخد '+g.prize+' دهب 🪙':''),ts:Date.now()});
      db.gameLog=db.gameLog.slice(0,200);
      notify(u.id,'game','🏆 كسبت '+(g.kind==='ludo'?'اللودو':'إكس أو')+(g.prize?' وخدت '+g.prize+' دهب 🪙':''));
      save();broadcastPresence();
      for(const c of clients)if(c.user&&c.user.id===u.id)send(c,{type:'me',user:privateUser(u)});
    }
  }
  g.updated=Date.now();boardSend(g,'finished');
}
function xoWinner(board){
  const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for(const line of lines){const [a,b,c]=line;
    if(board[a]&&board[a]===board[b]&&board[a]===board[c])return {symbol:board[a],line};}
  return board.every(Boolean)?{symbol:'draw',line:[]}:null;
}
function xoBestMove(board,meSym,oppSym){
  const empty=board.map((v,i)=>v?null:i).filter(v=>v!==null);
  const minimax=(b,turn,depth)=>{
    const w=xoWinner(b);
    if(w)return w.symbol===meSym?10-depth:w.symbol==='draw'?0:depth-10;
    let best=turn===meSym?-99:99;
    for(let i=0;i<9;i++)if(!b[i]){b[i]=turn;const s=minimax(b,turn===meSym?oppSym:meSym,depth+1);b[i]='';
      best=turn===meSym?Math.max(best,s):Math.min(best,s);}
    return best;
  };
  let best=-99,moves=[];
  for(const i of empty){board[i]=meSym;const s=minimax(board,oppSym,0);board[i]='';
    if(s>best){best=s;moves=[i]}else if(s===best)moves.push(i);}
  return moves[Math.floor(Math.random()*moves.length)];
}
function xoCpuMove(g){
  const cpuIdx=g.players.findIndex(p=>p.id==='cpu');
  if(cpuIdx<0||g.turn!==cpuIdx||g.status!=='playing')return;
  const meSym=g.players[cpuIdx].symbol,oppSym=g.players[1-cpuIdx].symbol;
  const empty=g.board.map((v,i)=>v?null:i).filter(v=>v!==null);
  if(!empty)return;
  let cell;
  const diff=g.difficulty||'normal';
  if(diff==='easy'&&Math.random()<0.7)cell=empty[Math.floor(Math.random()*empty.length)];
  else if(diff==='normal'&&Math.random()<0.25)cell=empty[Math.floor(Math.random()*empty.length)];
  else cell=xoBestMove([...g.board],meSym,oppSym);
  boardApplyXo(g,cpuIdx,cell);
}
function boardApplyXo(g,idx,cell){
  g.board[cell]=g.players[idx].symbol;g.lastMove=cell;
  boardLog(g,g.players[idx].nick+' لعب '+g.players[idx].symbol);
  const w=xoWinner(g.board);
  if(w){g.winLine=w.line;
    if(w.symbol==='draw')boardFinish(g,null);
    else boardFinish(g,g.players.findIndex(p=>p.symbol===w.symbol));
    return;}
  g.turn=1-idx;g.updated=Date.now();boardSend(g,'move');boardMaybeCpu(g);
}
function ludoAbs(playerIdx,progress){
  if(progress<0||progress>50)return null;
  return (LUDO_START[playerIdx]+progress)%52;
}
function ludoLegal(g,idx,dice){
  const out=[];
  g.pieces[idx].forEach((pos,piece)=>{
    if(pos===56)return;
    if(pos===-1){if(dice===6)out.push(piece);return;}
    if(pos+dice<=56)out.push(piece);
  });
  return out;
}
function ludoCpuChoose(g,idx){
  let best=g.legal[0],bestScore=-1e9;
  for(const piece of g.legal){
    const from=g.pieces[idx][piece];
    const to=from===-1?0:from+g.dice;
    let score=Math.random()*4+to;
    if(from===-1)score+=35;
    if(to===56)score+=60;
    if(to>=51)score+=25;
    const abs=ludoAbs(idx,to);
    if(abs!==null&&LUDO_SAFE.has(abs))score+=22;
    if(abs!==null&&!LUDO_SAFE.has(abs)&&g.pieces[1-idx].some(p=>ludoAbs(1-idx,p)===abs))score+=80;
    // اهرب لو قطعة مهددة من ورا الخصم
    const fromAbs=ludoAbs(idx,from);
    if(fromAbs!==null&&!LUDO_SAFE.has(fromAbs)&&g.pieces[1-idx].some(p=>{
      const a=ludoAbs(1-idx,p);return a!==null&&((fromAbs-a+52)%52)>=1&&((fromAbs-a+52)%52)<=6;}))score+=30;
    if(score>bestScore){bestScore=score;best=piece;}
  }
  return best;
}
function boardApplyLudoRoll(g,idx,forcedDice){
  const dice=forcedDice||(1+Math.floor(Math.random()*6));
  g.dice=dice;g.lastDice=dice;g.legal=ludoLegal(g,idx,dice);
  boardLog(g,'🎲 '+g.players[idx].nick+' رمى '+dice);
  if(!g.legal.length){
    boardLog(g,g.players[idx].nick+' ما عندوش نقلة ممكنة، الدور عدى');
    g.dice=null;g.turn=1-idx;g.updated=Date.now();boardSend(g,'roll');boardMaybeCpu(g);return;
  }
  g.updated=Date.now();boardSend(g,'roll');
  if(g.players[idx].id==='cpu'){
    clearTimeout(g.cpuTimer);
    g.cpuTimer=setTimeout(()=>{if(g.status==='playing'&&g.turn===idx&&g.dice)
      boardApplyLudoMove(g,idx,ludoCpuChoose(g,idx))},750);
  }
}
function boardApplyLudoMove(g,idx,piece){
  const dice=g.dice,from=g.pieces[idx][piece];
  const to=from===-1?0:from+dice;
  g.pieces[idx][piece]=to;g.lastMove={player:idx,piece,from,to};
  let captured=0;
  const abs=ludoAbs(idx,to);
  if(abs!==null&&!LUDO_SAFE.has(abs)){
    g.pieces[1-idx]=g.pieces[1-idx].map(p=>{
      if(ludoAbs(1-idx,p)===abs){captured++;return -1;}return p;});
  }
  boardLog(g,g.players[idx].nick+' حرك قطعة '+(from===-1?'من البيت للبداية':'لخانة '+(to===56?'النهاية 🏠':to))+
    (captured?' وأكل '+captured+' من قطع '+g.players[1-idx].nick+' 💥':''));
  g.dice=null;g.legal=[];
  if(g.pieces[idx].every(p=>p===56)){boardFinish(g,idx);return;}
  const extra=dice===6||captured>0||to===56;
  if(extra)boardLog(g,g.players[idx].nick+' ليه رمية تانية '+(dice===6?'عشان جاب 6 🎲':captured?'عشان أكل 💥':'عشان وصل قطعة للبيت 🏠'));
  else g.turn=1-idx;
  g.updated=Date.now();boardSend(g,'move');boardMaybeCpu(g);
}
function boardMaybeCpu(g){
  if(!g||g.status!=='playing'||g.mode!=='computer')return;
  const idx=g.turn;
  if(g.players[idx].id!=='cpu')return;
  clearTimeout(g.cpuTimer);
  g.cpuTimer=setTimeout(()=>{
    if(g.status!=='playing'||g.turn!==idx)return;
    if(g.kind==='xo')xoCpuMove(g);
    else if(!g.dice)boardApplyLudoRoll(g,idx);
  },750);
}
function boardResetRound(g){
  g.round=(g.round||1)+1;g.status='playing';g.winner=null;g.draw=false;g.prize=0;g.prizeAwarded=false;
  g.rematchBy=null;g.dice=null;g.lastDice=null;g.legal=[];g.lastMove=null;g.winLine=[];
  if(g.kind==='xo'){
    g.board=Array(9).fill('');
    g.players[0].symbol=g.round%2?'X':'O';g.players[1].symbol=g.players[0].symbol==='X'?'O':'X';
    g.turn=g.players.findIndex(p=>p.symbol==='X');
  }else{
    g.pieces=[[-1,-1,-1,-1],[-1,-1,-1,-1]];
    g.turn=(g.round-1)%2;
  }
  boardLog(g,'🔁 جولة جديدة رقم '+g.round+'، الدور على '+g.players[g.turn].nick);
  g.updated=Date.now();boardSend(g,'rematch');boardMaybeCpu(g);
}
function boardCreate(kind,me,opponent,mode,difficulty){
  const g={id:crypto.randomUUID(),kind,mode,status:mode==='computer'?'playing':'pending',
    difficulty:['easy','normal','hard'].includes(difficulty)?difficulty:'normal',
    players:[
      {id:me.id,nick:me.nick,avatar:imgUrl(me,'avatar'),rank:me.rank,symbol:'X',color:'red'},
      mode==='computer'
        ?{id:'cpu',nick:'الكمبيوتر 🤖',avatar:'',rank:'guest',symbol:'O',color:'yellow'}
        :{id:opponent.id,nick:opponent.nick,avatar:imgUrl(opponent,'avatar'),rank:opponent.rank,symbol:'O',color:'yellow'}],
    turn:0,winner:null,draw:false,score:{},round:1,prize:0,prizeAwarded:false,rematchBy:null,
    board:kind==='xo'?Array(9).fill(''):undefined,
    pieces:kind==='ludo'?[[-1,-1,-1,-1],[-1,-1,-1,-1]]:undefined,
    dice:null,lastDice:null,legal:[],lastMove:null,winLine:[],log:[],created:Date.now(),updated:Date.now()};
  boardLog(g,mode==='computer'
    ?'بدأت '+(kind==='ludo'?'لودو 🎲':'إكس أو ❌⭕')+' ضد الكمبيوتر، دورك يا '+me.nick
    :me.nick+' دعا '+opponent.nick+' للعب '+(kind==='ludo'?'لودو 🎲':'إكس أو ❌⭕'));
  boardGames.set(g.id,g);
  return g;
}
function handleBoardGame(ws,me,m){
  boardCleanup();
  const action=String(m.action||'');
  const err=text=>send(ws,{type:'error',text});
  if(action==='list'||action==='sync'){
    const mine=[...boardGames.values()].filter(g=>g.players.some(p=>p.id===me.id))
      .sort((a,b)=>b.updated-a.updated).slice(0,10).map(boardPublic);
    send(ws,{type:'boardGameList',games:mine});return;
  }
  if(action==='create'){
    const kind=m.kind==='ludo'?'ludo':m.kind==='xo'?'xo':'';
    if(!kind)return err('اختار لعبة صح');
    if(!featureOn('games',me)||!featureOn(kind,me))
      return err((kind==='ludo'?'🎲 اللودو':'❌⭕ إكس أو')+' مقفولة من المالك دلوقتي');
    const mode=m.mode==='member'?'member':'computer';
    if(mode==='computer'){
      const g=boardCreate(kind,me,null,mode,m.difficulty);boardSend(g,'created');return;
    }
    if(me.rank==='guest')return err('دعوة عضو للعب للعضو المسجل بس، وانت تقدر تلعب ضد الكمبيوتر');
    const targetNick=cleanNick(m.to);
    const target=db.users.find(u=>u.nick===targetNick);
    if(!target||target.id===me.id)return err('اختار عضو تاني تدعوه للعب');
    if(isBlocked(target.id,me.id)||isBlocked(me.id,target.id))return err('ما تقدرش تدعي العضو ده');
    if(![...clients].some(c=>c.user&&c.user.id===target.id))return err(targetNick+' مش متصل دلوقتي');
    const existing=[...boardGames.values()].find(g=>g.kind===kind&&['pending','playing'].includes(g.status)&&
      g.players.some(p=>p.id===me.id)&&g.players.some(p=>p.id===target.id));
    if(existing){send(ws,{type:'boardGame',event:'state',game:boardPublic(existing)});
      return err('فيه لعبة شغالة أو دعوة مستنية بينك وبين '+targetNick+' خلاص');}
    const g=boardCreate(kind,me,target,mode,m.difficulty);
    boardSend(g,'invite');
    notify(target.id,'game',me.nick+' دعاك تلعب '+(kind==='ludo'?'لودو 🎲':'إكس أو ❌⭕'));
    return;
  }
  const g=boardGames.get(String(m.gameId||''));
  if(!g)return err('اللعبة دي خلصت أو مش موجودة');
  const idx=g.players.findIndex(p=>p.id===me.id);
  if(idx<0)return err('انت مش طرف في اللعبة دي');
  if(!featureOn('games',me)||!featureOn(g.kind,me))
    return err('اللعبة دي مقفولة من المالك دلوقتي');
  if(action==='accept'){
    if(g.status!=='pending'||idx!==1)return err('الدعوة دي مش مستنية قبولك');
    g.status='playing';g.turn=0;boardLog(g,'✅ '+me.nick+' قبل الدعوة، الدور على '+g.players[0].nick);
    g.updated=Date.now();boardSend(g,'accepted');return;
  }
  if(action==='decline'){
    if(g.status!=='pending'||idx!==1)return err('الدعوة دي مش مستنية ردك');
    g.status='declined';boardLog(g,'❌ '+me.nick+' رفض الدعوة');g.updated=Date.now();boardSend(g,'declined');return;
  }
  if(action==='cancel'){
    if(g.status!=='pending'||idx!==0)return err('ما تقدرش تلغي الدعوة دي');
    g.status='cancelled';boardLog(g,me.nick+' لغى الدعوة');g.updated=Date.now();boardSend(g,'cancelled');return;
  }
  if(action==='resign'||action==='leave'){
    if(g.status==='pending'){g.status='cancelled';boardLog(g,me.nick+' ساب الدعوة');g.updated=Date.now();boardSend(g,'cancelled');return;}
    if(g.status!=='playing')return err('اللعبة خلصت خلاص');
    boardFinish(g,1-idx,me.nick+' انسحب');return;
  }
  if(action==='rematch'){
    if(g.status!=='finished')return err('الريماتش بعد ما اللعبة تخلص');
    if(g.mode==='computer'){boardResetRound(g);return;}
    if(g.rematchBy&&g.rematchBy!==me.nick){boardResetRound(g);return;}
    g.rematchBy=me.nick;boardLog(g,'🔁 '+me.nick+' طلب ريماتش، مستني موافقة '+g.players[1-idx].nick);
    g.updated=Date.now();boardSend(g,'rematchRequest');
    const other=boardPlayerUser(g.players[1-idx]);
    if(other)notify(other.id,'game',me.nick+' طلب ريماتش '+(g.kind==='ludo'?'لودو 🎲':'إكس أو ❌⭕'));
    return;
  }
  if(action==='rematchDecline'){
    if(g.status!=='finished'||!g.rematchBy||g.rematchBy===me.nick)return err('مافيش طلب ريماتش مستني ردك');
    boardLog(g,me.nick+' رفض الريماتش');g.rematchBy=null;g.updated=Date.now();boardSend(g,'rematchDeclined');return;
  }
  if(g.status!=='playing')return err('اللعبة مش شغالة دلوقتي');
  if(g.turn!==idx)return err('استنى دورك يا بطل، الدور على '+g.players[g.turn].nick);
  if(g.kind==='xo'&&action==='cell'){
    const cell=Number(m.cell);
    if(!Number.isInteger(cell)||cell<0||cell>8||g.board[cell])return err('الخانة دي مش فاضية');
    boardApplyXo(g,idx,cell);return;
  }
  if(g.kind==='ludo'&&action==='roll'){
    if(g.dice)return err('انت رميت خلاص، اختار قطعة تحركها');
    boardApplyLudoRoll(g,idx);return;
  }
  if(g.kind==='ludo'&&action==='move'){
    const piece=Number(m.piece);
    if(!g.dice||!g.legal.includes(piece))return err('النقلة دي مش ممكنة، اختار قطعة منورة');
    boardApplyLudoMove(g,idx,piece);return;
  }
  err('أمر لعبة مش معروف');
}

// ===== v3.10 مرح: معارك 1v1 + قصف خفيف + ملصق فوري + ايه اللي فاتني =====
const battles=new Map();
const BATTLE_KINDS={typing:'⌨️ سرعة كتابة',rhyme:'🎤 قافية',question:'❓ أسئلة',guess:'🔢 تخمين رقم'};
const TYPING_PHRASES=['فلاشوو شات يجمعنا دايما','الغرفة نورت بوجود الحبايب','مين يقدر على سرعة صوابعي','السهرة حلوة والصحبة أحلى','اكتب بسرعة واكسب النقاط'];
const RHYME_WORDS=[{w:'نور',end:'ور'},{w:'قمر',end:'مر'},{w:'حب',end:'حب'},{w:'ليل',end:'يل'},{w:'ورد',end:'رد'},{w:'سلام',end:'لام'}];
function battlePublic(b){return {id:b.id,kind:b.kind,kindLabel:BATTLE_KINDS[b.kind],room:b.room,
  players:b.players.map(x=>x.nick),status:b.status,prompt:b.status==='playing'?b.prompt:'',
  scores:b.scores,deadline:b.deadline||0,countdown:b.countdown||0,winner:b.winner||'',answer:b.status==='finished'?b.answerText:''}}
function battleBroadcast(b){broadcastRoom(b.room,{type:'battle',battle:battlePublic(b)})}
function battleFinish(b,winnerNick,reason){
  if(b.status==='finished')return;
  b.status='finished'; b.winner=winnerNick||''; clearTimeout(b.timer); clearInterval(b.tick);
  if(winnerNick){
    const w=db.users.find(u=>u.nick===winnerNick);
    if(w){addPoints(w,funSettings().battlePoints||50); bumpDaily(w,'battlesWon');
      if(b.kind==='rhyme'){bumpDaily(w,'rhymeWins');grantAchievement(w,'rhyme_king');}
      grantAchievement(w,'battle_winner');}
    sysMsg(b.room,'⚔️ '+winnerNick+' كسب معركة '+BATTLE_KINDS[b.kind]+' وخد '+(funSettings().battlePoints||50)+' نقطة'+(dailyTitle(w)?' · لقبه النهارده '+dailyTitle(w):''));
  }else sysMsg(b.room,'⚔️ معركة '+BATTLE_KINDS[b.kind]+' خلصت تعادل'+(reason?' — '+reason:''));
  save(); battleBroadcast(b); broadcastPresence();
  setTimeout(()=>battles.delete(b.id),60000);
}
function battleStart(b){
  b.status='countdown'; b.countdown=3; battleBroadcast(b);
  sysMsg(b.room,'⚔️ معركة '+BATTLE_KINDS[b.kind]+' بين '+b.players[0].nick+' و'+b.players[1].nick+' تبدأ بعد 3..2..1');
  b.tick=setInterval(()=>{
    b.countdown--;
    if(b.countdown>0){battleBroadcast(b);return;}
    clearInterval(b.tick);
    b.status='playing';
    const secs=b.kind==='typing'?25:40;
    b.deadline=Date.now()+secs*1000;
    if(b.kind==='typing'){b.answerText=TYPING_PHRASES[Math.floor(Math.random()*TYPING_PHRASES.length)];
      b.prompt='اكتب الجملة دي بالظبط وبسرعة: «'+b.answerText+'»';}
    else if(b.kind==='rhyme'){const r=RHYME_WORDS[Math.floor(Math.random()*RHYME_WORDS.length)];
      b.rhymeEnd=r.end; b.answerText='قافية على «'+r.w+'»';
      b.prompt='اكتب سطر قافية ينتهي بـ«'+r.end+'» زي كلمة '+r.w+' 🎤';}
    else if(b.kind==='question'){const q=QUIZ_BANK[Math.floor(Math.random()*QUIZ_BANK.length)];
      b.answers=q.answers; b.answerText=q.answerText||q.answers[0];
      b.prompt='❓ '+q.q;}
    else{b.secret=1+Math.floor(Math.random()*100); b.answerText='الرقم كان '+b.secret;
      b.prompt='🔢 خمن رقم من 1 لـ100، وهنقولك أعلى ولا أقل';}
    battleBroadcast(b);
    b.timer=setTimeout(()=>{
      if(b.kind==='guess'&&Object.keys(b.best).length){
        const sorted=Object.entries(b.best).sort((a,c)=>a[1]-c[1]);
        if(sorted.length===1||sorted[0][1]<sorted[1][1])return battleFinish(b,sorted[0][0],'الأقرب للرقم');
      }
      battleFinish(b,'','الوقت خلص');
    },secs*1000);
  },1000);
}
function handleBattle(ws,me,m){
  const err=t=>send(ws,{type:'error',text:t});
  if(funSettings().battles===false&&!isMalik(me))return err('⚔️ المعارك مقفولة من المالك دلوقتي');
  if(me.rank==='guest')return err('⚔️ المعارك للعضو المسجل بس');
  const action=String(m.action||'');
  if(action==='invite'){
    const kind=BATTLE_KINDS[m.kind]?m.kind:'typing';
    const targetNick=cleanNick(m.to);
    const target=db.users.find(u=>u.nick===targetNick);
    if(!target||target.id===me.id)return err('اختار عضو تاني تتحداه');
    if(isBlocked(target.id,me.id)||isBlocked(me.id,target.id))return err('ما تقدرش تتحدى العضو ده');
    if(![...clients].some(c=>c.user&&c.user.id===target.id&&c.room===ws.room))
      return err(targetNick+' مش موجود في الغرفة دي دلوقتي');
    if([...battles.values()].some(b=>['pending','countdown','playing'].includes(b.status)&&
      b.players.some(x=>x.id===me.id||x.id===target.id)))return err('فيه معركة شغالة أو دعوة مستنية خلاص');
    const b={id:crypto.randomUUID(),kind,room:ws.room,status:'pending',
      players:[{id:me.id,nick:me.nick},{id:target.id,nick:target.nick}],
      scores:{},best:{},attempts:{},prompt:'',deadline:0,countdown:0,winner:'',answerText:'',ts:Date.now()};
    battles.set(b.id,b);
    battleBroadcast(b);
    notify(target.id,'battle',me.nick+' دعاك لمعركة '+BATTLE_KINDS[kind]+' ⚔️');
    sysMsg(ws.room,'⚔️ '+me.nick+' دعا '+targetNick+' لمعركة '+BATTLE_KINDS[kind]+' — مستني القبول');
    b.timer=setTimeout(()=>{if(b.status==='pending'){b.status='finished';battleBroadcast(b);
      sysMsg(b.room,'⚔️ دعوة معركة '+me.nick+' و'+targetNick+' انتهت من غير رد');
      setTimeout(()=>battles.delete(b.id),30000);}},60000);
    return;
  }
  const b=battles.get(String(m.battleId||''));
  if(!b)return err('المعركة دي خلصت أو مش موجودة');
  const idx=b.players.findIndex(x=>x.id===me.id);
  if(idx<0)return err('انت مش طرف في المعركة دي');
  if(action==='accept'){
    if(b.status!=='pending'||idx!==1)return err('الدعوة دي مش مستنية قبولك');
    clearTimeout(b.timer); battleStart(b); return;
  }
  if(action==='decline'||action==='cancel'){
    if(b.status==='finished')return;
    clearTimeout(b.timer); clearInterval(b.tick);
    b.status='finished'; battleBroadcast(b);
    sysMsg(b.room,'⚔️ '+me.nick+(action==='decline'?' رفض':' لغى')+' المعركة');
    setTimeout(()=>battles.delete(b.id),30000); return;
  }
  if(action==='answer'){
    if(b.status!=='playing')return err('استنى العد التنازلي يخلص');
    const text=String(m.text||'').trim().slice(0,300); if(!text)return;
    b.attempts[me.nick]=(b.attempts[me.nick]||0)+1;
    if(b.attempts[me.nick]>30)return err('محاولات كتير، هدي شوية');
    let win=false,hint='';
    if(b.kind==='typing')win=normLoose(text)===normLoose(b.answerText);
    else if(b.kind==='rhyme'){const clean=normLoose(text).replace(/[^ء-ي ]/g,'').trim();
      win=clean.length>=8&&clean.endsWith(b.rhymeEnd);
      if(!win)hint='القافية لازم تنتهي بـ«'+b.rhymeEnd+'» وسطرك أطول شوية 🎤';}
    else if(b.kind==='question')win=answerMatches(text,b.answers||[]);
    else{const n=Number(text.replace(/[٠-٩]/g,ch=>'٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
      if(!Number.isInteger(n)||n<1||n>100)return err('اكتب رقم من 1 لـ100');
      b.best[me.nick]=Math.min(b.best[me.nick]??999,Math.abs(n-b.secret));
      win=n===b.secret; hint=win?'':'الرقم '+(n<b.secret?'أعلى ⬆️':'أقل ⬇️')+' من '+n;}
    if(win){b.scores[me.nick]=(b.scores[me.nick]||0)+1;return battleFinish(b,me.nick);}
    send(ws,{type:'battleHint',battleId:b.id,text:hint||'لسه مش صح، حاول تاني 💪'});
    return;
  }
  err('أمر معركة مش معروف');
}
const roastCool=new Map(), artCool=new Map();
const ROAST_LINES=[
 'يا {t} انت داخل الغرفة بثقة واحد جايب العيد معاه 😂🔥',
 'يا {t} حضورك عامل زي المنبه: الكل صاحي وبيضحك ⏰😂',
 'يا {t} انت نجم الغرفة بس النجوم بتلمع وانت بتنور زيادة ⭐💥',
 'يا {t} كلامك سريع لدرجة إن ميلو طلبت استراحة قهوة ☕😂',
 'يا {t} انت أسطورة بس الأسطورة محتاجة تحديث بسيط 👑😂',
 'يا {t} دخولك عمل زلزال ضحك في الغرفة كلها 🌍😂'];
function handleRoast(ws,me,text){
  if(funSettings().roast===false)return false;
  const m=String(text).match(/(?:@فلاشووو|@فلاشوو|@ميلو|ميلو|فلاشووو)\s+اقصف\s+@?(.+?)\s*$/);
  if(!m)return false;
  const targetNick=cleanNick(m[1]);
  const target=[...db.users,...guests.values()].find(u=>u.nick===targetNick);
  if(!target){send(ws,{type:'error',text:'مش لاقي '+targetNick+' عشان أقصفه، اكتب اسمه بالظبط'});return true;}
  if(isBlocked(target.id,me.id)){send(ws,{type:'error',text:ignoreError(me,target)||(targetNick+' متجاهلك، مافيش قصف')});return true;}
  const last=roastCool.get(me.id)||0;
  if(Date.now()-last<20000){send(ws,{type:'error',text:'هدي القصف شوية يا بطل، استنى ثواني 💥'});return true;}
  roastCool.set(me.id,Date.now());
  setTimeout(()=>miloSay(ws.room,'💥 '+pickVaried(me.nick,ROAST_LINES).replace('{t}',targetNick)+' — قصف خفيف بمحبة يا جماعة 😂'),500);
  return true;
}
function handleArt(ws,me,text){
  if(funSettings().art===false)return false;
  const m=String(text).match(/(?:ميلو|@فلاشووو|فلاشووو)\s+(?:اعملي|ارسمي|صممي|اعمل|ارسم)\s+(?:ملصق|صورة|ستيكر)\s*(.*)$/);
  if(!m)return false;
  const last=artCool.get(me.id)||0;
  if(Date.now()-last<15000){send(ws,{type:'error',text:'استنى ثواني بين كل ملصق والتاني 🎨'});return true;}
  artCool.set(me.id,Date.now());
  const idea=(m[1]||'فلاشوو يجمعنا').trim().slice(0,60)||'فلاشوو يجمعنا';
  const escXml=x=>String(x).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  const emojis=['👑','🔥','💎','🌹','🎵','⭐','💖','🎉'];
  const em=emojis[Math.abs([...idea].reduce((a,c)=>a+c.charCodeAt(0),0))%emojis.length];
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420">'
    +'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    +'<stop offset="0" stop-color="#1a1200"/><stop offset=".5" stop-color="#b8860b"/><stop offset="1" stop-color="#d500f9"/></linearGradient></defs>'
    +'<rect width="640" height="420" rx="36" fill="url(#g)"/>'
    +'<circle cx="320" cy="150" r="86" fill="#ffffff22" stroke="#ffd54f" stroke-width="5"/>'
    +'<text x="320" y="188" font-size="96" text-anchor="middle">'+em+'</text>'
    +'<text x="320" y="300" font-size="40" font-weight="bold" fill="#fff" text-anchor="middle" font-family="sans-serif">'+escXml(idea)+'</text>'
    +'<text x="320" y="355" font-size="24" fill="#ffe082" text-anchor="middle" font-family="sans-serif">فلاشوو شات ✨ من ميلو لـ '+escXml(me.nick)+'</text></svg>';
  const image='data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
  const msg={id:crypto.randomUUID(),room:ws.room,from:MILO_USER,
    text:'🎨 عملتلك ملصق فوري يا '+me.nick+': «'+idea+'»',sticker:'',image,audio:'',reactions:{},ts:Date.now()};
  db.messages.push(msg); save();
  broadcastRoom(ws.room,{type:'msg',...msg});
  return true;
}
// v3.10.10: «إيه اللي فاتني» خاص بالعضو اللي طلبه بس — الطلب نفسه ما يتنشرش في العام،
// والملخص بيتبعت على سوكيت الطالب لوحده في لوحة خاصة، ومش بيتحفظ في رسائل الغرفة ولا الخاص.
const missedSummaryLast = new Map();
function isMissedSummaryRequest(text, miloContext){
  let t = normAnswer(text); // مش normLoose عشان «اللي» ما تتحولش «لي»
  if(!t) return false;
  t = t.replace(/^(يا\s+)?ميلو\s+/, '').replace(/\s+(يا\s+)?ميلو$/, '').trim();
  if(/^(ايه|اي|شو|شنو)?\s*(اللي\s+)?فاتني(\s+ايه)?$/.test(t)) return true;
  if(/^فاتني\s+ايه$/.test(t)) return true;
  if(/^(لخص|لخصي|ملخص)(\s+(الغرفه|القعده|الكلام|اخر\s+.*|اللي\s+فاتني))?$/.test(t)) return true;
  if(/^ايه\s+اللي\s+حصل(\s+في\s+الغرفه)?$/.test(t)) return true;
  // لما الكلام موجه لميلو أصلًا، أي طلب تلخيص واضح يتحول لخاص بدل ما يرد في العام.
  if(miloContext && /(فاتني|لخص|ملخص|ايه اللي حصل)/.test(t)) return true;
  return false;
}
function summaryLast10(ws,me){
  if(funSettings().summary===false){send(ws,{type:'error',text:'⏰ ملخص اللي فاتك مقفول من المالك دلوقتي'});return true;}
  const now=Date.now(), last=missedSummaryLast.get(me.id)||0;
  if(now-last<1200){send(ws,{type:'error',text:'⏰ استنى ثانية والملخص الخاص يجهز ليك'});return true;}
  missedSummaryLast.set(me.id,now);
  const cut=now-10*60000;
  const msgs=db.messages.filter(x=>x.room===ws.room&&x.ts>=cut);
  const by={}; msgs.forEach(x=>{const n=x.from&&x.from.nick;if(n)by[n]=(by[n]||0)+1;});
  const top=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,4)
    .map(x=>x[0]+' ('+x[1]+')').join('، ')||'مافيش حد اتكلم';
  const mentions=msgs.filter(x=>String(x.text||'').includes(me.nick)).length;
  const songs=msgs.filter(x=>x.yt||/youtube|youtu\.be|🎵/.test(String(x.text||''))).length;
  const stickers=msgs.filter(x=>x.sticker).length;
  const lastMsgs=msgs.slice(-3).map(x=>(x.from&&x.from.nick)+': '+String(x.text||'ملصق').slice(0,50)).join(' | ');
  // send(ws) فقط: لا broadcastRoom ولا db.messages ولا db.privates.
  send(ws,{type:'missedSummary',private:true,room:ws.room,ts:now,
    title:'⏰ إيه اللي فاتني آخر 10 دقايق',
    text:'اللي فاتك آخر 10 دقايق يا '+me.nick+': '+msgs.length+' رسالة، أنشط ناس: '+top
      +' · منشنات ليك: '+mentions+' · أغاني/روابط: '+songs+' · ملصقات: '+stickers
      +(lastMsgs?' · آخر كلام: '+lastMsgs:' · الغرفة كانت هادية')});
  return true;
}
setInterval(()=>{for(const c of [...clients]){
  // موبايل في الخلفية ممكن يجمد المؤقتات: نستحمل غياب نبضتين قبل قطع الاتصال
  c._missedPongs=c.isAlive===false?(c._missedPongs||0)+1:0;
  if(c._missedPongs>=3){try{c.terminate()}catch(e){}removeClient(c);continue;}
  c.isAlive=false;try{c.ping()}catch(e){}
}},45000).unref();
wss.on('connection', (ws, req) => {
  // v3.10.41: سقف اتصالات يحمي ذاكرة الاستضافة المجانية من موجة دخول تخنق السيرفر
  if (clients.size >= (Number(process.env.MAX_CLIENTS) || 2000)) { try { ws.close(1013, 'busy'); } catch (e) {} return; }
  ws.isAlive=true;ws.on('pong',()=>{ws.isAlive=true});
  const url = new URL(req.url, 'http://x');
  expireTimedBans();
  const user = userByToken(url.searchParams.get('token') || '');
  if(user)clearVpnBanForExempt(user);
  if (!user || user.banned) { ws.close(); return; }
  if (maintenanceBlock(user)) { try{ws.send(JSON.stringify({type:'kicked',reason:'🛠️ '+maintenanceBlock(user)}))}catch(e){} ws.close(); return; }
  req.query=Object.fromEntries(url.searchParams.entries());
  const _wsInfo=captureConn(user, req);
  const _secMsg=entrySecurity(user,_wsInfo,'join');
  if(_secMsg){try{ws.send(JSON.stringify({type:'kicked',reason:_secMsg}))}catch(e){} ws.close(); return;}
  const _vpnMsg=vpnBlock(user,_wsInfo);
  if(_vpnMsg){try{ws.send(JSON.stringify({type:'kicked',reason:_vpnMsg}))}catch(e){} ws.close(); return;}
  recordDetection(user,req,'join',_wsInfo);
  ws.user = user; ws._detectInfo=_wsInfo;
  const wantedRoom=db.rooms.find(r=>r.id===url.searchParams.get('room'));
  ws.room = (wantedRoom&&!wantedRoom.passHash&&!wantedRoom.closed?wantedRoom:
    (db.rooms.find(r => !r.passHash) || db.rooms[0])).id;
  addClient(ws);
  // v3.10.38: طلبات التحدث المعلقة بتيجي مع الترحيب عشان العدد يظهر فوق أيقونة التحدث فوق فورا
  send(ws, { type: 'welcome', room: ws.room, user: user.rank === 'guest' ? publicUser(user) : privateUser(user),
    rooms: publicRooms(), announcement: db.announcement || '', songs: db.songs.slice(-30), stories:(pruneStories(),db.stories.slice().reverse().slice(0,50)), welcomeVideo:(db.settings&&db.settings.welcomeVideo)||null, voiceRooms:voiceList(), talk:talkListFor(user) });
  send(ws, { type: 'history', room: ws.room, messages: visibleHistory(user, ws.room) });
  send(ws, { type: 'privateHistory', messages: visiblePrivates(user) });
  setTimeout(()=>{try{sendPendingGiftHolograms(ws,user)}catch(e){}},900); // v3.10.65 أفلام هدايا وصلت وهو غير متصل
  if(!announceEntrance(ws,user,ws.room,{fresh:url.searchParams.get('fresh')==='1'}))
    sysMsg(ws.room, `${user.nick} : has joined the room [ ${rankDisplay(user)} ]`);
  db.recentJoiners=db.recentJoiners||[]; db.recentJoiners.push({nick:user.nick,rank:user.rank,room:ws.room,ts:Date.now()});
  db.recentJoiners=db.recentJoiners.slice(-100); save();
  if((!db.settings||db.settings.miloEnabled!==false) && db.lastEventDay!==dayKey()){
    db.lastEventDay=dayKey(); save();
    const ev=todayEvent();
    setTimeout(()=>miloSay(ws.room,'🎉 فعالية النهارده ('+ev.day+'): '+ev.name+' — '+ev.desc+
      ' · شوف تحدي اليوم ولوحة الصدارة من زرار 🏆'),1200);
  }
  if (user.autoWelcome) sysMsg(ws.room, '✋ ' + user.nick + ': ' + user.autoWelcome);
  broadcastPresence();
  handleBoardGame(ws,user,{action:'list'});
  if (user.mustChangePass) send(ws, { type: 'system', room: ws.room, text: 'الإدارة طلبت تغيير كلمة سرك من إعدادات حسابك', ts: Date.now() });

  ws.on('message', raw => {
    // v3.10.41: حد رسائل WebSocket لكل اتصال ضد الإغراق (المكالمات واللعب أقل من كده بكتير)
    const nowR = Date.now();
    if (nowR - (ws._rateWin || 0) > 10000) { ws._rateWin = nowR; ws._rateCount = 0; }
    if (++ws._rateCount > 300) { try { ws.close(1008, 'rate'); } catch (e) {} return; }
    let m; try { m = JSON.parse(raw); } catch { return; }
    expireTimedMutes();
    const me = refreshBanExpiry(userById(ws.user.id) || guests.get(ws.user.id) || ws.user);
    ws.user = me;
    if(m.type==='ping'){send(ws,{type:'pong',ts:Date.now(),room:ws.room});return;}
    if(me.banned){send(ws,{type:'banned',reason:'لقد تم حظرك',ban:banPayload(me,me.banReason,me.banExpires?Math.max(1,Math.ceil((me.banExpires-Date.now())/60000)):0,me.banBy)});ws.close(4003,'banned');return;}
    if((me.mutedUntil||0)>Date.now()&&
       ['msg','whisper','private','gift','efehat','comics','soundFx','react','typing'].includes(m.type)){
      if(m.type!=='typing')send(ws,{type:'error',
        text:'🔇 انت مكتوم من الإدارة، باقي '+Math.max(1,Math.ceil((me.mutedUntil-Date.now())/60000))+' دقيقة'});
      return;}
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
      setRoom(ws, room.id);
      send(ws, { type: 'history', room: room.id, messages: visibleHistory(me, room.id) });
      if (room.name === QUIZ_ROOM_NAME) { send(ws, quizStatePayload());
        setTimeout(()=>quizSay('🏆 أهلا بيك في غرفة المسابقات يا ' + me.nick + ' اكتب ابدأ لسؤال جديد، والجولات شغالة لوحدها وجوائزها دهب وجواهر'), 800); }
      if(!announceEntrance(ws,me,room.id,{fresh:m.entrance===true}))
        sysMsg(room.id, `${me.nick} : has joined the room [ ${rankDisplay(me)} ]`);
      if (me.autoWelcome) sysMsg(room.id, '✋ ' + me.nick + ': ' + me.autoWelcome);
      broadcastPresence();
      return;
    }
    if (m.type === 'typing') {
      const nowT = Date.now();
      if (nowT - (ws._lastTyping || 0) < 2000) return; // كتابة مرة كل ثانيتين كفاية
      ws._lastTyping = nowT;
      const st = roomClients.get(ws.room), tStr = JSON.stringify({ type: 'typing', nick: me.nick });
      if (st) for (const c of st) if (c !== ws) sendRaw(c, tStr, true);
      return;
    }
    if (m.type === 'voice') {
      if(!featureOn('live',me)){send(ws,{type:'error',text:'🎙️ البث مقفول من المالك دلوقتي'});return;}
      const action=String(m.action||'');
      const roomId=String(m.roomId||'').slice(0,120);
      if(action==='start'){
        if(!roomId)return;
        leaveVoice(ws,true);
        const v={roomId,title:String(m.title||'بث صوتي').slice(0,80),host:me.nick,chatRoom:ws.room,
          participants:new Set([me.nick]),speakers:new Set([me.nick]),hands:new Set(),hearts:{},supporters:{},supportTotal:{},ts:Date.now()};
        voiceRooms.set(roomId,v);
        sysMsg(ws.room,'🎙️ '+me.nick+' بدأ بث صوتي: '+v.title+' — دوس غرفة الصوت وادخل اسمع');
        sendVoiceState(v);broadcastVoiceRooms();return;
      }
      const v=voiceRooms.get(roomId);
      if(action==='list'){send(ws,{type:'voiceRooms',rooms:voiceList()});return;}
      if(!v){send(ws,{type:'error',text:'البث الصوتي ده خلص أو مش موجود'});broadcastVoiceRooms();return;}
      if(action==='join'){leaveVoice(ws,true);v.participants.add(me.nick);sendVoiceState(v);broadcastVoiceRooms();return;}
      if(action==='leave'){leaveVoice(ws);return;}
      if(action==='raise'){if(v.participants.has(me.nick)&&!v.speakers.has(me.nick)){v.hands.add(me.nick);sendVoiceState(v)}return;}
      if(action==='approve'||action==='demote'){
        if(v.host!==me.nick){send(ws,{type:'error',text:'المذيع بس اللي يقبل أو ينزل متحدث'});return;}
        const target=cleanNick(m.target);
        if(action==='approve'){v.speakers.add(target);v.hands.delete(target);}
        else if(target!==v.host)v.speakers.delete(target);
        sendVoiceState(v);broadcastVoiceRooms();return;
      }
      if(action==='end'){
        if(v.host!==me.nick&&RANKS[me.rank].power<80){send(ws,{type:'error',text:'المذيع أو الإدارة بس يقفلوا البث'});return;}
        const parts=[...v.participants];voiceRooms.delete(roomId);
        for(const c of clients)if(c.user&&parts.includes(c.user.nick))send(c,{type:'voiceEnded',roomId,by:me.nick});
        broadcastVoiceRooms();return;
      }
      if(action==='hearts'||action==='support'){
        const f=funSettings(),target=cleanNick(m.target);
        if(!v.participants.has(me.nick)){send(ws,{type:'error',text:'ادخل البث الأول عشان تدعم اللي على المسرح 🎙️'});return;}
        if(!v.speakers.has(target)){send(ws,{type:'error',text:target+' مش على مسرح البث دلوقتي 🎙️'});return;}
        if(target===me.nick){send(ws,{type:'error',text:'ما ينفعش تدعم نفسك يا بطل 😄'});return;}
        v.hearts=v.hearts||{};v.supporters=v.supporters||{};v.supportTotal=v.supportTotal||{};
        if(action==='hearts'){
          if(f.liveHearts===false&&!isMalik(me)){send(ws,{type:'error',text:'❤️ قلوب البث مقفولة من المالك دلوقتي'});return;}
          const nowH=Date.now(),cdH=(f.liveHeartCooldownSec??2)*1000,lastH=voiceHeartLast.get(me.id)||0;
          if(cdH&&nowH-lastH<cdH&&!isMalik(me)){send(ws,{type:'error',text:'❤️ استنى لحظة قبل قلوب تانية'});return;}
          voiceHeartLast.set(me.id,nowH);
          v.hearts[target]=(v.hearts[target]||0)+1;
          for(const c of clients)if(c.user&&v.participants.has(c.user.nick))
            send(c,{type:'voiceFx',kind:'hearts',roomId,from:me.nick,to:target,count:v.hearts[target],ts:nowH});
          sendVoiceState(v);return;
        }
        if(f.liveSupport===false&&!isMalik(me)){send(ws,{type:'error',text:'🎁 دعم البث مقفول من المالك دلوقتي'});return;}
        if(me.rank==='guest'){send(ws,{type:'error',text:'🎁 الدعم بالدهب للعضو المسجل بس'});return;}
        const g=LIVE_SUPPORT_GIFTS[String(m.gift||'')];
        if(!g){send(ws,{type:'error',text:'هدية دعم مش موجودة 🎁'});return;}
        const price=liveSupportPrice(String(m.gift));
        if(!canAfford(me,price)){send(ws,{type:'error',text:'دهبك مش كفاية، '+g.name+' '+g.icon+' بـ '+price+' دهب'});return;}
        spendGold(me,price);
        const tUser=db.users.find(u=>u.nick===target);
        const points=Math.max(1,Math.ceil(price/10));
        if(tUser){if(!isMalik(tUser))tUser.gold=(tUser.gold||0)+price;addPoints(tUser,points);
          notify(tUser.id,'gift',me.nick+' دعمك في البث بـ '+g.name+' '+g.icon+' ('+price+' دهب) 🎁');}
        v.supporters[me.nick]=(v.supporters[me.nick]||0)+price;
        v.supportTotal[target]=(v.supportTotal[target]||0)+price;
        const giftId=crypto.randomUUID();const giftHolo=giftHoloFor(me,String(m.gift),price);
        db.giftLog=db.giftLog||[];db.giftLog.push({id:giftId,from:me.nick,fromId:me.id,to:target,
          toId:tUser?tUser.id:'',gift:String(m.gift),scope:'voice',holo:giftHolo,recipientOnline:true,pendingHolo:false,holoDelivered:true,
          icon:g.icon,name:'دعم بث: '+g.name,price,group:false,room:v.chatRoom,
          secretMessage:'',opened:false,ts:Date.now()});
        if(db.giftLog.length>1000)db.giftLog=db.giftLog.slice(-1000);
        save();
        for(const c of clients)if(c.user&&v.participants.has(c.user.nick))
          send(c,{type:'voiceFx',kind:'support',roomId,giftId,from:me.nick,fromId:me.id,to:target,
            toId:tUser?tUser.id:'',gift:String(m.gift),scope:'voice',holo:giftHolo,
            fromAvatar:imgUrl(me,'avatar'),fromAvatarPos:cleanImgPos(me.avatarPos,35),
            toAvatar:tUser?imgUrl(tUser,'avatar'):'',toAvatarPos:tUser?cleanImgPos(tUser.avatarPos,35):35,
            icon:g.icon,name:g.name,price,points,big:price>=500,ts:Date.now()});
        send(ws,{type:'me',user:privateUser(me)});
        sendVoiceState(v);broadcastPresence();return;
      }
      if(action==='signal'){
        const target=cleanNick(m.target);
        if(!v.participants.has(me.nick)||!v.participants.has(target))return;
        for(const c of clients)if(c.user&&c.user.nick===target)
          send(c,{type:'voiceSignal',roomId,from:me.nick,data:m.data});
        return;
      }
      return;
    }
    if (m.type === 'live') {
      if(!featureOn('live',me)){send(ws,{type:'error',text:'🔴 البث المباشر مقفول من المالك دلوقتي'});return;}
      broadcastAll({ type: 'system', room: ws.room, text: `🔴 ${me.nick} بدأ بث مباشر: ${String(m.title || 'بث مباشر').slice(0, 80)} — افتح قسم البث المباشر للمشاهدة`, ts: Date.now() });
      return;
    }
    if (m.type === 'quiz') { if(!featureOn('games',me)){send(ws,{type:'error',text:'🎮 الألعاب مقفولة من المالك دلوقتي'});return;} if(db.settings&&db.settings.miloEnabled===false){send(ws,{type:'error',text:'ميلو مقفولة من الإدارة دلوقتي'});return;} startQuiz(ws.room, me.nick); return; }
    if (m.type === 'boardGame') { handleBoardGame(ws, me, m); return; }
    if (m.type === 'battle') { handleBattle(ws, me, m); return; }
    if (m.type === 'rps') {
      if(!featureOn('games',me)){send(ws,{type:'error',text:'🎮 الألعاب مقفولة من المالك دلوقتي'});return;}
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
      if (funSettings().reactions===false&&!isMalik(me)) { send(ws, { type: 'error', text: '🔥 التفاعلات مقفولة من المالك دلوقتي' }); return; }
      const msg = db.messages.find(x => x.id === m.msgId);
      if (!msg || !REACTIONS.includes(m.emoji)) return;
      msg.reactions = msg.reactions || {};
      const list = msg.reactions[m.emoji] = msg.reactions[m.emoji] || [];
      const i = list.indexOf(me.nick);
      if (i >= 0) list.splice(i, 1); else { list.push(me.nick);
        const author=db.users.find(u=>msg.from&&u.id===msg.from.id);
        if(author&&author.id!==me.id){bumpDaily(author,'reactionsGot');
          if(m.emoji==='😂')bumpDaily(author,'laughGot');
          if(m.emoji==='🔥')bumpDaily(author,'fireGot');
          if(m.emoji==='❤️')notify(author.id,'messageLike','❤️ '+me.nick+' عمل إعجاب قلب على رسالتك في الغرفة',{fromId:me.id,fromNick:me.nick,msgId:msg.id,room:msg.room});} }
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
    if (m.type === 'privateDelete') {
      const p = (db.privates||[]).find(x => x.id === m.msgId);
      if (!p) { send(ws, { type: 'error', text: 'الرسالة مش موجودة' }); return; }
      if (p.fromId !== me.id) { send(ws, { type: 'error', text: 'في الخاص تقدر تحذف رسالتك انت بس' }); return; }
      db.privates = db.privates.filter(x => x.id !== p.id);
      save();
      for (const c of clients) if (c.user && (c.user.id === p.fromId || c.user.id === p.toId))
        send(c, { type: 'privateDelete', msgId: p.id });
      return;
    }
    if (m.type === 'privateClear') {
      // حذف المحادثة من عندي بس: تختفي من تاريخي على كل أجهزتي، ونسخة الطرف التاني تفضل عنده
      const partnerId=String(m.toId||'');
      if(!partnerId){send(ws,{type:'error',text:'اختار المحادثة الأول'});return;}
      const ids=(db.privates||[]).filter(p=>
        (p.fromId===me.id&&p.toId===partnerId)||(p.fromId===partnerId&&p.toId===me.id)).map(p=>p.id);
      me.hiddenMsgs=[...new Set([...(me.hiddenMsgs||[]),...ids])].slice(-2000);
      save();
      for(const c of clients)if(c.user&&c.user.id===me.id)
        send(c,{type:'privateCleared',partnerId,threadKey:threadKeyOf(me.id,partnerId),count:ids.length});
      return;
    }
    if (m.type === 'missedSummary') { summaryLast10(ws, me); return; }
    if (m.type === 'call') { if(!featureOn('calls',me)){send(ws,{type:'error',text:'📞 المكالمات مقفولة من المالك دلوقتي'});return;} handleCallSignal(ws, me, m); return; }
    if (m.type === 'talk') { handleTalk(ws, me, m); return; }
    if (m.type === 'randomPartner') { handleRandomPartner(ws, me, m); return; }
    if (m.type === 'pin') {
      const msg=db.messages.find(x=>x.id===m.msgId&&x.room===ws.room);
      if(!msg){send(ws,{type:'error',text:'الرسالة مش موجودة'});return;}
      if(RANKS[me.rank].power<80&&!perkOn(me,'pinMessage')){
        const idx=(me.inventory||[]).indexOf('pin-msg');
        if(idx<0){send(ws,{type:'error',text:'📌 تثبيت الرسالة للإدارة أو اشتري تثبيت من المتجر'});return;}
        me.inventory.splice(idx,1);
      }
      db.pinned=db.pinned||{};db.pinned[ws.room]={id:msg.id,nick:msg.from?.nick||'',text:String(msg.text||msg.sticker||'').slice(0,200),ts:Date.now()};
      save();broadcastAll({type:'rooms',rooms:publicRooms()});
      sysMsg(ws.room,'📌 '+me.nick+' ثبت رسالة في الغرفة');
      return;
    }
    if (m.type === 'radio') { if(!systemFeatureOn('radio',me)){send(ws,{type:'error',text:'📻 راديو الغرفة مقفول من المالك دلوقتي'});return;}
      let st=radioState.get(ws.room)||{on:false,index:0,by:'',startedAt:0,songId:'',awarded:new Set()};
      const queue=radioQueue();
      const before=queue.length?queue[((st.index%queue.length)+queue.length)%queue.length]:null;
      if(m.action==='toggle'){st.on=!st.on;st.by=me.nick;}
      if(m.action==='play'){st.on=true;st.by=me.nick;}
      if(m.action==='stop'){st.on=false;st.by=me.nick;}
      if(m.action==='next'){st.on=true;st.index=queue.length?(st.index+1)%queue.length:0;st.by=me.nick;}
      if(m.action==='prev'){st.on=true;st.index=queue.length?(st.index-1+queue.length)%queue.length:0;st.by=me.nick;}
      if(queue.length)st.index=((st.index%queue.length)+queue.length)%queue.length;
      const cur=queue.length?queue[st.index]:null;
      if(st.on&&cur&&(!before||before.id!==cur.id||m.action==='play'||m.action==='next'||m.action==='prev'||!st.startedAt)){
        st.startedAt=Date.now(); st.songId=cur.id;
        if(funSettings().radioPoints!==false){
          const key=cur.id+'@'+st.startedAt;
          if(!st.awarded.has(key)){st.awarded.add(key);
            const req=db.users.find(u=>u.nick===cur.from);
            if(req){addPoints(req,funSettings().radioRequestPoints||10);bumpDaily(req,'radioPoints',funSettings().radioRequestPoints||10);}
            for(const c of clients)if(c.room===ws.room&&c.user&&c.user.rank!=='guest'){
              const lu=db.users.find(u=>u.id===c.user.id);
              if(lu&&(!req||lu.id!==req.id)){addPoints(lu,funSettings().radioListenPoints||2);bumpDaily(lu,'radioPoints',funSettings().radioListenPoints||2);}}
            save();broadcastPresence();
          }
        }
      }
      if(!st.on)st.startedAt=0;
      radioState.set(ws.room,st);
      broadcastRoom(ws.room,{type:'radio',room:ws.room,on:st.on,by:st.by,index:st.index,total:queue.length,
        startedAt:st.startedAt||0,serverNow:Date.now(),
        queue:queue.slice(0,10).map((x,i)=>({id:x.id,title:x.title,from:x.from,ytId:x.ytId,current:i===st.index})),
        song:cur?{id:cur.id,title:cur.title,from:cur.from,url:cur.url,ytId:cur.ytId}:null});
      return;
    }
    if (m.type === 'soundFx') {
      const f=funSettings();
      if(f.soundboard===false&&!isMalik(me)){send(ws,{type:'error',text:'🎛️ المؤثرات الصوتية مقفولة من المالك دلوقتي'});return;}
      const snd=soundById(m.sound);
      if(!snd){send(ws,{type:'error',text:'صوت مش موجود 🎛️'});return;}
      if(me.mutedUntil&&me.mutedUntil>Date.now()){send(ws,{type:'error',text:'انت مكتوم مؤقتا من الإدارة'});return;}
      const nowFx=Date.now(), cd=(f.soundboardCooldownSec||0)*1000;
      const lastFx=soundFxLast.get(me.id)||0;
      if(cd&&nowFx-lastFx<cd&&!isMalik(me)){
        send(ws,{type:'error',text:'🎛️ استنى '+Math.ceil((cd-(nowFx-lastFx))/1000)+' ثانية قبل الصوت الجاي، عشان ما نزعجش الغرفة'});return;}
      const fxPrice=f.soundboardPriceGold||0;
      if(fxPrice>0){
        if(me.rank==='guest'){send(ws,{type:'error',text:'المؤثرات بالدهب للعضو المسجل بس 🎛️'});return;}
        if(!canAfford(me,fxPrice)){send(ws,{type:'error',text:'دهبك مش كفاية، الصوت بـ '+fxPrice+' دهب'});return;}
        spendGold(me,fxPrice); save(); send(ws,{type:'me',user:privateUser(me)});
      }
      soundFxLast.set(me.id,nowFx);
      broadcastRoom(ws.room,{type:'soundFx',room:ws.room,sound:snd.tone||m.sound,icon:snd.icon,name:snd.name,
        from:msgFrom(me),ts:nowFx});
      return;
    }

    if (m.type === 'efehat') {
      const f=funSettings();
      if(f.efehat===false&&!isMalik(me)){send(ws,{type:'error',text:'🎭 الإفيهات مقفولة من المالك دلوقتي'});return;}
      const ef=efehatById(m.efehatId);
      if(!ef){send(ws,{type:'error',text:'إفيه مش موجود 🎭'});return;}
      if(me.mutedUntil&&me.mutedUntil>Date.now()){send(ws,{type:'error',text:'انت مكتوم مؤقتا من الإدارة'});return;}
      const nowEf=Date.now(), cdEf=(f.efehatCooldownSec??8)*1000;
      const lastEf=efehatLast.get(me.id)||0;
      if(cdEf&&nowEf-lastEf<cdEf&&!isMalik(me)){
        send(ws,{type:'error',text:'🎭 استنى '+Math.ceil((cdEf-(nowEf-lastEf))/1000)+' ثانية قبل الإفيه الجاي، عشان ما نزعجش حد'});return;}
      const efPrice=f.efehatPriceGold||0;
      if(efPrice>0){
        if(me.rank==='guest'){send(ws,{type:'error',text:'الإفيهات بالدهب للعضو المسجل بس 🎭'});return;}
        if(!canAfford(me,efPrice)){send(ws,{type:'error',text:'دهبك مش كفاية، الإفيه بـ '+efPrice+' دهب'});return;}
      }
      const efData={efehatId:ef.id,cat:ef.cat,icon:ef.icon,text:ef.text,tone:ef.tone,
        audio:ef.audio&&(String(ef.audio).startsWith('/api/')||/^https:\/\/[^\s]+\.mp3(?:\?[^\s]*)?$/i.test(String(ef.audio)))?ef.audio:'',folder:!!ef.folder};
      if(m.scope==='private'){
        if(!systemFeatureOn('privateChat',me)){send(ws,{type:'error',text:'💬 الرسائل الخاصة مقفولة من المالك دلوقتي'});return;}
        const person=findPerson(m.toId,m.to,true);
        if(!person){send(ws,{type:'error',text:'اختار عضو أو زائر الأول 💬'});return;}
        if(person.id===me.id){send(ws,{type:'error',text:'ما ينفعش تبعت إفيه لنفسك 🎭'});return;}
        const tUser=person.rank!=='guest'?person:null;
        if(tUser&&ignoreError(me,tUser)){send(ws,{type:'error',text:ignoreError(me,tUser)});return;}
        const hadHistory=(db.privates||[]).some(x=>(x.fromId===me.id&&x.toId===person.id)||(x.fromId===person.id&&x.toId===me.id));
        const malikConversation=isMalik(me)||(isMalik(person)&&(hadHistory||talkAcceptedBetween(me.nick,person.nick,me.id,person.id)));
        if(!isMalik(me)&&!areFriends(me.id,person.id)&&!hadHistory&&!talkAcceptedBetween(me.nick,person.nick,me.id,person.id)){
          send(ws,{type:'error',text:'ابعت طلب تحدث الأول لـ '+person.nick+' واستنى يقبل'});return;}
        if(tUser&&tUser.privateMode==='closed'&&!malikConversation){
          send(ws,{type:'error',text:person.nick+' قافل الرسائل الخاصة'});return;}
        if(tUser&&tUser.privateMode==='friends'&&!areFriends(me.id,tUser.id)&&!malikConversation){
          send(ws,{type:'error',text:person.nick+' بيستقبل خاص من الأصدقاء بس'});return;}
        if(efPrice>0){spendGold(me,efPrice);send(ws,{type:'me',user:privateUser(me)});}
        efehatLast.set(me.id,nowEf);
        const payload={type:'private',id:crypto.randomUUID(),room:ws.room,from:msgFrom(me),
          fromId:me.id,to:person.nick,toId:person.id,threadKey:threadKeyOf(me.id,person.id),text:'🎭 '+ef.text,efehat:efData,
          quote:null,sticker:'',stickerId:'',image:'',audio:'',fromMalik:isMalik(me),ts:nowEf};
        db.privates=db.privates||[];db.privates.push(payload);
        if(db.privates.length>2000)db.privates=db.privates.slice(-2000);
        save();send(ws,payload);
        for(const c of personSessions(person.id,person.nick))if(c!==ws)send(c,payload);
        if(tUser)notify(tUser.id,'private',me.nick+' بعتلك إفيه 🎭 في الخاص',{fromId:me.id,fromNick:me.nick});
        return;
      }
      const curRoomObj=db.rooms.find(r=>r.id===ws.room);
      if(curRoomObj&&curRoomObj.closed&&RANKS[me.rank].power<80){
        send(ws,{type:'error',text:'الغرفة مقفولة مؤقتا من الإدارة'});return;}
      if(efPrice>0){spendGold(me,efPrice);send(ws,{type:'me',user:privateUser(me)});}
      efehatLast.set(me.id,nowEf);
      const msg={id:crypto.randomUUID(),room:ws.room,from:msgFrom(me),text:'🎭 '+ef.text,
        efehat:efData,sticker:'',stickerId:'',image:'',audio:'',format:null,reactions:{},quote:null,ts:nowEf};
      db.messages.push(msg);
      if(db.messages.length>2000)db.messages=db.messages.slice(-2000);
      save();
      broadcastRoom(ws.room,{type:'msg',...msg});
      return;
    }

    if (m.type === 'comics') {
      const f=funSettings();
      if(f.comics===false&&!isMalik(me)){send(ws,{type:'error',text:'🗯️ الكومكس مقفول من المالك دلوقتي'});return;}
      const cm=m.externalId?externalComicById(m.externalId):comicById(m.comicId);
      if(!cm){send(ws,{type:'error',text:m.externalId?'نتيجة بحث النت انتهت، ابحث تاني 🌐':'كومكس مش موجود 🗯️'});return;}
      if(me.mutedUntil&&me.mutedUntil>Date.now()){send(ws,{type:'error',text:'انت مكتوم مؤقتا من الإدارة'});return;}
      const nowCm=Date.now(), cdCm=(f.comicsCooldownSec??5)*1000;
      const lastCm=comicsLast.get(me.id)||0;
      if(cdCm&&nowCm-lastCm<cdCm&&!isMalik(me)){
        send(ws,{type:'error',text:'🗯️ استنى '+Math.ceil((cdCm-(nowCm-lastCm))/1000)+' ثانية قبل الكومكس الجاي، عشان ما نزعجش حد'});return;}
      const cmPrice=f.comicsPriceGold||0;
      if(cmPrice>0){
        if(me.rank==='guest'){send(ws,{type:'error',text:'الكومكس بالدهب للعضو المسجل بس 🗯️'});return;}
        if(!canAfford(me,cmPrice)){send(ws,{type:'error',text:'دهبك مش كفاية، الكومكس بـ '+cmPrice+' دهب'});return;}
      }
      const cmData=comicMessageData(cm);
      if(m.scope==='private'){
        if(!systemFeatureOn('privateChat',me)){send(ws,{type:'error',text:'💬 الرسائل الخاصة مقفولة من المالك دلوقتي'});return;}
        const person=findPerson(m.toId,m.to,true);
        if(!person){send(ws,{type:'error',text:'اختار عضو أو زائر الأول 💬'});return;}
        if(person.id===me.id){send(ws,{type:'error',text:'ما ينفعش تبعت كومكس لنفسك 🗯️'});return;}
        const tUser=person.rank!=='guest'?person:null;
        if(tUser&&ignoreError(me,tUser)){send(ws,{type:'error',text:ignoreError(me,tUser)});return;}
        const hadHistory=(db.privates||[]).some(x=>(x.fromId===me.id&&x.toId===person.id)||(x.fromId===person.id&&x.toId===me.id));
        const malikConversation=isMalik(me)||(isMalik(person)&&(hadHistory||talkAcceptedBetween(me.nick,person.nick,me.id,person.id)));
        if(!isMalik(me)&&!areFriends(me.id,person.id)&&!hadHistory&&!talkAcceptedBetween(me.nick,person.nick,me.id,person.id)){
          send(ws,{type:'error',text:'ابعت طلب تحدث الأول لـ '+person.nick+' واستنى يقبل'});return;}
        if(tUser&&tUser.privateMode==='closed'&&!malikConversation){
          send(ws,{type:'error',text:person.nick+' قافل الرسائل الخاصة'});return;}
        if(tUser&&tUser.privateMode==='friends'&&!areFriends(me.id,tUser.id)&&!malikConversation){
          send(ws,{type:'error',text:person.nick+' بيستقبل خاص من الأصدقاء بس'});return;}
        if(cmPrice>0){spendGold(me,cmPrice);send(ws,{type:'me',user:privateUser(me)});}
        comicsLast.set(me.id,nowCm);
        const payload={type:'private',id:crypto.randomUUID(),room:ws.room,from:msgFrom(me),
          fromId:me.id,to:person.nick,toId:person.id,threadKey:threadKeyOf(me.id,person.id),text:'🗯️ '+cmData.caption,comic:cmData,
          quote:null,sticker:'',stickerId:'',image:'',audio:'',fromMalik:isMalik(me),ts:nowCm};
        db.privates=db.privates||[];db.privates.push(payload);
        if(db.privates.length>2000)db.privates=db.privates.slice(-2000);
        save();send(ws,payload);
        for(const c of personSessions(person.id,person.nick))if(c!==ws)send(c,payload);
        if(tUser)notify(tUser.id,'private',me.nick+' بعتلك كومكس 🗯️ في الخاص',{fromId:me.id,fromNick:me.nick});
        return;
      }
      const curRoomObj=db.rooms.find(r=>r.id===ws.room);
      if(curRoomObj&&curRoomObj.closed&&RANKS[me.rank].power<80){
        send(ws,{type:'error',text:'الغرفة مقفولة مؤقتا من الإدارة'});return;}
      if(cmPrice>0){spendGold(me,cmPrice);send(ws,{type:'me',user:privateUser(me)});}
      comicsLast.set(me.id,nowCm);
      const msg={id:crypto.randomUUID(),room:ws.room,from:msgFrom(me),text:'🗯️ '+cmData.caption,
        comic:cmData,sticker:'',stickerId:'',image:'',audio:'',format:null,reactions:{},quote:null,ts:nowCm};
      db.messages.push(msg);
      if(db.messages.length>2000)db.messages=db.messages.slice(-2000);
      save();
      broadcastRoom(ws.room,{type:'msg',...msg});
      return;
    }
    if (m.type === 'openGift') {
      const g=(db.giftLog||[]).find(x=>x.id===m.giftId);
      if(!g||!g.secretMessage){send(ws,{type:'error',text:'الهدية دي مافيهاش رسالة مخفية 🎁'});return;}
      const mine=g.toId?g.toId===me.id:g.to===me.nick;
      if(!g.group&&!mine&&g.from!==me.nick&&!isMalik(me)){
        send(ws,{type:'error',text:'🔒 الرسالة المخفية دي لصاحب الهدية بس، هو اللي يضغط ويفتحها'});return;}
      const firstOpen=!g.opened;
      g.opened=true; g.openedBy=me.nick; g.openedAt=Date.now(); save();
      const payload={type:'giftOpened',giftId:g.id,room:g.room||ws.room,from:g.from,to:g.to,group:!!g.group,
        icon:g.icon,name:g.name,secretMessage:g.secretMessage,openedBy:me.nick,firstOpen,ts:Date.now()};
      if(g.group)broadcastRoom(g.room||ws.room,payload);
      else for(const c of clients)if(c.user&&(c.user.id===me.id))send(c,payload);
      return;
    }
    if (m.type==='private'&&String(m.toId||'').startsWith('bridge:')) {
      const sessionId=String(m.toId).slice(7);
      const session=bridgeRandomSessions.get(sessionId);
      const text=String(m.text||'').trim().slice(0,800);
      if(!session||session.localId!==me.id){send(ws,{type:'error',text:'جلسة الجسر انتهت، ارمي النرد تاني 🎲'});return;}
      if(!text||insultHit(text)||payloadScan(text).length){send(ws,{type:'error',text:'الرسالة اتوقفت للحماية'});return;}
      bridgeWebhook(session.partner,{type:'random-message',sessionId,fromNick:me.nick,
        chat:'فلاشوو شات',text,ts:Date.now()});
      send(ws,{type:'private',id:crypto.randomUUID(),from:msgFrom(me),fromId:me.id,
        to:session.externalNick+' 🌉 '+session.partner.name,toId:m.toId,threadKey:threadKeyOf(me.id,m.toId),text,ts:Date.now()});
      return;
    }
    if (['msg', 'whisper', 'private', 'gift'].includes(m.type)) {
      if (m.type === 'msg' && !m.sticker && !m.stickerId && !m.image && !m.audio && isMissedSummaryRequest(m.text)) { summaryLast10(ws, me); return; }
      const text = String(m.text || '').slice(0, 1000);
      const now = Date.now();
      // فحص الحماية قبل الكتم: البوت المكتوم لو بعت حمولة هجوم لازم يتصعد لحظر طبقي
      if(text&&m.type!=='gift'){
        const secErr=messageSecurity(ws,me,text,m.type);
        if(secErr){send(ws,{type:'error',text:secErr});return;}
      }
      if (me.mutedUntil && me.mutedUntil > Date.now()) { send(ws, { type: 'error', text: 'انت مكتوم مؤقتا من الإدارة' }); return; }
      if (m.type === 'msg') {
        const curRoomObj = db.rooms.find(r=>r.id===ws.room);
        if (curRoomObj && curRoomObj.closed && RANKS[me.rank].power<80){
          send(ws,{type:'error',text:'الغرفة مقفولة مؤقتا من الإدارة'}); return; }
        if (!text && !m.sticker && !m.stickerId && !m.image && !m.audio && !m.fileId) return;
        // أوامر المالك/الإدارة المكتوبة: «محمد كتم» «محمد حظر» «مسح» — تتنفذ وما تظهرش كرسالة
        if (text && !m.sticker && !m.stickerId && !m.image && !m.audio &&
            executeTypedCommand(ws, me, text)) return;
        const roomObj2=db.rooms.find(r=>r.id===ws.room);
        const anti=ownerSettings().antiSpam;
        const slowSec=Math.max(roomObj2&&roomObj2.slowMode||0,anti.enabled?anti.slowSec||0:0);
        if(slowSec&&RANKS[me.rank].power<80&&!perkOn(me,'noSlowMode')){
          const last=me._lastRoomMsg||0;
          if(now-last<slowSec*1000){send(ws,{type:'error',text:'الوضع البطيء شغال: استنى '+slowSec+' ثانية بين الرسايل'});return;}
        }
        if(anti.enabled&&RANKS[me.rank].power<80&&!perkOn(me,'noSlowMode')){
          me._msgTimes=(me._msgTimes||[]).filter(t=>now-t<5000); me._msgTimes.push(now);
          if(me._msgTimes.length>(anti.maxPer5s||6)){send(ws,{type:'error',text:'هدي شوية يا بطل، حماية ضد الإزعاج وقفت رسايلك لحظة'});return;}
          const normText=text.trim().toLowerCase();
          if(anti.blockDuplicates&&normText&&me._lastText===normText&&now-(me._lastTextAt||0)<10000){
            send(ws,{type:'error',text:'نفس الرسالة اتبعتت من شوية، حماية ضد التكرار والإزعاج'});return;}
          if(anti.blockLinks&&/(https?:\/\/|www\.)/i.test(text)){
            send(ws,{type:'error',text:'الروابط مقفولة من المالك دلوقتي'});return;}
          if(normText){me._lastText=normText;me._lastTextAt=now;}
        }
        me._lastRoomMsg=now;
        let stickerContent=m.sticker||'';
        if(m.stickerId){const st=stickerById(String(m.stickerId));
          if(!st){send(ws,{type:'error',text:'ملصق مش موجود'});return;}
          if(st.premium&&!perkOn(me,'exclusiveStickers')&&RANKS[me.rank].power<80){send(ws,{type:'error',text:'👑 الملصق ده مميز: محتاج مميزات VIP شغالة أو رتبة إدارة'});return;}
          stickerContent=st.content;
          if(me.rank!=='guest'){me.recentStickers=[st.id,...(me.recentStickers||[]).filter(x=>x!==st.id)].slice(0,30);}}
        if(m.audio&&(!/^data:audio\/(webm|ogg|mpeg|mp4|wav|x-m4a);base64,/.test(String(m.audio))||String(m.audio).length>2500000)){
          send(ws,{type:'error',text:'المقطع الصوتي مش صالح أو كبير'});return;}
        if (m.image) { const _ie=imageError(String(m.image),'صورة الغرفة');
          if(_ie){send(ws,{type:'error',text:_ie});return;} }
        const hit = bannedHit(text);
        if (hit) { send(ws, { type: 'error', text: 'رسالتك فيها كلمة محظورة من الإدارة وما اتبعتتش' }); return; }
        if(m.image&&imageModerationOn(me)){
          queueImage(me,'chat',{image:String(m.image),text,room:ws.room,format:sanitizeFormat(m.format)});
          send(ws,{type:'error',text:'🖼️ صورتك اتبعتت لمراجعة المالك، هتظهر في الغرفة أول ما يوافق عليها'});
          return;
        }
        const fileObj=m.fileId?(db.files||[]).find(x=>x.id===String(m.fileId)&&x.fromId===me.id):null;
        if(m.fileId&&!fileObj){send(ws,{type:'error',text:'الملف مش موجود أو مش بتاعك'});return;}
        const msg = { id: crypto.randomUUID(), room: ws.room, from: msgFrom(me), text,
          sticker: stickerContent, stickerId:m.stickerId||'', image: m.image || '', audio:m.audio||'', file:safeFileMeta(fileObj), format:sanitizeFormat(m.format), reactions: {}, quote: quoteOf(m.quoteId, 'room', me), ts: now };
        db.messages.push(msg);
        if (db.messages.length > 2000) db.messages = db.messages.slice(-2000);
        if (me.rank !== 'guest' && now - (me.lastMsgAt || 0) > 5000) { addPoints(me,2); me.lastMsgAt = now; }
        save();
        broadcastRoom(ws.room, { type: 'msg', ...msg });
        bumpDaily(me,'msgs');
        if(text&&handleRoast(ws,me,text))return;
        if(text&&handleArt(ws,me,text))return;
        // غرفة المسابقات: أوامر وإجابات بوت المسابقات
        const inQuizRoom = quizRoom() && ws.room === quizRoom().id;
        let handledByContest = false;
        if (inQuizRoom && text) handledByContest = contestHandle(me, text);
        const quiz = quizState.get(ws.room);
        if (!handledByContest && quiz && me.rank !== 'guest' && answerMatches(text, quiz.answers)) {
          clearTimeout(quiz.timer);
          quizState.delete(ws.room);
          addPoints(me,20); if(!isMalik(me))me.gems=(me.gems||0)+1; me.stats=me.stats||{}; me.stats.quizWins=(me.stats.quizWins||0)+1; bumpDaily(me,'quizWins');
          grantAchievement(me,'quiz_winner'); completeChallenge(me,'quiz',ws.room); save();
          setTimeout(() => miloSay(ws.room, `🎉 صح يا ${me.nick}! الإجابة ${quiz.answerText} وكسبت 20 نقطة`), 400);
          broadcastPresence();
        } else if (!handledByContest && (!db.settings || db.settings.miloEnabled!==false) &&
                   parseMiloSongRequest(text)) {
          miloSongRequest(ws.room, me, parseMiloSongRequest(text).query, false, parseMiloSongRequest(text).kind);
        } else if (!handledByContest && (!db.settings || db.settings.miloEnabled!==false) &&
                   (text.includes('ميلو') || (msg.quote && String(msg.quote.nick||'').includes('ميلو')))) {
          miloRespond(ws, ws.room, me, text);
        } else if (!handledByContest && (!db.settings || db.settings.miloEnabled!==false) &&
                   (normLoose(text) === 'مسابقه' || text.includes('سؤال اليوم'))) {
          startQuiz(ws.room, me.nick);
        }
        // إشعار منشن: @الاسم أو الاسم نفسه في الرسالة
        const mentionTargets=[...db.users,...[...guests.values()].filter(g=>![...clients].every(c=>!c.user||c.user.id!==g.id))];
        for (const u of mentionTargets) {
          if (u.id === me.id || !u.nick) continue;
          const mentioned = text.includes('@' + u.nick) ||
            new RegExp('(^|\\s)' + u.nick.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '(\\s|$|[!؟?.,،:])').test(text);
          if (mentioned) {
            notify(u.id, 'mention', me.nick + ' منشنك في الغرفة: ' + text.slice(0,80), {fromId:me.id,fromNick:me.nick,room:ws.room||''});
            for (const c of clients) if (c.user && c.user.id === u.id)
              send(c, { type:'mention', from: me.nick, room: ws.room, text: text.slice(0,200), ts: now });
          }
        }
        return;
      }
      if (me.rank === 'guest' && m.type === 'gift') { send(ws, { type: 'error', text: 'الهدايا بالدهب للعضو المسجل بس، الخاص والهمس شغالين للزائر' }); return; }
      const person = findPerson(m.toId, m.to, true);
      const targetNick = person ? person.nick : cleanNick(m.to);
      if(!m.toId&&targetNick&&!targetNick.includes('ميلو')){
        const ids=new Set([...db.users,...[...clients].map(c=>c.user).filter(Boolean)]
          .filter(u=>u.nick===targetNick).map(u=>u.id));
        if(ids.size>1){send(ws,{type:'error',text:'في أكتر من حد بنفس الاسم '+targetNick+'، اختاره من قائمة المتصلين عشان الرسالة ما تروحش لغيره'});return;}
      }
      const tUser = person && person.rank !== 'guest' ? person : null;
      if(!person&&!m.group&&!targetNick.includes('ميلو')){
        send(ws,{type:'error',text:'العضو '+targetNick+' مش موجود، اختاره من قائمة المتصلين'});return;}
      if (tUser && !m.group && ignoreError(me,tUser)) { send(ws, { type: 'error', text: ignoreError(me,tUser) }); return; }
      if (m.type === 'whisper' && tUser && RANKS[me.rank].power<80) {
        const wm=tUser.whisperMode||(tUser.acceptWhisper===false?'closed':'all');
        if(wm==='closed'){send(ws, { type: 'error', text: targetNick + ' قافل الهمس' }); return;}
        if(wm==='friends'&&!areFriends(me.id,tUser.id)){
          send(ws, { type: 'error', text: targetNick + ' بيستقبل همس من الأصدقاء بس' }); return;}
      }
      // التجاهل بنوعيه اتفحص فوق برسالة دقيقة قبل الهمس/الخاص/الهدية
      if (m.type === 'private' && person) {
        const hadHistory=(db.privates||[]).some(x=>(x.fromId===me.id&&x.toId===person.id)||(x.fromId===person.id&&x.toId===me.id));
        const malikConversation=isMalik(me)||(isMalik(person)&&
          (hadHistory||talkAcceptedBetween(me.nick,targetNick,me.id,person.id)));
        if (!isMalik(me) && !areFriends(me.id,person.id) && !hadHistory &&
            !talkAcceptedBetween(me.nick,targetNick,me.id,person.id)) {
          send(ws, { type: 'error', text: 'ابعت طلب تحدث الأول لـ '+targetNick+' واستنى يقبل، من قائمة العضو اختار رسالة' });
          return;
        }
        if (tUser && tUser.privateMode === 'closed' && !malikConversation) {
          send(ws, { type: 'error', text: targetNick + ' قافل الرسائل الخاصة' }); return;
        }
        if (tUser && tUser.privateMode === 'friends' && !areFriends(me.id, tUser.id) && !malikConversation) {
          send(ws, { type: 'error', text: targetNick + ' بيستقبل خاص من الأصدقاء بس' }); return;
        }
      }
      if(m.type==='private'&&!systemFeatureOn('privateChat',me)){send(ws,{type:'error',text:'💬 الرسائل الخاصة مقفولة من المالك دلوقتي'});return;}
      if(m.type==='whisper'&&!systemFeatureOn('whisper',me)){send(ws,{type:'error',text:'🤫 الهمس مقفول من المالك دلوقتي'});return;}
      const hit = bannedHit(text);
      if (hit && m.type !== 'gift') { send(ws, { type: 'error', text: 'في كلمة محظورة في رسالتك وما اتبعتتش' }); return; }
      if ((m.type==='private'||m.type==='whisper') && (targetNick.includes('ميلو'))) {
        if (isMissedSummaryRequest(text, true)) { summaryLast10(ws, me); return; }
        const payload0 = { type:m.type, id: crypto.randomUUID(), room: ws.room, from: msgFrom(me),
          fromId: me.id, to: 'ميلو 🤖', toId:'milo', threadKey:threadKeyOf(me.id,'milo'), scope:m.type, publicLine:m.type==='whisper', visibleTo:m.type==='whisper'?[me.id,'milo']:undefined, text, quote:null, sticker:'', audio:'', ts: now };
        db.privates=db.privates||[]; db.privates.push(payload0); save(); send(ws, payload0);
        const _songReq=parseMiloSongRequest(text.includes('ميلو')?text:('ميلو '+text));
        if(_songReq&&(!db.settings||db.settings.miloEnabled!==false))
          miloSongRequest(ws.room, me, _songReq.query, true, _songReq.kind);
        else miloRespondPrivate(ws, me, text);
        return;
      }
      const targets = person ? personSessions(person.id,person.nick) : personSessions('',targetNick);
      const recipientOnline=targets.length>0;
      // v3.10.65: الهدية للعضو المسجل توصل حتى لو غير متصل (دهب+إشعار+فيلم عند الدخول).
      // الهمس بس محتاج اتصال، والزائر غير المتصل ما عندوش حساب يستلم عليه.
      if (!recipientOnline && m.type !== 'private' && !(m.type==='gift'&&(m.group||tUser)) && !(m.type==='whisper'&&tUser)) {
        const text=(m.type==='gift'||m.type==='whisper')
          ? (person&&person.rank==='guest'
            ? targetNick+' زائر وغير متصل دلوقتي '+(m.type==='gift'?'🎁 الهدايا':'🤫 الهمس')+' للزائر لازم يكون متصل، أما العضو المسجل فتوصله حتى وهو غير متصل'
            : 'العضو '+targetNick+' مش موجود، اتأكد من الاسم، ولو زائر لازم يكون متصل عشان يستلم '+(m.type==='gift'?'هدية':'همس'))
          : targetNick + ' مش متصل دلوقتي';
        send(ws, { type: 'error', text }); return; }
      if (m.type === 'gift') { if(!systemFeatureOn('gifts',me)){send(ws,{type:'error',text:'🎁 الهدايا مقفولة من المالك دلوقتي'});return;}
        const g = giftById(m.gift);
        if (!g) return;
        const f=funSettings();
        const group=!!m.group;
        if(group&&f.groupGifts===false&&!isMalik(me)){send(ws,{type:'error',text:'🎁 الهدايا الجماعية مقفولة من المالك دلوقتي'});return;}
        const secret=String(m.secretMessage||'').trim().slice(0,200);
        if(secret&&f.secretGifts===false&&!isMalik(me)){send(ws,{type:'error',text:'🔒 الرسالة المخفية مقفولة من المالك دلوقتي'});return;}
        if(secret&&bannedHit(secret)){send(ws,{type:'error',text:'في كلمة محظورة في الرسالة المخفية وما اتبعتتش'});return;}
        if(!group&&person&&person.id===me.id){send(ws,{type:'error',text:'ما ينفعش تهدي نفسك يا بطل 🎁'});return;}
        const base=giftPrice(m.gift);
        const price=group?Math.round(base*(f.groupGiftMultiplier||3)):base;
        if (!canAfford(me, price)) { send(ws, { type: 'error', text: 'دهبك مش كفاية، الهدية دي بـ ' + price + ' دهب' }); return; }
        spendGold(me, price); // المالك ما بيتصرفش من كنزه ∞
        const toNick=group?'الغرفة كلها 🎉':targetNick;
        const giftScope=group?'group':(m.scope==='private'?'private':'room');
        const giftHolo=giftHoloFor(me,String(m.gift),price);
        const recipientOffline=!group&&!!tUser&&!recipientOnline;
        if (!group&&tUser) { if (!isMalik(tUser)) tUser.gold = (tUser.gold || 0) + base;
          notify(tUser.id, 'gift', me.nick + ' أهداك ' + g.name + ' ' + g.icon+
            (recipientOffline?' وانت غير متصل، وفيلم الهولوغرام هيظهر لك أول ما تدخل 🎬':'')+
            (secret?' ومعاها رسالة مخفية 🔒 دوس عليها عشان تفتحها':'')); }
        const giftId=crypto.randomUUID();
        db.giftLog=db.giftLog||[];db.giftLog.push({id:giftId,from:me.nick,fromId:me.id,to:toNick,
          toId:group?'':(person?person.id:''),threadKey:group?'':threadKeyOf(me.id,person?person.id:''),gift:String(m.gift),scope:giftScope,holo:giftHolo,
          fromAvatar:imgUrl(me,'avatar'),fromAvatarPos:cleanImgPos(me.avatarPos,35),
          recipientOnline:group?true:recipientOnline,pendingHolo:recipientOffline,holoDelivered:!recipientOffline,
          icon:g.icon,name:g.name,price,group,room:ws.room,
          secretMessage:secret,opened:false,ts:now});
        if(db.giftLog.length>1000)db.giftLog=db.giftLog.slice(-1000);
        save();
        // الرسالة المخفية ما بتتبعتش في البث أبدا — بتتفتح بس لما صاحبها يضغط
        const giftPayload={ type: 'gift', giftId, gift:String(m.gift), scope:giftScope,
          holo:giftHolo, recipientOnline:group?true:recipientOnline, offline:recipientOffline,
          room: ws.room, from: msgFrom(me), fromId:me.id, to: toNick,
          toId:group?'':(person?person.id:''),threadKey:group?'':threadKeyOf(me.id,person?person.id:''),
          toAvatar:(!group&&person)?imgUrl(person,'avatar'):'', toAvatarPos:person?cleanImgPos(person.avatarPos,35):35,
          icon: g.icon, name: g.name, price, group,
          hasSecret:!!secret, big:group||price>=200, ts: now };
        if(giftScope==='private'){ // هدية خاصة: الفيلم والسطر للمرسل والمستلم بس، مش للغرفة
          send(ws,giftPayload);
          for(const c of targets)if(c!==ws)send(c,giftPayload);
        } else { broadcastRoom(ws.room, giftPayload);
          // v3.10.65 المستلم متصل في غرفة تانية: الفيلم يوصله مباشرة وما يضيعش ولا يتحسب غير متصل
          if(!group&&tUser&&recipientOnline&&!targets.some(c=>c.room===ws.room))
            for(const c of targets)send(c,{...giftPayload,directToRecipient:true}); }
        if(recipientOffline)send(ws,{type:'system',room:ws.room,
          text:'🎁 وصلت هديتك لـ '+targetNick+' وهو غير متصل، الدهب اتضاف له وفيلم الهولوغرام هيظهر له أول ما يدخل 🎬',ts:now});
        send(ws, { type: 'me', user: privateUser(me) });
        return;
      }
      let privSticker = String(m.sticker||'').slice(0,200);
      if (m.stickerId) { const st=stickerById(String(m.stickerId));
        if (!st) { send(ws,{type:'error',text:'ملصق مش موجود'}); return; }
        if (st.premium && !perkOn(me,'exclusiveStickers') && RANKS[me.rank].power<80) { send(ws,{type:'error',text:'👑 الملصق ده مميز: محتاج مميزات VIP شغالة'}); return; }
        privSticker = st.content;
        if(me.rank!=='guest')me.recentStickers=[st.id,...(me.recentStickers||[]).filter(x=>x!==st.id)].slice(0,30); }
      let privImage=String(m.image||'');
      if(privImage){const _ie=imageError(privImage,'الصورة الخاصة');
        if(_ie){send(ws,{type:'error',text:_ie});return;}
        if(imageModerationOn(me)){
          queueImage(me,m.type,{image:privImage,text,room:ws.room,to:targetNick,toId:person?person.id:''});
          send(ws,{type:'error',text:'🖼️ صورتك اتبعتت لمراجعة المالك، هتوصل أول ما يوافق عليها'});
          return;
        }}
      const privFile=m.fileId?(db.files||[]).find(x=>x.id===String(m.fileId)&&x.fromId===me.id):null;
      if(m.fileId&&!privFile){send(ws,{type:'error',text:'الملف مش موجود أو مش بتاعك'});return;}
      const payload = { type: m.type, id: crypto.randomUUID(), room: ws.room, from: msgFrom(me),
        fromId: me.id, to: targetNick, toId: person ? person.id : '', threadKey:threadKeyOf(me.id,person?person.id:''), scope:m.type, publicLine:m.type==='whisper', visibleTo:m.type==='whisper'?[me.id,person?person.id:''].filter(Boolean):undefined, text,
        quote: quoteOf(m.quoteId, 'private', me), sticker: privSticker, stickerId: m.stickerId||'', image:privImage, file:safeFileMeta(privFile), fromMalik:isMalik(me),
        recipientOnline, offline:!recipientOnline, audio: (m.audio&&/^data:audio\/(webm|ogg|mpeg|mp4|wav|x-m4a);base64,/.test(String(m.audio))&&String(m.audio).length<=2500000)?String(m.audio):'', ts: now };
      db.privates = db.privates || [];
      db.privates.push(payload);
      if (db.privates.length > 2000) db.privates = db.privates.slice(-2000);
      save();
      send(ws, payload);
      for (const t of targets) if (t !== ws) send(t, payload);
      if (m.type === 'private' && tUser) notify(tUser.id, 'private', isMalik(me) ? '👑 المالك '+me.nick+' بعتلك رسالة خاصة مباشرة، افتح الخاص ورد عليه' : me.nick + ' بعتلك رسالة خاصة', {fromId:me.id,fromNick:me.nick});
      if (m.type === 'whisper' && tUser) notify(tUser.id, 'whisper',
        me.nick + ' همس لك في العام 🤫'+(recipientOnline?'':' وانت غير متصل، هيظهر لك سطر الهمس في العام أول ما تدخل'),
        {fromId:me.id,fromNick:me.nick,room:ws.room||''});
      if (m.type === 'whisper' && tUser && !recipientOnline) send(ws,{type:'system',room:ws.room,
        text:'🤫 وصل همسك لـ '+targetNick+' وهو غير متصل، وهيظهر له سطر الهمس في العام أول ما يدخل',ts:now});
    }
  });

  ws.on('close', () => { dropCallsFor(ws.user.nick,ws.user.id,ws); leaveVoice(ws); removeClient(ws);
    const _du=db.users.find(u=>u.id===ws.user.id)||ws.user;
    if(_du)recordDetection(_du,req,'disconnect',ws._detectInfo);
    broadcastPresence(); });
});

function normalizeDb(){
  ownerSettings(); detectionSettings(); securitySettings(); securityStore();
  db.detection=db.detection||[]; db.geoCache=db.geoCache||{}; db.files=db.files||[];
  // بذرة من البيانات القديمة: العضو اللي سجل خروج قبل التحديث يظهر بآخر آي بي وجهاز معروفين
  for(const u of db.users){
    if(db.detection.some(r=>r.kind==='member'&&r.userId===u.id))continue;
    const ts=u.lastSeen||u.created||Date.now();
    const devKey=crypto.createHash('sha256').update([u.ip||'',u.device||'',u.id].join('|')).digest('hex').slice(0,16);
    db.detection.push({id:crypto.randomUUID(),kind:'member',userId:u.id,deviceKey:devKey,
      names:[{nick:u.nick,first:u.created||ts,last:ts,count:0}],
      devices:[{deviceKey:devKey,ip:u.ip||'',countryCode:u.countryCode||'',
        countryName:countryNameAr(u.countryCode),
        countrySource:u.countryCode?'بيانات قبل التحديث':(!u.ip?'غير متاح — السيرفر ما استلمش آي بي'
          :(!isPublicIp(u.ip)?'غير متاح — الآي بي محلي/خاص':'غير متاح لسه')),
        device:u.device||'غير معروف',browser:'غير معروف',os:'غير معروف',deviceType:'غير معروف',
        timezone:'',language:'',userAgent:'',first:u.created||ts,last:ts,count:0}],
      events:[],entries:0,logouts:0,firstSeen:u.created||ts,lastSeen:ts,
      lastEntry:ts,lastLogout:0,lastDisconnect:0,rank:u.rank,accountDeleted:false,seeded:true});
  }
  pruneDetection();
  db.sessions = db.sessions||[]; db.guestBans = db.guestBans||[]; db.vpnBans=db.vpnBans||[]; db.vpnLog=db.vpnLog||[]; vpnSettings(); flagSettings(); db.imageQueue=db.imageQueue||[]; imageSettings(); db.stories=db.stories||[]; db.newsPosts=db.newsPosts||[]; db.tiktoks=db.tiktoks||[]; db.tiktokLives=db.tiktokLives||[]; db.socialStreams=db.socialStreams||[]; db.reels=db.reels||[];
  if(db.announcement&&!db.newsPosts.length)
    db.newsPosts.push({id:'news-legacy-'+Date.now(),from:{id:'admin',nick:'الإدارة',rank:'malik'},
      text:db.announcement,image:'',video:'',ytId:'',reactions:{},comments:[],ts:Date.now()}); db.giftLog=db.giftLog||[]; db.recentJoiners=db.recentJoiners||[]; db.pinned=db.pinned||{}; pruneStories();
  db.privates=db.privates||[]; db.saraha=db.saraha||[]; db.sarahaBlocks=db.sarahaBlocks||[]; db.reports=db.reports||[]; db.rooms.forEach(r=>{ if(r.closed===undefined) r.closed=false; if(!r.desc) r.desc=ROOM_DESCS[r.name]||''; });
  for (const dr of DEFAULT_ROOMS) if (!db.rooms.some(r=>r.name===dr.name))
    db.rooms.push({...dr, id:'r'+Date.now().toString(36)+Math.floor(Math.random()*999), closed:false});
  const now=Date.now();
  db.sessions = db.sessions.filter(x=>x.expires>now);
  db.users.forEach(u=>{ if(!RANKS[u.rank])u.rank='member'; u.achievements=u.achievements||[]; u.streak=u.streak||0;
    u.weeklyPoints=u.weeklyPoints||0; u.weekKey=u.weekKey||'';
    u.stats=u.stats||{quizWins:0,songs:0,rpsWins:0,logins:0}; u.gems=u.gems??5; u.cover=u.cover||''; u.avatarPos=cleanImgPos(u.avatarPos,35); u.coverPos=cleanImgPos(u.coverPos,50); u.profileSong=u.profileSong||null; u.likes=u.likes||[]; u.inventory=u.inventory||[]; u.equipped=u.equipped||{}; u.premiumUntil=u.premiumUntil||0; u.vipUntil=u.vipUntil||0; u.vipSource=u.vipSource||''; u.nameStyle=cleanNameStyle(u.nameStyle); u.nameStyleUnlocked=!!u.nameStyleUnlocked; u.neonOwned=Array.isArray(u.neonOwned)?u.neonOwned.filter(id=>neonById(id)):[]; u.profileBg=(u.profileBg==='custom'||profileBgById(u.profileBg))?u.profileBg:''; u.profileBgCustom=u.profileBgCustom||''; u.profileBgPos=cleanImgPos(u.profileBgPos,50);
    // v3.10.15 توحيد القديم: صورة واحدة في cover والخلفية custom عليها
    if(u.profileBgCustom&&(!u.cover||u.profileBg==='custom'))u.cover=u.profileBgCustom;
    u.profileBgCustom='';
    if(u.cover&&(!u.profileBg||u.profileBg==='custom')){u.profileBg='custom';u.profileBgUploadUnlocked=true;} u.profileBgOwned=Array.isArray(u.profileBgOwned)?u.profileBgOwned.filter(id=>profileBgById(id)):[]; u.profileBgUploadUnlocked=!!u.profileBgUploadUnlocked; u.title=u.title||''; u.favStickers=u.favStickers||[]; u.recentStickers=u.recentStickers||[]; u.city=u.city||''; u.displayCountryCode=validCountryCode(u.displayCountryCode); u.hideCountry=!!u.hideCountry; u.hiddenMsgs=u.hiddenMsgs||[]; if(u.entranceFx===undefined)u.entranceFx=true; if(u.entranceSound===undefined)u.entranceSound=true; if(u.entranceOn===undefined)u.entranceOn=true; u.voiceCard=u.voiceCard||''; u.theme=u.theme||(u.dark?'dark':'light'); u.whisperMode=u.whisperMode||(u.acceptWhisper===false?'closed':'all'); u.invisibleUntil=u.invisibleUntil||0;
    for(const k of ['showLastSeen','showFriends','showGifts','acceptWhisper','acceptCalls','acceptFriendReq','notifEnabled']) if(u[k]===undefined)u[k]=true; });
}
loadDb().then(() => { normalizeDb(); pruneDb(); expireTimedBans(); expireTimedMutes(); save();
  setInterval(()=>{try{expireTimedBans();expireTimedMutes()}catch(e){console.error('ban/mute expiry',e.message)}},5000).unref();
  setInterval(()=>{ try{ pruneDb(); }catch(e){ console.error('prune',e.message); } }, 30*60*1000).unref();
  server.listen(PORT, () => console.log('فلاشوو شات v3.10.74 شغال على بورت ' + PORT));
});
