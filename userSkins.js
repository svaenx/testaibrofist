/* AIBROFIST — СКИНЫ: встроенные образы, витрина и голосование.
   История этой системы. Когда-то здесь жили скины игроков: картинка,
   которую игрок рисовал в Skin Editor и публиковал (/skins/publish),
   витрина Skins Browser и модерация загрузок. Автомодерация раз за
   разом пропускала неприемлемые картинки, и загрузку игроками выключили
   совсем (см. imgModeration.js — осталась для владельца).

   Теперь скины — это каталог ВСТРОЕННЫХ образов (см. skinPresets.js:
   мумия, зомби, коты, жнец — 30 фигур, все бесплатные, как в каталоге
   оригинального brofist.io). Игрок покупает образ на Avatar (кнопка
   Yes в окошке «Spend N coins?» — как в оригинале), надевает, и скин
   виден ВЕЗДЕ: в шапке, в профиле, у друзей и в самой игре. Рисунок
   каждой кожи — SVG, который /skin/my и /skins/many отдают картинкой
   data:image/svg+xml — сайт (skinAvatar.js) и игра (game.html) рисуют
   её тем же кодом, что и любые другие скины-картинки.

   Skins Browser — витрина тех же образов с голосованием, как в
   оригинале: поиск по автору/имени, сортировка по дате/рейтингу,
   страницы, клик по карточке — голос (код 0 — «Thanks for voting»,
   незарегистрированным — «Please sign in to vote»). Голоса хранятся
   в data/skinvotes.json; загрузка новых скинов игроками по-прежнему
   выключена — карточки витрины подписаны автором AIBROFIST.

   Модуль работает и на сервере, и в песочнице (offlineServer.js
   поднимает те же маршруты в браузере) — никаких новых зависимостей. */
'use strict';

const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync } = require('./fsAtomic');
const PRESETS = require('./skinPresets');

const AUTHOR = 'AIBROFIST';
const VOTE_FILE = path.join(__dirname, 'data', 'skinvotes.json');
const PER_PAGE = 18;                    // 6 колонок по 3 ряда, как в оригинале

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

/* принадлежность образа: у созданных раньше аккаунтов поля avOwned нет —
   собираем его из того, что уже надето (могло остаться с прошлой версии). */
function ownedOf(u) {
  if (!Array.isArray(u.avOwned)) u.avOwned = (u.avatar && PRESETS.has(u.avatar)) ? ['0', u.avatar] : ['0'];
  return u.avOwned;
}

/* скин игрока в виде картинки: '0' — обычный силуэт (пустая картинка),
   образ из каталога — его SVG. Ответ тем же форматом, что отдавала
   старая система картинок: { img, kind: 'full' }. */
function skinOf(u) {
  if (!u || !u.avatar || !PRESETS.has(u.avatar)) return { img: '', kind: 'full' };
  return { img: PRESETS.uri(u.avatar), kind: 'full' };
}

function register(app, acc) {
  const { currentUser, save } = acc;

  /* ---------- свой скин (игра) и скины по никам (шапка, профиль, списки) ---------- */

  app.get('/skin/my', (req, res) => {
    res.json(skinOf(currentUser(req)));
  });

  app.get('/skins/many', (req, res) => {
    const names = String(req.query.names || '').split(',').slice(0, 60);
    const db = acc.getDb();
    const skins = {};
    names.forEach(n => {
      const name = String(n || '').trim();
      if (!name) return;
      const u = db.users[name.toLowerCase()];
      if (u) {
        const s = skinOf(u);
        if (s.img) skins[u.name] = s;
      }
    });
    res.json({ skins });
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
    save();
    res.json({ status: 'success', avatar: u.avatar, skin: skinOf(u) });
  });

  /* ---------- витрина Skins Browser: список и голосование ---------- */

  app.get('/skinsBrowser/list', (req, res) => {
    const me = currentUser(req);
    const author = String(req.query.author || '').trim().toLowerCase();
    const name = String(req.query.name || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'rating');
    let skins = PRESETS.list().map(p => ({
      id: p.id,
      skinName: p.name,
      author: AUTHOR,
      rating: ratingOf(p.id),
      myVote: !!(me && votes[p.id] && votes[p.id][me.name.toLowerCase()])
    }));
    if (author) skins = skins.filter(s => s.author.toLowerCase().indexOf(author) !== -1);
    if (name) skins = skins.filter(s => s.skinName.toLowerCase().indexOf(name) !== -1);
    // «по дате» — порядок каталога (у встроенных образов дата = место в каталоге)
    if (sort === 'rating') skins.sort((a, b) => b.rating - a.rating);
    else if (sort === 'name') skins.sort((a, b) => a.skinName.localeCompare(b.skinName));
    else skins.sort((a, b) => 0);
    const pages = Math.max(1, Math.ceil(skins.length / PER_PAGE));
    let page = parseInt(req.query.page, 10) || 1;
    if (page < 1) page = 1;
    if (page > pages) page = pages;
    res.json({
      status: 'success',
      page: page + '/' + pages,
      skins: skins.slice((page - 1) * PER_PAGE, page * PER_PAGE)
    });
  });

  app.post('/skinsBrowser/vote', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', code: 1, message: 'Please sign in to vote' });
    const id = String((req.body && req.body.id) || '').trim();
    if (!PRESETS.has(id)) return res.json({ status: 'error', code: 2, message: 'No such skin' });
    const key = u.name.toLowerCase();
    const v = votes[id] || (votes[id] = {});
    let voted;
    if (v[key]) { delete v[key]; voted = false; }       // повторный клик снимает голос
    else { v[key] = 1; voted = true; }
    if (!Object.keys(votes[id]).length) delete votes[id];
    try {
      if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      atomicWriteFileSync(VOTE_FILE, JSON.stringify(votes, null, 2));
    } catch (e) { /* песочница без записи — голос живёт до перезагрузки */ }
    res.json({ status: 'success', voted: voted, rating: ratingOf(id) });
  });
}

module.exports = { register, reload: loadVotes };
