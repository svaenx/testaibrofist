/* Brofist.online — СКИНЫ: встроенные образы, витрина с голосованием и
   рисунки игроков из Skin Editor с проверкой владельца.
   История этой системы. Когда-то здесь жили скины игроков: картинка,
   которую игрок рисовал в Skin Editor и публиковал (/skins/publish),
   витрина Skins Browser и модерация загрузок. Автомодерация раз за
   разом пропускала неприемлемые картинки, и загрузку игроками выключили
   совсем (см. imgModeration.js — осталась для владельца).

   Теперь скины — это каталог ВСТРОЕННЫХ образов (см. skinPresets.js:
   мумия, зомби, коты, жнец — 30 фигур, все бесплатные, как в каталоге
   оригинального brofist.io). Игрок покупает образ на Avatar, надевает,
   и скин виден ВЕЗДЕ: в шапке, в профиле, у друзей и в самой игре.

   Вторая половина этого модуля — вернуть редактор, но БЕЗ автомодерации:
   игрок рисует скин в Skin Editor (skinEditor.html) и отправляет на
   проверку. Единственный модератор — владелец сайта: в панели владельца
   галочка добавляет скин в общий каталог сообщества, крестик — нет.
   Автору о решении приходит личное сообщение от Brofist.online (messages.js).
   Одобренные скины носит любой; свой рисунок автор может носить и до
   одобрения (отклонённый — нельзя). Рисунок хранится как PNG data-URI
   с пропорциями фигуры 100:336 (голова-круг и тело-капсула, шея
   прозрачная — ровно как у дефолтных скинов skinPresets.js) и kind
   'full': игра рисует ТОЛЬКО картинку, без силуэта под ней, поэтому
   чёрные поля по бокам исключены (см. figure() в game.html — ветка
   для не-accessory скинов). Прежние рисунки-аксессуары (kind
   'accessory2') лежат в журнале со своим kind и рисуются по-старому.

   Надетое живёт в двух полях аккаунта: u.avatar — образ из каталога
   пресетов, u.skinWear = { t: 'c' | 'm', id } — рисунок (c = из общего
   каталога одобренных, m = своя отправка). Рисунок перекрывает пресет;
   выбор пресета на Avatar снимает рисунок.

   Модуль работает и на сервере, и в песочнице (offlineServer.js
   поднимает те же маршруты в браузере) — никаких новых зависимостей. */
'use strict';

const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync } = require('./fsAtomic');
const PRESETS = require('./skinPresets');

const AUTHOR = 'Brofist.online';
const VOTE_FILE = path.join(__dirname, 'data', 'skinvotes.json');
const SUBMIT_FILE = path.join(__dirname, 'data', 'skinsubmits.json');
const PER_PAGE = 18;                    // 6 колонок по 3 ряда, как в оригинале

const NAME_MAX = 24;                 // символы в названии скина
const IMG_MAX = 300000;              // символов base64 (~220 КБ бинарно) — запас
const MAX_PENDING = 3;               // незакрытых отправок на игрока
const MAX_RECORDS = 1500;            // всего записей в журнале (старые отклонённые вытесняются)
const RESUBMIT_MS = Number(process.env.SKIN_RESUBMIT_MS) || 15000;   // антиспам
const COMMUNITY_MAX = 120;           // сколько одобренных отдаём в общий каталог

/* управляющие и невидимые символы недопустимы — тот же приём, что в messages.js */
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const cleanText = (v, max) => String(v == null ? '' : v).replace(BAD_CHARS, '').trim().slice(0, max);

/* голоса: { skinId: { нижнийНик: 1 } }. Файл читаем один раз на старте
   и после reload(); на каждый голос — атомарная запись. */
let votes = {};
function loadVotes() {
  try { votes = JSON.parse(fs.readFileSync(VOTE_FILE, 'utf8')) || {}; }
  catch (e) { votes = {}; }
  if (typeof votes !== 'object' || !votes) votes = {};
}
loadVotes();

function ratingOf(id) {
  const v = votes[id];
  return v ? Object.keys(v).length : 0;
}

/* ---------- журнал рисунков из Skin Editor ---------- */
let skins = [];
let lastSubmitAt = Object.create(null);   // ник -> время последней отправки (только в памяти)

function loadSubmits() {
  try { skins = JSON.parse(fs.readFileSync(SUBMIT_FILE, 'utf8')) || []; }
  catch (e) { skins = []; }
  if (!Array.isArray(skins)) skins = [];
}
loadSubmits();

let submitTimer = null;
function saveSubmits() {
  clearTimeout(submitTimer);
  submitTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      atomicWriteFileSync(SUBMIT_FILE, JSON.stringify(skins));
    } catch (e) { /* песочница без записи — рисунки живут до перезагрузки */ }
  }, 300);
}

const submitById = id => skins.find(s => s.id === id) || null;
const approvedSorted = () => skins
  .filter(s => s.status === 'approved')
  .sort((a, b) => (b.decidedAt || 0) - (a.decidedAt || 0))
  .slice(0, COMMUNITY_MAX);

/* Проверка картинки: только PNG data-URI из canvas.toDataURL, настоящая
   PNG-подпись и разумные размеры (IHDR лежит по фиксированным смещениям —
   читаем вручную, чтобы один и тот же код работал и в node, и в песочнице). */
function pngOk(uri) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(uri || ''));
  if (!m || m[1].length < 100 || m[1].length > IMG_MAX) return false;
  try {
    const b = Buffer.from(m[1], 'base64');
    if (b.length < 40) return false;
    if (b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return false;
    const w = (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0;
    const h = (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0;
    return w >= 32 && w <= 512 && h >= 32 && h <= 512;
  } catch (e) { return false; }
}

/* Рисунок, надетый на аккаунт, -> {img, kind} или null. Отклонённая своя
   работа снимается сама: запись есть, а статус 'rejected' носить нельзя. */
function wornOf(u) {
  if (!u || !u.skinWear || !u.skinWear.id) return null;
  const rec = submitById(u.skinWear.id);
  if (!rec) return null;
  if (rec.status === 'rejected') return null;
  return { img: rec.img, kind: rec.kind || 'accessory2' };
}

function trimSubmits() {
  if (skins.length <= MAX_RECORDS) return;
  const drop = skins.length - MAX_RECORDS;
  const rejected = skins.filter(s => s.status === 'rejected').sort((a, b) => (a.decidedAt || 0) - (b.decidedAt || 0));
  for (let i = 0; i < drop && rejected.length; i++) skins = skins.filter(s => s !== rejected[i]);
  if (skins.length > MAX_RECORDS) skins = skins.slice(skins.length - MAX_RECORDS);
}

/* принадлежность образа: у созданных раньше аккаунтов поля avOwned нет —
   собираем его из того, что уже надето (могло остаться с прошлой версии). */
function ownedOf(u) {
  if (!Array.isArray(u.avOwned)) u.avOwned = (u.avatar && PRESETS.has(u.avatar)) ? ['0', u.avatar] : ['0'];
  return u.avOwned;
}

/* скин игрока в виде картинки. Рисунок из Skin Editor (u.skinWear)
   перекрывает образ из каталога; '0' и пусто — обычный силуэт. */
function skinOf(u) {
  const worn = wornOf(u);
  if (worn) return worn;
  if (!u || !u.avatar || !PRESETS.has(u.avatar)) return { img: '', kind: 'full' };
  return { img: PRESETS.uri(u.avatar), kind: 'full' };
}

function register(app, acc) {
  const { currentUser, save, isOwner, getDb, key } = acc;
  const messages = require('./messages.js');

  /* ---------- свой скин (игра) и скины по никам (шапка, профиль, списки) ---------- */

  app.get('/skin/my', (req, res) => {
    res.json(skinOf(currentUser(req)));
  });

  app.get('/skins/many', (req, res) => {
    const names = String(req.query.names || '').split(',').slice(0, 60);
    const db = acc.getDb();
    const skinsOut = {};
    names.forEach(n => {
      const name = String(n || '').trim();
      if (!name) return;
      const u = db.users[name.toLowerCase()];
      if (u) {
        const s = skinOf(u);
        if (s.img) skinsOut[u.name] = s;
      }
    });
    res.json({ skins: skinsOut });
  });

  /* ---------- каталог образа для Avatar: список, покупка, примерка ---------- */

  app.get('/avatar/catalog', (req, res) => {
    const u = currentUser(req);
    if (!u) {
      // гость листает витрину вместе со всеми: купить и надеть попросит войти
      return res.json({ status: 'success', guest: true, items: PRESETS.list(), owned: [], avatar: '0' });
    }
    res.json({
      status: 'success',
      guest: false,
      items: PRESETS.list(),
      owned: ownedOf(u).slice(),
      avatar: PRESETS.has(u.avatar) ? u.avatar : '0',
      coins: u.coins || 0
    });
  });

  app.post('/avatar/buy', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const id = String((req.body && req.body.id) || '').trim();
    const item = PRESETS.get(id);
    if (!item) return res.json({ status: 'error', message: 'No such skin' });
    const owned = ownedOf(u);
    const has = owned.indexOf(id) !== -1;
    if (!has) {
      const price = item.price || 0;
      if ((u.coins || 0) < price) return res.json({ status: 'error', message: 'Not enough coins' });
      u.coins = (u.coins || 0) - price;
      owned.push(id);
      // образ надевается сразу после покупки — как «купил = надел» в остальном магазине
      u.avatar = id;
    } else {
      u.avatar = id;
    }
    delete u.skinWear;               // выбран пресет — рисунок из редактора снимается
    save();
    res.json({ status: 'success', owned: owned.slice(), avatar: u.avatar, skin: skinOf(u), coins: u.coins || 0 });
  });

  app.post('/avatar/equip', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const id = String((req.body && req.body.id) || '').trim();
    if (id !== '0' && !PRESETS.has(id)) return res.json({ status: 'error', message: 'No such skin' });
    if (id !== '0' && ownedOf(u).indexOf(id) === -1) return res.json({ status: 'error', message: 'Buy this skin first' });
    u.avatar = id;
    delete u.skinWear;
    save();
    res.json({ status: 'success', avatar: u.avatar, skin: skinOf(u) });
  });

  /* ---------- рисунки из Skin Editor: отправка, мои скины, носка ---------- */

  app.post('/skins/submit', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const name = cleanText(req.body.name, NAME_MAX);
    if (!name) return res.json({ status: 'error', message: 'Give the skin a name' });
    const img = cleanText(req.body.img, IMG_MAX + 64);
    if (!pngOk(img)) return res.json({ status: 'error', message: 'The drawing must be a PNG up to 300 KB' });
    const now = Date.now();
    if (lastSubmitAt[key(u.name)] && now - lastSubmitAt[key(u.name)] < RESUBMIT_MS)
      return res.json({ status: 'error', message: 'Too often — wait a bit' });
    const mine = skins.filter(s => key(s.by) === key(u.name) && s.status === 'pending');
    if (mine.length >= MAX_PENDING)
      return res.json({ status: 'error', message: 'You already have ' + MAX_PENDING + ' skins waiting for review' });
    lastSubmitAt[key(u.name)] = now;
    skins.push({
      id: 's' + now.toString(36) + Math.floor(Math.random() * 46656).toString(36),
      name, by: u.name, at: now, img,
      kind: 'full', status: 'pending'
    });
    trimSubmits();
    saveSubmits();
    res.json({ status: 'success' });
  });

  app.get('/skins/mine', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'success', skins: [], wearing: '' });
    const mine = skins
      .filter(s => key(s.by) === key(u.name))
      .sort((a, b) => b.at - a.at)
      .slice(0, 30)
      .map(s => ({ id: s.id, name: s.name, at: s.at, status: s.status, img: s.img, kind: s.kind }));
    res.json({ status: 'success', skins: mine, wearing: u.skinWear && u.skinWear.t === 'm' ? u.skinWear.id : '' });
  });

  app.get('/skins/community', (req, res) => {
    const u = currentUser(req);
    res.json({
      status: 'success',
      skins: approvedSorted().map(s => ({ id: s.id, name: s.name, by: s.by, at: s.decidedAt || s.at })),
      wearing: u && u.skinWear && u.skinWear.t === 'c' ? u.skinWear.id : ''
    });
  });

  app.get('/skins/img', (req, res) => {
    const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 60);
    const imgs = {};
    ids.forEach(id => { const s = submitById(id); if (s && s.status !== 'rejected') imgs[id] = s.img; });
    res.json({ imgs });
  });

  app.post('/skins/wear', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const raw = String(req.body.id || '');
    if (!raw) {                          // пусто — снять рисунок (остаётся пресет)
      delete u.skinWear;
      save();
      return res.json({ status: 'success' });
    }
    const m = /^([cm]):([A-Za-z0-9]+)$/.exec(raw);
    const rec = m ? submitById(m[2]) : null;
    if (!rec) return res.json({ status: 'error', message: 'No such skin' });
    if (rec.status === 'rejected') return res.json({ status: 'error', message: 'This skin was not added to the game' });
    if (m[1] === 'c' && rec.status !== 'approved') return res.json({ status: 'error', message: 'This skin is not in the catalog yet' });
    if (m[1] === 'm' && key(rec.by) !== key(u.name)) return res.json({ status: 'error', message: 'This is not your skin' });
    u.skinWear = { t: m[1], id: rec.id };
    save();
    res.json({ status: 'success' });
  });

  /* ---------- очередь проверки (владелец) ---------- */

  app.get('/skins/review', (req, res) => {
    const u = currentUser(req);
    if (!isOwner(u)) return res.json({ status: 'error', message: 'Owner only' });
    const pending = skins.filter(s => s.status === 'pending').sort((a, b) => a.at - b.at);
    const decided = skins.filter(s => s.status !== 'pending').sort((a, b) => (b.decidedAt || 0) - (a.decidedAt || 0)).slice(0, 20);
    res.json({
      status: 'success',
      pending: pending.map(s => ({ id: s.id, name: s.name, by: s.by, at: s.at, img: s.img, kind: s.kind })),
      decided: decided.map(s => ({ id: s.id, name: s.name, by: s.by, at: s.decidedAt || s.at, status: s.status }))
    });
  });

  /* ---------- решение: галочка — добавить, крестик — нет ---------- */

  app.post('/skins/review/decision', (req, res) => {
    const u = currentUser(req);
    if (!isOwner(u)) return res.json({ status: 'error', message: 'Owner only' });
    const rec = submitById(String(req.body.id || ''));
    if (!rec) return res.json({ status: 'error', message: 'No such skin' });
    if (rec.status !== 'pending') return res.json({ status: 'error', message: 'Already decided' });
    const ok = String(req.body.ok) === '1';
    rec.status = ok ? 'approved' : 'rejected';
    rec.decidedAt = Date.now();
    trimSubmits();
    saveSubmits();
    // автор узнаёт о решении личным сообщением от Brofist.online — «почта» внутри игры
    const db = getDb();
    if (db.users[key(rec.by)]) {
      messages.systemPost('Brofist.online', rec.by, ok
        ? 'Your skin «' + rec.name + '» was added to the game! You will find it in the Skins Browser, and everyone can wear it now.'
        : 'Your skin «' + rec.name + '» was not added this time. You can improve it in the Skin Editor and send it again.');
    }
    res.json({ status: 'success', ok: ok ? 1 : 0 });
  });

  /* ---------- витрина Skins Browser: список и голосование ---------- */

  app.get('/skinsBrowser/list', (req, res) => {
    const me = currentUser(req);
    const author = String(req.query.author || '').trim().toLowerCase();
    const name = String(req.query.name || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'rating');
    let skinsList = PRESETS.list().map(p => ({
      id: p.id,
      skinName: p.name,
      author: AUTHOR,
      rating: ratingOf(p.id),
      myVote: !!(me && votes[p.id] && votes[p.id][me.name.toLowerCase()])
    }));
    if (author) skinsList = skinsList.filter(s => s.author.toLowerCase().indexOf(author) !== -1);
    if (name) skinsList = skinsList.filter(s => s.skinName.toLowerCase().indexOf(name) !== -1);
    // «по дате» — порядок каталога (у встроенных образов дата = место в каталоге)
    if (sort === 'rating') skinsList.sort((a, b) => b.rating - a.rating);
    else if (sort === 'name') skinsList.sort((a, b) => a.skinName.localeCompare(b.skinName));
    else skinsList.sort((a, b) => 0);
    const pages = Math.max(1, Math.ceil(skinsList.length / PER_PAGE));
    let page = parseInt(req.query.page, 10) || 1;
    if (page < 1) page = 1;
    if (page > pages) page = pages;
    res.json({
      status: 'success',
      page: page + '/' + pages,
      skins: skinsList.slice((page - 1) * PER_PAGE, page * PER_PAGE)
    });
  });

  app.post('/skinsBrowser/vote', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', code: 1, message: 'Please sign in to vote' });
    const id = String((req.body && req.body.id) || '').trim();
    if (!PRESETS.has(id)) return res.json({ status: 'error', code: 2, message: 'No such skin' });
    const lowName = u.name.toLowerCase();
    const v = votes[id] || (votes[id] = {});
    let voted;
    if (v[lowName]) { delete v[lowName]; voted = false; }       // повторный клик снимает голос
    else { v[lowName] = 1; voted = true; }
    if (!Object.keys(votes[id]).length) delete votes[id];
    try {
      if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      atomicWriteFileSync(VOTE_FILE, JSON.stringify(votes, null, 2));
    } catch (e) { /* песочница без записи — голос живёт до перезагрузки */ }
    res.json({ status: 'success', voted: voted, rating: ratingOf(id) });
  });
}

module.exports = { register, reload: () => { loadVotes(); loadSubmits(); }, skinOf, wornOf, approvedSorted };
