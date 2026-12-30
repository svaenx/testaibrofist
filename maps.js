// ============ КАРТЫ: публикация из редактора и Maps Browser ============
const fs = require('fs');
const path = require('path');
const { atomicWriteFileSync } = require('./fsAtomic.js');

const DATA_DIR = path.join(__dirname, 'data');
const MAPS_FILE = path.join(DATA_DIR, 'maps.json');

const MODES = ['hideAndSeek', 'race', 'murder', 'team', 'war', 'party', 'adventure', 'sandbox'];
/* Отдельные режимы играются на механике пряток: карта Murder Mystery, Team Battle, War, Party или Adventure —
   это карта пряток со своим видом (mapType), её объекты — те же, что у пряток (см. wrongForMode). */
const FAMILY = { murder: 'hideAndSeek', team: 'hideAndSeek', war: 'hideAndSeek', party: 'hideAndSeek', adventure: 'hideAndSeek' };
function familyOf(t) { return FAMILY[t] || t; }
/* Владелец сайта — ОДИН список, accounts.js (OWNER_ALIASES). Раньше
   здесь был свой отдельный список с тем же умолчанием, но независимо
   пересчитанный — малейшее расхождение с accounts.js (например, после
   смены владельца только в одном месте) и /owner/removeMap начинал
   писать настоящему владельцу «Not available». accounts.js требуется
   раньше maps.js в server.js, так что к этому моменту он уже полностью
   загружен — циклической зависимости нет (сам accounts.js требует
   maps.js лениво, внутри функций, а не при загрузке модуля).
   в игровые режимы попадают только карты владельца сайта. */
const { OWNER_ALIASES } = require('./accounts.js');
const isOwnerName = n => OWNER_ALIASES.indexOf(String(n || '').toLowerCase()) !== -1;
/* Буквы медалей за время (см. rankForTime в ranks.js). ranks.js сам
   требует этот файл лениво, внутри build() — цикла загрузки здесь нет. */
const RANK_LETTERS = require('./ranks.js').RANK_ORDER;

const DAILY_LIMIT = 3;                 // сколько новых карт можно выложить за сутки
const REWARD      = 10;                // монет за каждую новую опубликованную карту
const COIN_LIMIT  = 3;                 // максимум монет в одной карте — защита от накрутки
const OBJ_LIMIT   = 2000;              // максимум объектов в карте, одинаково во всех режимах
const OBJ_MIN     = 100;               // минимум объектов для публикации — иначе награду накрутить проще, чем карту построить
const TEXT_MAX_RATIO = 0.3;
/* Бан Maps Browser за спам (фото IMG_3216): 21 день, порог — больше шести
   новых карт за час (обычная публикация в этот порог не попадает). */
const MAP_BAN_DAYS = 21;
const MAP_SPAM_HOURLY = 6;
/* Волна 23: категории карт, продвижение за монеты, монеты автору за лайки, недельная подборка. */
const CATEGORIES   = ['parkour', 'speedrun', 'minigame', 'puzzle', 'troll', 'layout', 'model'];
const PROMO_PRICE  = 50;               // монет за сутки продвижения карты
const PROMO_MS     = 24 * 60 * 60 * 1000;
const LIKE_COIN_DAY = 20;              // максимум монет автору за лайки в сутки
const PACK_SIZE    = 5, PACK_REWARD = 50;            // не больше 30% карты — текстовые объекты, остальное геометрия

// у каждого режима свой набор объектов; общие доступны везде
/* Платформа, ротатор, батут, яд и шипы стали свойствами обычных объектов,
   а дверь — воротами. Типы оставлены в списке, чтобы старые карты
   принимались: редактор превращает их в свойства при загрузке. */
const TOOL_MODES = {
  rect:null, circle:null, triangle:null, text:null, coin:null,
  gate:null, spawn:null, finishline:null,
  button:null, lever:null, water:null, laserFeed:null, laserReceiver:null,
  zombie:['hideAndSeek'],       // модификация Zombie Apocalypse — только прятки
  teleport:null,               // пара площадок — есть в обоих режимах, как кнопка/рычаг
  key:null, gravzone:null, trigger:null, zipline:null, heli:['hideAndSeek'],     // ключ к двери и зона гравитации/ветра (идеи игроков)
  star:null,                   // звезда для сбора (идея «Find all the stars»): в гонке без всех звёзд финиш закрыт
  cover:['hideAndSeek'],
  cannon:['hideAndSeek'],       // пушка «Пиратской войны» — стреляют из неё в режиме «Война»
  camera:['race'], spyFlag:['race'],   // «Шпион» в гонке: камеры и флаг, без которого финиш закрыт
  checkpoint:['race'],
  grass:null, bush:null, rock:null, fern:null, vine:null, thorn:null,   // декорации природы — рисуются, физику не трогают
  hill:null, ring:null, arc:null,   // крупная природа: холм, травяное кольцо, травяная арка
  crusher:null, bridge:null,        // пресс (падает и давит) и верёвочный мост (провисает) — во всех режимах
  note:null,                        // нота-блок (идеи «Note blocks»): звучит при касании — во всех режимах
  potion:null, gportal:null,        // зелье размера (#1027) и портал гравитации (#1947) — во всех режимах
  // устаревшие типы — принимаем, но в палитре их больше нет
  poison:null, spike:null, bounce:null, platform:null, rotator:null,
  enemy:null, crystal:null,        // старое ПвЕ-приключение убрано: враг и кристалл живут только в старых картах
  door:null, seeker:null, liquid:null, box:null, superGate:null
};
const TOOL_RU = {
  cover:'Cover', seeker:'Seeker', door:'Door', button:'Button',
  lever:'Lever', checkpoint:'Checkpoint', finishline:'Finish', water:'Water',
  teleport:'Teleport', star:'Star', zombie:'Zombie', liquid:'Liquid', superGate:'SUPER BRO gate',
  note:'Note'
};

// объекты карты (mapData — JSON из редактора)
function objectsOf(raw) {
  try {
    const m = JSON.parse(raw);
    const list = Array.isArray(m) ? m : (m && Array.isArray(m.objects) ? m.objects : []);
    return list.filter(o => o && typeof o.type === 'string');
  } catch (e) { return []; }
}

// какие объекты не подходят заявленному режиму
function wrongForMode(list, mode) {
  const bad = new Set();
  list.forEach(o => {
    // o.type — строка из присланного JSON; "constructor"/"toString" и т.п.
    // резолвятся через прототип в обычную функцию Object, а не в undefined,
    // и .indexOf на ней рвёт запрос — hasOwnProperty отсекает это заранее
    if (!Object.prototype.hasOwnProperty.call(TOOL_MODES, o.type)) return;
    const allowed = TOOL_MODES[o.type];
    if (allowed && allowed.indexOf(mode) === -1 && allowed.indexOf(familyOf(mode)) === -1) bad.add(o.type);
  });
  return Array.from(bad);
}

// сколько монет лежит в карте
function coinsInMap(raw) {
  return objectsOf(raw).filter(o => o.type === 'coin').length;
}

/* Медали за время на карте (см. rankForTime в ranks.js) — задаёт только
   владелец сайта, см. /owner/setMapRankTiers ниже. От клиента приходит
   {БУКВА: секунды}; пустая строка/0/мусор для буквы — порог для неё
   просто не задан, а не ошибка (поле в форме почистили). Неизвестная
   буква или не-объект — вот это уже ошибка формы, вся правка отклоняется. */
function parseLadder(obj) {
  if (obj === undefined || obj === null) return [];
  if (typeof obj !== 'object' || Array.isArray(obj)) return false;
  const out = [];
  for (const rank of Object.keys(obj)) {
    if (RANK_LETTERS.indexOf(rank) === -1) return false;
    const sec = Number(obj[rank]);
    if (!(sec > 0) || sec > 36000) continue;    // до 10 часов — больше заведомо опечатка, но не аварийная
    out.push({ rank, ms: Math.round(sec * 1000) });
  }
  return out;
}
// raw -> внутренний вид rankTiers карты (null — медали с карты сняты, false — вход не распознан)
function parseRankTiers(raw, mapType) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (mapType === 'race') {
    const race = parseLadder(raw.race);
    if (race === false) return false;
    return race.length ? { race } : null;
  }
  const hider = parseLadder(raw.hider);
  const seeker = parseLadder(raw.seeker);
  if (hider === false || seeker === false) return false;
  if (!hider.length && !seeker.length) return null;
  const out = {};
  if (hider.length) out.hider = hider;
  if (seeker.length) out.seeker = seeker;
  return out;
}

// медаль ТЕКУЩЕГО зрителя на этой карте — для карточки в Maps Browser
// (та же лестница, что и в общем ранге, см. medalAvgRace/medalAvgHs)
function medalOf(m, me) {
  if (!m.rankTiers || !me) return null;
  const mapKey = m.author + '|' + m.mapName;
  const rk = require('./ranks.js');
  if (m.mapType === 'race') {
    const ms = me.rcBest && me.rcBest[mapKey];
    if (!(ms > 0) || !Array.isArray(m.rankTiers.race)) return null;
    const r = rk.rankForTime(m.rankTiers.race, ms, 'min');
    return r ? { race: r } : null;
  }
  const e = me.hsMapBest && me.hsMapBest[mapKey];
  if (!e) return null;
  const out = {};
  if (Array.isArray(m.rankTiers.hider) && e.hiderMs > 0) {
    const r = rk.rankForTime(m.rankTiers.hider, e.hiderMs, 'max'); if (r) out.hider = r;
  }
  if (Array.isArray(m.rankTiers.seeker) && e.seekerMs > 0) {
    const r = rk.rankForTime(m.rankTiers.seeker, e.seekerMs, 'min'); if (r) out.seeker = r;
  }
  return Object.keys(out).length ? out : null;
}

// счётчики оценок: голоса игроков + ручная правка владельца
function tally(m) {
  const votes = Object.values(m.votes || {});
  // boost может быть отрицательным: так владелец способен выставить
  // итог меньше, чем реальных голосов. Ниже нуля не опускаемся.
  const likes = Math.max(0, votes.filter(v => v > 0).length + (m.boostLikes || 0));
  const dislikes = Math.max(0, votes.filter(v => v < 0).length + (m.boostDislikes || 0));
  return { likes, dislikes, rating: likes - dislikes };
}
function retally(m) {
  const t = tally(m);
  m.rating = t.rating;
  return t;
}

/* Превью карт убраны: раньше /getMapsForList считал для каждой карты
   компактную геометрию (до 400 объектов, previewOf) — список карт заметно
   тяжелел и медленнее отдавался. Теперь карточка в Maps Browser — только
   текст и кнопки, как в оригинальном списке карт. */

/* Сколько новых карт автор выложил за сутки.
   Считаем по счётчику в аккаунте, а не по списку карт: раньше можно
   было выложить карту, получить монеты, удалить её — и счётчик падал,
   так что и лимит, и награда обходились бесконечно. */
function publishedToday(u) {
  if (!u) return 0;
  if (!u.mapDay || Date.now() - u.mapDay > 864e5) return 0;
  return u.mapCount || 0;
}
function countPublish(u) {
  if (!u.mapDay || Date.now() - u.mapDay > 864e5) { u.mapDay = Date.now(); u.mapCount = 0; }
  u.mapCount = (u.mapCount || 0) + 1;
  /* Бан Maps Browser за спам картами (фото IMG_3216: «You have been banned
     from Maps Browser for 21 days for map spamming.»): больше шести НОВЫХ
     карт за час — все они удаляются, автор теряет доступ к Maps Browser
     на 21 день. Лимит не касается владельца сайта. */
  u.mapPubLog = (Array.isArray(u.mapPubLog) ? u.mapPubLog : []).filter(t => Date.now() - t < 3600000);
  u.mapPubLog.push(Date.now());
  if (u.mapPubLog.length > MAP_SPAM_HOURLY && !isOwnerName(u.name)) {
    u.mapBanUntil = Date.now() + MAP_BAN_DAYS * 864e5;
    u.mapBanReason = 'map spamming';
    u.mapPubLog = [];
    // спам-пачка удаляется: оставляем только карты до бана
    const cutoff = Date.now();
    for (let i = maps.length - 1; i >= 0; i--) {
      const m = maps[i];
      if (low(m.author) === low(u.name) && (m.created || m.date || 0) > cutoff - 3700000) maps.splice(i, 1);
    }
    save();
  }
}
function mapBanOf(u) {
  if (!u || !u.mapBanUntil || Date.now() >= u.mapBanUntil) return null;
  if (isOwnerName(u.name)) return null;
  return { until: u.mapBanUntil, days: Math.ceil((u.mapBanUntil - Date.now()) / 864e5), reason: u.mapBanReason || 'map spamming' };
}
function publishWait(u) {
  const left = (u.mapDay || Date.now()) + 864e5 - Date.now();
  return Math.max(0, left);
}

let maps = [];

function load() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(MAPS_FILE)) maps = JSON.parse(fs.readFileSync(MAPS_FILE, 'utf8'));
  } catch (e) { console.log('maps.json не прочитан, начинаю с нуля'); }
  if (!Array.isArray(maps)) maps = [];
  seedBuiltin();
}

/* Встроенные карты: лежат в репозитории (builtinMaps/) и при запуске сами
   появляются в каталоге от имени автора. showcase — витрина, а не уровень:
   в случайный подбор комнат такая карта не попадает (см. randomFor), её
   открывают из Maps Browser. play — уровень: он попадает в подбор карт своего
   типа, даже если автор не владелец сайта, а с only — только в комнаты этого
   режима (см. poolFor и hsMapOk в server.js). ver поднимаем, когда меняем саму
   карту, — тогда она обновится; свою карту с тем же именем автор не потеряет. */
/* Все встроенные карты — ТОЛЬКО оригинал: настоящие карты сообщества
   brofist.io, скачанные с brofist.io/getMapData (см. scripts/fetch_hs_sb_maps.py
   и scripts/convert_orig_batch.py). Автор и название — ровно как у оригинала.
   Приключение (Two Player Adventure): старт/выход/чекпоинты/яд/ворота/платформы
   совпадают с оригиналом точь-в-точь. Мультяшные карты нашего рисунка убраны. */
/* Все встроенные карты — ТОЛЬКО оригинал: весь каталог Maps Browser
   brofist.io (страницы 1..60 по порядку, scripts/fetch_all_maps.py ->
   scripts/convert_all_maps.py). Автор и название — ровно как у оригинала.
   Мусорные карты «где только текст» (плакаты/комиксы без игровой
   геометрии) удалены — список проверен по превью. */
/* Все встроенные карты — ТОЛЬКО оригинал: весь каталог Maps Browser
   brofist.io (страницы 1..60 по порядку, scripts/fetch_all_maps.py ->
   scripts/convert_all_maps.py). Автор и название — ровно как у оригинала.
   Мусорные карты «где только текст» (плакаты/комиксы без игровой
   геометрии) удалены — список проверен по превью. */
/* Все встроенные карты — ТОЛЬКО оригинал: весь каталог Maps Browser
   brofist.io (страницы 1..60 по порядку, scripts/fetch_all_maps.py ->
   scripts/convert_all_maps.py). Автор и название — ровно как у оригинала.
   Мусорные карты «где только текст» (плакаты/комиксы без игровой
   геометрии) удалены — список проверен по превью. */
/* Все встроенные карты — ТОЛЬКО оригинал: весь каталог Maps Browser
   brofist.io (страницы 1..60 по порядку, scripts/fetch_all_maps.py ->
   scripts/convert_all_maps.py). Автор и название — ровно как у оригинала.
   Мусорные карты «где только текст» (плакаты/комиксы без игровой
   геометрии) удалены — список проверен по превью. */
const BUILTIN = [
  // «Приключение» (см. adventure.js) — Two Player Adventure оригинала: кооп-паззл-платформер
  // (кнопки держат ворота, рычаги включают платформы, яд, чекпоинты, общий выход-«ворота»).
  { file: 'adv_orig_1.json', mapName: "guest.ax7", author: "Leonid_2004", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  // Песочница оригинала: настоящие ролевые постройки игроков.
  { file: 'sb_orig_1.json', mapName: "2016 - 2026", author: "UltraMaster", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_2.json', mapName: "это что", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_3.json', mapName: "с 10 летием да", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_4.json', mapName: "what the object", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_5.json', mapName: "10 years", author: "User_Unknown", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_6.json', mapName: "question for all", author: "smells", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_2.json', mapName: "some level", author: "noH", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  // Hide and Seek оригинала: общие карты классики и её вариантов
  // (Murder Mystery, Team Battle, «Война», «Вечеринка»).
  { file: 'hs_orig_1.json', mapName: "locomotion", author: "Draco99", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'sb_orig_7.json', mapName: "склад (DEMO)", author: "Miroslav99", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_8.json', mapName: "не заходить", author: "Miroslav99", mapType: 'sandbox', ver: 2, play: true },
  { file: 'hs_orig_2.json', mapName: "pissy", author: "PIDORAS1234", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_3.json', mapName: "bisexual pride by ████ & luna", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_4.json', mapName: "e621 by ████ & luna", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_9.json', mapName: "race2", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_5.json', mapName: "😱REAL FACE OSA😱(OUSAF AHMED)", author: "Instasvalka", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_10.json', mapName: "БроБред", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_11.json', mapName: "Play", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_12.json', mapName: "Сиськи", author: "Leonid_2004", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_6.json', mapName: "Bathroom", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_7.json', mapName: "Simple short map", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_8.json', mapName: "письмо спустя 6 лет", author: "Odis_11", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_9.json', mapName: "Glitchcore by zooty", author: "liptonvlico1029", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_10.json', mapName: "Funky - 2PA by TrueNinja", author: "liptonvlico1029", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_11.json', mapName: "Full Bloom by zooty", author: "liptonvlico1029", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_13.json', mapName: "FREE PALESTINE", author: "AmbBrick", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_14.json', mapName: "Модели разных объектов 1 часть", author: "dianasivacenko", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_12.json', mapName: "Сотворение пустоты", author: "koshka1237", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_13.json', mapName: "План побега от себя", author: "koshka1237", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_14.json', mapName: "Mini Map 13 - Extra [6082]", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_15.json', mapName: "Society", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_16.json', mapName: "Mini Neon", author: "Bro-ye", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_17.json', mapName: "cosmic maud", author: "Bro-ye", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_18.json', mapName: "ABYSS DOOM HELL Maud {AI}", author: "Leonid_2004", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_19.json', mapName: "Maud hell version", author: "Leonid_2004", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_3.json', mapName: "Society (дроп, авто)", author: "san-fran", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_20.json', mapName: "level 1", author: "Bro-ye", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_21.json', mapName: "Механика Брофиста - 3 из 3", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_22.json', mapName: "Механика Брофиста - 2 из 3", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_23.json', mapName: "Механика Брофиста - 1 из 3", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_15.json', mapName: "Второй Большой Писюн", author: "Atom1c", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_16.json', mapName: "Большой Писюн", author: "Atom1c", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_17.json', mapName: "И всем привет сегодня мы розбе", author: "Atom1c", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_18.json', mapName: "test", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_19.json', mapName: "level 0", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_20.json', mapName: "poison lb (extreme)", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_21.json', mapName: "poison lb fixed (very hard)", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_24.json', mapName: "пж зайдите", author: "Miroslav99", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_25.json', mapName: "poison lb (hard)", author: "Bro-ye", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_26.json', mapName: "backrooms", author: "Bro-ye", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_22.json', mapName: "куплю меф описание профиля", author: "ThePikachu", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_23.json', mapName: "lb", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_24.json', mapName: "1111", author: "Bro-ye", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_25.json', mapName: "<.>", author: "Instasvalka", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_27.json', mapName: "[АРХИВ] Inert Steel", author: "xX_Speed_ninjA_Xx", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_28.json', mapName: "физика объектов", author: "ERROR464628543", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_29.json', mapName: "[АРХИВ] Worlds Hardest Map", author: "xX_Speed_ninjA_Xx", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_26.json', mapName: "СЕКРЕТ БРОФЕСТ РАСКРЫТ!", author: "TATAP", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_30.json', mapName: "анимация змейка", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_31.json', mapName: "Подъездная галерея", author: "byekqz05", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_27.json', mapName: "Люди без личной жизни \\/", author: "Komrayd", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_32.json', mapName: "Angelicide night vision", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_33.json', mapName: "Angelicide", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_34.json', mapName: "[АРХИВ] Light World", author: "xX_Speed_ninjA_Xx", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_35.json', mapName: "[АРХИВ] Edless {DEMO 2}", author: "xX_Speed_ninjA_Xx", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_36.json', mapName: "[АРХИВ] Edless {DEMO}", author: "xX_Speed_ninjA_Xx", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_37.json', mapName: "ВКЛЮЧИ ПЕРЕД КАТКОЙ В ДОТЕ💀", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_38.json', mapName: "uuuuu", author: "butcher23", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_39.json', mapName: "Roofs Pique", author: "zoroxxq", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_28.json', mapName: "AndriySB99", author: "ViNik", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_29.json', mapName: "ту комик", author: "ViNik", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_30.json', mapName: "hdhdhdh", author: "pseudo120", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_40.json', mapName: "future conc №1", author: "omod1desse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_31.json', mapName: "idk", author: "CiNoP", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_32.json', mapName: "Пожайлуста прочитай!", author: "Sarvar", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_33.json', mapName: "big rotatin' levers", author: "CiNoP", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_34.json', mapName: "TIPO AVTOBUS", author: "kto-to69", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_41.json', mapName: "kkkk", author: "pseudo120", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_42.json', mapName: "kkkk", author: "noneghfgjvb", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_43.json', mapName: "3 floors challenge", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_4.json', mapName: "aaaa", author: "stationiamplay", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_44.json', mapName: "sss", author: "butcher23", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_35.json', mapName: "gee", author: "johnsnow", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_45.json', mapName: "kkk", author: "touseef", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_36.json', mapName: "фор о8", author: "ViNik", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_46.json', mapName: "45°", author: "AltGamer", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_47.json', mapName: "huinya", author: "Love_Letter", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_37.json', mapName: "02-01-03-11", author: "LAND", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_38.json', mapName: "200", author: "sometime", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_39.json', mapName: "26 спавн ура", author: "omod1desse", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_40.json', mapName: "no way out", author: "Skorpion123", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_41.json', mapName: "оч важное да да", author: "DevL", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_48.json', mapName: "Hz", author: "AltGamer", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_49.json', mapName: "Three-levelParkour", author: "Betury", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_42.json', mapName: "Blood Divine Deadly Death EPIC", author: "NML", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_50.json', mapName: "Color Level", author: "AltGamer", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_51.json', mapName: "Classic Universe Part 11", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_52.json', mapName: "Classic Universe Part 10", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_53.json', mapName: "atleast 2 characters", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_54.json', mapName: "★ Super Mario Bros. ★", author: "propellion", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_55.json', mapName: "Classic Lvl1", author: "Mister_Stone", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_43.json', mapName: "Крепость Братства", author: "Mister_Stone", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_56.json', mapName: "labyrinth", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_57.json', mapName: "mini mAp 2", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_58.json', mapName: "Test1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_59.json', mapName: "BFD | Battle For Door", author: "Mister_Stone", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_60.json', mapName: "Obstacle Models", author: "Mister_Stone", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_44.json', mapName: "https://discord.gg/qsmQeSr7xm", author: "Mr.Orange", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_45.json', mapName: "https://discord.gg/qsmQeSr7xm", author: "FanerMage", mapType: 'sandbox', ver: 2, play: true },
  { file: 'hs_orig_5.json', mapName: "Кеша Милаха!!!", author: "SamuilKUKOLKA", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_61.json', mapName: "mini1000_7", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_62.json', mapName: "Map 5>>>>", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_46.json', mapName: "https://discord.gg/qsmQeSr7xm", author: "rist s", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_63.json', mapName: "map 4", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_64.json', mapName: "Parkour 3 как вам?", author: "dianasivacenko", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_65.json', mapName: "Parkour 2 (лень строить)", author: "dianasivacenko", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_66.json', mapName: "Classic Universe Part 9", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_67.json', mapName: "Art card(2)", author: "WolfStar", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_68.json', mapName: "Что с брофой?", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_47.json', mapName: "https://discord.gg/qsmQeSr7xm", author: "amnesiaa", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_69.json', mapName: "circle poison 1/10", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_70.json', mapName: "80% Purple Nightmare by asurea", author: "guest.001", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_71.json', mapName: "DELETED MAP BY ARIST", author: "guest.001", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_72.json', mapName: "ucckyctvo", author: "guest.001", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_73.json', mapName: "Classic Universe Part 8", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_74.json', mapName: "NEW MAP!", author: "SS_Sergey_SS", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_48.json', mapName: "...", author: "CyberLegendHackV3", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_75.json', mapName: "map3", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_76.json', mapName: "map2", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_77.json', mapName: "map1", author: "moruSYA", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_78.json', mapName: "Blue Crystal Adventure", author: "adafeiro", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_79.json', mapName: "1 level (Ylia_2016)", author: "dianasivacenko", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_49.json', mapName: "!ВАЖНАЯ ИНФА! (хотя не)", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_80.json', mapName: "Get up", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_50.json', mapName: "КАЗАК3❤:3🌼", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_51.json', mapName: "57TOxic_CaT84 ❤", author: "KA3AK3", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_81.json', mapName: "ЭТо тебе КАЗАК ответ на карту", author: "57TOxic_CaT84", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_52.json', mapName: "мего крутой едит татар крутой", author: "KA3AK3", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_82.json', mapName: "хих", author: "Artem111111", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_83.json', mapName: "no Presss", author: "Artem111111", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_53.json', mapName: "босс", author: "Artem111111", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_54.json', mapName: "10.10.2025 Днепр..", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'hs_orig_6.json', mapName: "Тут ппц", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'sb_orig_55.json', mapName: "sss", author: "testing", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_84.json', mapName: "20 seconds", author: "Skorpion123", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_7.json', mapName: "ТЕБЯ АТАКУЮТ НЕ ИГНОРЬ", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_85.json', mapName: "The Show Is Over", author: "BonusFiveBonuses", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_8.json', mapName: "Поиграеш со мной? (хых)", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'hs_orig_9.json', mapName: "Бро ред что с тобой? (edit)", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'hs_orig_10.json', mapName: "Бро ред что с тобой?", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'sb_orig_56.json', mapName: "Old Memories", author: "asd123123123123", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_86.json', mapName: "Oblivion", author: "BonusFiveBonuses", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_57.json', mapName: "death SMPO", author: "KA3AK3", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_87.json', mapName: "Jump Rope", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_11.json', mapName: "это кошмар...", author: "57TOxic_CaT84", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'sb_orig_58.json', mapName: "Опрос про меня (сори криво)", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_59.json', mapName: "успей", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_88.json', mapName: "hard паркур by Frenz_132", author: "Frenz-132", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_60.json', mapName: "Arsenal 2V", author: "Gamer_9.9.9", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_61.json', mapName: "Clone armies models", author: "Gamer_9.9.9", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_62.json', mapName: "dfgfdg", author: "Bogger", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_63.json', mapName: "np-p-", author: "omod1desse", mapType: 'sandbox', ver: 2, play: true },
  { file: 'hs_orig_12.json', mapName: "Test", author: "Gamer_9.9.9", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_89.json', mapName: "Squid Game - Jump Rope", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_64.json', mapName: "mega hard map by Toxic Cat", author: "57TOxic_CaT84", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_90.json', mapName: "Two Player Minimap by Sosnek", author: "Sosnek", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_91.json', mapName: "Brofist.io Museum", author: "guest.001", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_92.json', mapName: "Classic Universe Part 7", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_93.json', mapName: "Classic Universe Part 6", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_94.json', mapName: "map of tringles", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_95.json', mapName: "Mini Map (9) by arist", author: "notbroken", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_96.json', mapName: "New Game Model Triangle Rooms", author: "liberated", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_97.json', mapName: "So easy!", author: "Agonechek", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_98.json', mapName: "треугольник!!!!!!!!!!!!!!!!!!!", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_99.json', mapName: "Triangles. (New Update)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_100.json', mapName: "Game 5 hard.", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_101.json', mapName: "Game 5.", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_102.json', mapName: "simple blue map", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_103.json', mapName: "white map", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_65.json', mapName: "A regular card (part: 1)", author: "dianasivacenko", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_104.json', mapName: "Classic Universe Season 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_105.json', mapName: "Очень загадочное место... 3469", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_66.json', mapName: "Boat Harbor, 36", author: "xXFriskXx", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_106.json', mapName: "Compound (ultranerfed)", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_107.json', mapName: "Compound", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_108.json', mapName: "Classic Universe Part 3", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_109.json', mapName: "Classic Universe Part 2", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_110.json', mapName: "Classic Universe Part 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_111.json', mapName: "Minesweeper", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_112.json', mapName: "Nostalgia: Part 3 by MaTBeN", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_113.json', mapName: "Nostalgia: Part 2 by MaTBeN", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_114.json', mapName: "Nostalgia: Part 1 by MaTBeN", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_115.json', mapName: "Red Map", author: "King_Lemon", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_116.json', mapName: "XIII", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_117.json', mapName: "Blue and Orange", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_118.json', mapName: "Choose the right passage", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_119.json', mapName: "Ultra Blast", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_120.json', mapName: "Sscapes (layout)", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_121.json', mapName: "Sscapes", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_122.json', mapName: "Journey part 2 (forest)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_123.json', mapName: "Sewer Dropper", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_124.json', mapName: "Journey part 1 (city)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_125.json', mapName: "Bugs", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_126.json', mapName: "Mini Map 31", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_127.json', mapName: "blue map", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_128.json', mapName: "Warehouse of boxes", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_129.json', mapName: "Mini Map 30", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_130.json', mapName: "Crystal Forest by Architect", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_131.json', mapName: "Snow adventure", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_132.json', mapName: "ARBITER", author: "Ephia", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_133.json', mapName: "Mini Map 27.9", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_134.json', mapName: "Jumping on orbs", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_135.json', mapName: "Gray&Black", author: "King_Shadofrase", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_136.json', mapName: "Mini Map 29", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_137.json', mapName: "Mini Map 27.5", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_138.json', mapName: "Challenge", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_139.json', mapName: "Test", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_140.json', mapName: "My_Dream", author: "yT.b.Ka", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_141.json', mapName: "Citadel of dim dawn 2009", author: "Ephia", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_142.json', mapName: "Dream", author: "yT.b.Ka", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_143.json', mapName: "Mini Map 28", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_144.json', mapName: "лифт радужный исправление", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_145.json', mapName: "𝘎𝘳𝘢𝘺 𝘗𝘢𝘳𝘬𝘰𝘶𝘳", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_146.json', mapName: "TraVia", author: "yT.b.Ka", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_147.json', mapName: "лифт радужный", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_148.json', mapName: "Mini Map 27", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_149.json', mapName: "Yellow Dropper", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_150.json', mapName: "Purple Memory", author: "AsURa_69_lvl", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_151.json', mapName: "Purple Nightmare", author: "AsURa_69_lvl", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_152.json', mapName: "Memory game", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_153.json', mapName: "Mini Map 26", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_154.json', mapName: "Red_map", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_155.json', mapName: "Mini Maps - season 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_156.json', mapName: "Mini Map 25 (Season 1 finale)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_157.json', mapName: "белая карто [доделывание]", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_158.json', mapName: "белая карто", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_159.json', mapName: "Gray SHORT", author: "youngest", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_160.json', mapName: "Mini Map 24", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_161.json', mapName: "Red Map (1)", author: "youngest", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_162.json', mapName: "Mini Map 23", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_163.json', mapName: "Defauult Map 1", author: "youngest", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_164.json', mapName: "Help The Bro Red", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_165.json', mapName: "Don't touch the buttons", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_166.json', mapName: "синяя башня[почти легкая]", author: "POBHOPOBHOPOBHOPOBHOPOBHOPOBHO", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_167.json', mapName: "100 Мегабайт", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_168.json', mapName: "Mini Map 22", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_169.json', mapName: "Black&Gray Challenge", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_170.json', mapName: "Mini Map 21", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_171.json', mapName: "The paranormal cave", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_172.json', mapName: "Mini map (3) by Bro_Helper", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_173.json', mapName: "Pick a moment by MaTBeN", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_174.json', mapName: "The Lost World", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_175.json', mapName: "Mini Map 20 (part 2)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_176.json', mapName: "дом на колесах из breaking bad", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_177.json', mapName: "Three grey stages", author: "omod1desse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_178.json', mapName: "Easy or Hard", author: "King_Shadofrase", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_179.json', mapName: "Mini Map 20 (Part 1)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_180.json', mapName: "Mini Map 19", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_181.json', mapName: "Test 4", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_182.json', mapName: "прокатись", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_183.json', mapName: "A Bizzare Phantasm", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_184.json', mapName: "Peaceful", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_185.json', mapName: "Circular attack", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_186.json', mapName: "Purple Night", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_187.json', mapName: "Candy World", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_188.json', mapName: "The Purple Trap", author: "LAND", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_189.json', mapName: "найди выход", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_190.json', mapName: "Head Breaking", author: "Colyambus", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_191.json', mapName: "Extra test map 2784 (3)", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_192.json', mapName: "Mini Map 18", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_193.json', mapName: "Classic Parkour (1)", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_194.json', mapName: "Classic Parkour (2)", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_195.json', mapName: "RUN FOR YOUR LIFE", author: "Colyambus", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_196.json', mapName: "Rotator's Shot", author: "Colyambus", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_197.json', mapName: "where is my mind", author: "zxcataya", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_198.json', mapName: "The world of achievement", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_199.json', mapName: "Mini Map 16", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_200.json', mapName: "Classic Travel [COLLAB]", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_201.json', mapName: "Magenta Beam", author: "amnesiaa", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_202.json', mapName: "маленький паркур...", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_203.json', mapName: "Mini Map 17", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_204.json', mapName: "Test 2", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_205.json', mapName: ":)", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_206.json', mapName: "easy", author: "Artem546", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_207.json', mapName: "Mini Map 15", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_208.json', mapName: "my new map =)", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_209.json', mapName: "This Room...", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_210.json', mapName: "Mini Map 14", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_211.json', mapName: "Mini Map 13", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_212.json', mapName: "Mini Map 12", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_213.json', mapName: "Second Map", author: "AramPRO_2", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_214.json', mapName: "First map", author: "AramPRO_2", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_215.json', mapName: "Red Classic [2PA]", author: "notbroken", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_216.json', mapName: "Верните ф1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_217.json', mapName: "последняя карта авто левев", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_218.json', mapName: "приключения :)", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_219.json', mapName: "deadth run", author: "yallow43", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_220.json', mapName: "Orange World", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_221.json', mapName: "Find all the levers", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_222.json', mapName: "лифт 2", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_223.json', mapName: "мини легкий паркур :)", author: "0-0000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_224.json', mapName: "Map Of Hell", author: "Unnamed_DoSer", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_225.json', mapName: "Ultra Blast 50%", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_226.json', mapName: "The parkur", author: "35dega", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_227.json', mapName: "Run From Spikes Hard", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_228.json', mapName: "Run From Spikes", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_13.json', mapName: "obby 4", author: "HROHT", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'sb_orig_67.json', mapName: "obby 3", author: "HROHT", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_229.json', mapName: "obby 2", author: "HROHT", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_68.json', mapName: "obby", author: "HROHT", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_230.json', mapName: "idk what is this", author: "SS_Sergey_SS", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_231.json', mapName: "MY FIRST MAP", author: "SS_Sergey_SS", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_232.json', mapName: "run adventure", author: "yallow43", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_233.json', mapName: "Flying Islands", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_234.json', mapName: "Armature Mansions", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_235.json', mapName: "122", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_236.json', mapName: "The hidden path", author: "omod1desse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_237.json', mapName: "Fallen Demons - demo", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_238.json', mapName: "Prototipe", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_239.json', mapName: "Красивый текст", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_240.json', mapName: "Stereotipe Level", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_241.json', mapName: "Levels", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_242.json', mapName: "two Exits (не доделано)", author: "omod1desse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_243.json', mapName: "Башня Ада", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_244.json', mapName: "The cold pole", author: "Aee", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_245.json', mapName: "Башня Ада 1.0 !СЛОЖНО!", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_246.json', mapName: "Trial of Death", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_247.json', mapName: "Далёкие земли", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_248.json', mapName: "Cyan World", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_249.json', mapName: "The logical spike", author: "Aee", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_69.json', mapName: "Jupiter!(SB)", author: "Weak_Bot", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_250.json', mapName: "Jupiter!(2PA)", author: "Weak_Bot", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_14.json', mapName: "Jupiter!(REMAKE)", author: "Weak_Bot", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_251.json', mapName: "easy Pink", author: "omod1desse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_252.json', mapName: "NLS2 x256", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_253.json', mapName: "Counter", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_254.json', mapName: "Easy level by mRkish", author: "mRkish", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_255.json', mapName: "X position limit", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_256.json', mapName: "STEPAN", author: "limon4ik1423", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_257.json', mapName: "Catastrophic Problems", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_258.json', mapName: "Mastery Dodge...", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_70.json', mapName: "мир 1 (хз как это назвать)", author: "Julia2023", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_259.json', mapName: "Pixel World Map", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_260.json', mapName: "Base Zombies", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_261.json', mapName: "오징어 게임: 유리 다리", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_262.json', mapName: "Technical Challenge", author: "Gamer_9.9.9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_263.json', mapName: "Lucky", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_264.json', mapName: "I have an idea.", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_265.json', mapName: "B L O O D B A T H", author: "Iwan9106", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_266.json', mapName: "Solar System", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_267.json', mapName: "Bamboo", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_268.json', mapName: "Bullet Hurdles", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_269.json', mapName: "Rainbow Circle", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_270.json', mapName: "Идеальный МИР", author: "san-fran", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_271.json', mapName: "Revenge of 2025 Part 2", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_272.json', mapName: "World of Candy", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_273.json', mapName: "Hot air balloon", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_274.json', mapName: "Dangerous Game", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_275.json', mapName: "White Labyrinth", author: "aubito", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_276.json', mapName: "Mini Islands", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_277.json', mapName: "Toxic Night", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_278.json', mapName: "Revenge of 2025 Part 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_279.json', mapName: "Sky War", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_280.json', mapName: "coconut map:\\", author: "Amrocto", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_281.json', mapName: "Ultimate Universe", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_282.json', mapName: "Wasteland (Part 2) demo", author: "Skorpion123", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_283.json', mapName: "Map 1 Find the door", author: "AramPRO2016", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_284.json', mapName: "Adventure Normal World 1 - 1", author: "N0NST0P_64", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_71.json', mapName: "что это такое", author: "Lopitopi", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_72.json', mapName: "для взрослых.", author: "dianasivacenko", mapType: 'sandbox', ver: 2, play: true },
  { file: 'sb_orig_73.json', mapName: "топ 5 расслабляющих ванночек💖", author: "fsdfsfsdfsdf", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_285.json', mapName: "Ex.1", author: "N0NST0P_64", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_286.json', mapName: "GO", author: "BonusFiveBonuses", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_287.json', mapName: "Если бы бро уе сделал карту...", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_288.json', mapName: "Parts 2", author: "BonusFiveBonuses", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_289.json', mapName: "Parts", author: "BonusFiveBonuses", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_290.json', mapName: "Blue World", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_74.json', mapName: "Сандбокс by kacnuuckuu_moHcTp", author: "Kacnuuckuu_moHcTp", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_291.json', mapName: "World I", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_292.json', mapName: "Згорелый мир By Kacnuuckuu_moH", author: "Kacnuuckuu_moHcTp", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_293.json', mapName: "2018... Extreme Part 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_294.json', mapName: "2018...", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_75.json', mapName: "Sandbox [unfinished]", author: "Skorpion123", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_295.json', mapName: "Dungeons FULL V (2024, 2PA)", author: "pipapdkse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_296.json', mapName: "Room -1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_76.json', mapName: "Rabbit Hole", author: "xXFriskXx", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_297.json', mapName: "Tree Adventure Full Version", author: "pipapdkse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_77.json', mapName: "четырка демо", author: "Lopitopi", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_298.json', mapName: "Две струны От Lopitopi", author: "Lopitopi", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_299.json', mapName: "NM,", author: "Lopitopi", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_300.json', mapName: "1 серия интересных заданий.", author: "dianasivacenko", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_78.json', mapName: "Tank A-1068 выпуск-1983", author: "dianasivacenko", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_301.json', mapName: "parkour 1", author: "dianasivacenko", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_302.json', mapName: "Room 18", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_303.json', mapName: "Room 17", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_304.json', mapName: "Room 16", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_305.json', mapName: "Child Pornography", author: "LayerYT", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_306.json', mapName: "Мир за гранью (Demo Map)", author: "LayerYT", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_307.json', mapName: "Room 15", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_308.json', mapName: "Room 14", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_309.json', mapName: "BAD GUEST", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_310.json', mapName: "Room 13", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_311.json', mapName: "Room 12", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_312.json', mapName: "Room 11", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_313.json', mapName: "Room 10 BOSS", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_15.json', mapName: "Unfinished (UnCollusion, 2019)", author: "arch", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_314.json', mapName: "Danger Base (2018)", author: "Architect", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'hs_orig_16.json', mapName: "Chocolate Land (2018)", author: "Architect", mapType: 'hideAndSeek', ver: 2, play: true },
  { file: 'adv_orig_315.json', mapName: "Fun Adventure (2018)", author: "Architect", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_316.json', mapName: "First Map (Buffed)", author: "N-I-K", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_317.json', mapName: "Dead Poison (2018)", author: "N-I-K", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_318.json', mapName: "Rainbow Parkour (2018)", author: "N-I-K", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_319.json', mapName: "Room 9", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_320.json', mapName: "Room 8", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_321.json', mapName: "Room 7", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_322.json', mapName: "#1 AI generated", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_323.json', mapName: "Room 6", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_324.json', mapName: "Room 5", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_325.json', mapName: "Room 4", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_79.json', mapName: "PORTAL", author: "Rasp", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_326.json', mapName: "Room 3", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_327.json', mapName: "Room 2", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_328.json', mapName: "Room 1", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_329.json', mapName: "chall 5", author: "CiNoP", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_80.json', mapName: "сандбокс лаяут", author: "Cerega298", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_330.json', mapName: "test", author: "Cerega298", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_81.json', mapName: "IKEA (Level 1)", author: "LayerYT", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_331.json', mapName: "Jumper 1-2", author: "N0N_ST0P64", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_332.json', mapName: "Jumper 1-1", author: "N0N_ST0P64", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_333.json', mapName: "vexation game test (im back)", author: "useless043", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_334.json', mapName: "2PA Bunker Escape", author: "pipapdkse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_335.json', mapName: "2PA Office", author: "pipapdkse", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_336.json', mapName: "САМЫЙ СЛОЖНЫЙ ПРЫЖОК", author: "Ephia", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_82.json', mapName: "я хз чо зделала", author: "Julia2023", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_337.json', mapName: "ephiax karta", author: "Ephia", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_338.json', mapName: "фигня из всех фигней получилас", author: "lakiskis", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_83.json', mapName: "снимай стресс", author: "0ZivA2", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_339.json', mapName: "parkour Easy (SandBro)", author: "SandBro", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_340.json', mapName: "(ну так себе карта) 3.0", author: "SandBro", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_341.json', mapName: "разберайся сам (на рейд похуй)", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_342.json', mapName: "побег", author: "0ZivA2", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_343.json', mapName: "так близко.но так понятно", author: "0ZivA2", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_84.json', mapName: "две пушки(круг кидает)", author: "0ZivA2", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_344.json', mapName: "Карта IV", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_85.json', mapName: "Geting over it(by 0Ziva2)hard", author: "0ZivA2", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_345.json', mapName: "кубы,шары и порталы(2).", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_346.json', mapName: "кубы,шары и порталы.", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_347.json', mapName: "Карта II Hard", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_348.json', mapName: "parkour Easy (Ulya2024)", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_349.json', mapName: "Карта III", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_350.json', mapName: "Тест", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_351.json', mapName: "Карта I Hard", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_352.json', mapName: "RedHell", author: "Marip", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_353.json', mapName: "Карта II", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_354.json', mapName: "Карта I", author: "FanerMage", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_355.json', mapName: "(ну так себе карта) 3.0", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_86.json', mapName: "делай что хочешь (моя идея)", author: "Julia2023", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_356.json', mapName: "я прикалываюсь над хейтами)))", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_357.json', mapName: "уровень на 2", author: "chara_9", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_358.json', mapName: "CHALENGE 2", author: "XX_OLEGA_XX", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_359.json', mapName: "SPIDRANT", author: "XX_OLEGA_XX", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_360.json', mapName: "паркур 1.0 (фигня)", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_361.json', mapName: "Difficult jump down", author: "Art2000", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_362.json', mapName: "Glitch of The Hell", author: "CyberLegendHackV3", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_363.json', mapName: "хейтеры зайдите вопросы", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_364.json', mapName: "(ЗАХОДИ) (новое от меня)обнова", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_365.json', mapName: "(ЗАХОДИ) (новое от меня)", author: "Julia2023", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_366.json', mapName: "Secret World Map", author: "CyberLegendHackV3", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_367.json', mapName: "Troll Map", author: "CyberLegendHackV3", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_368.json', mapName: "1 cube", author: "Sh1096", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_369.json', mapName: "Medium (2024)", author: "1Az", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_370.json', mapName: "111", author: "1Az", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_371.json', mapName: "Layout", author: "1Az", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_372.json', mapName: "The ultimate parkour", author: "Sh1096", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_373.json', mapName: "(auto) level-2", author: "Sh1096", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_374.json', mapName: "experiment-1", author: "Sh1096", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_375.json', mapName: "(auto) level", author: "Sh1096", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_376.json', mapName: "Двойной тутроиал 3", author: "spu", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_377.json', mapName: "Simple Map 2", author: "Runner_Lord", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_378.json', mapName: "Simple Map By Runner_Lord", author: "Runner_Lord", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_87.json', mapName: "сандбокс версия 0.5 лето", author: "09vovan09", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_379.json', mapName: "First Map (2020) by 1Az", author: "1Az", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_380.json', mapName: "Nightmare Horror Maze", author: "CyberLegendHackV3", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_381.json', mapName: "CAT KITEEN", author: "kotik2178665", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_382.json', mapName: "Night City", author: "Marip", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_383.json', mapName: "Tidal wave (beta v0.2)", author: "useless043", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_384.json', mapName: "Tidal wave (beta v0.1)", author: "useless043", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'sb_orig_88.json', mapName: "рандомайзер", author: "09vovan09", mapType: 'sandbox', ver: 2, play: true },
  { file: 'adv_orig_385.json', mapName: "Laurence", author: "Marip", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
  { file: 'adv_orig_386.json', mapName: "dark rooms", author: "09vovan09", mapType: 'race', ver: 2, play: true, only: ['race', 'adventure'] },
];
function seedBuiltin() {
  let changed = false;
  /* встроенные карты — наш список целиком: записи прошлых версий (после массовой
     перезагрузки каталога имена/типы у карт сменились) выходим, чтобы у игроков
     в каталоге не оставались карты, которых больше нет. Свои карты игроков это
     не трогает: у них builtinFile нет. */
  for (let i = maps.length - 1; i >= 0; i--) {
    const m = maps[i];
    if (!m.builtinFile) continue;
    const b = BUILTIN.find(x => x.file === m.builtinFile &&
                                String(x.author).toLowerCase() === String(m.author || '').toLowerCase() &&
                                String(x.mapName).toLowerCase() === String(m.mapName || '').toLowerCase());
    if (!b) { maps.splice(i, 1); changed = true; }
  }
  for (const b of BUILTIN) {
    let data = null;
    try { data = fs.readFileSync(path.join(__dirname, 'builtinMaps', b.file), 'utf8'); JSON.parse(data); }
    catch (e) { data = null; }       // файла ещё нет (офлайн-сервер докачивает каталог с фона) — запись всё равно создаём
    // low() объявлена ниже, а load() зовётся раньше — сравниваем здесь же
    const lc = v => String(v || '').toLowerCase();
    const m = maps.find(x => lc(x.author) === lc(b.author) && lc(x.mapName) === lc(b.mapName));
    const kind = b.play ? { showcase: false, only: b.only } : { showcase: true };
    if (!m) {
      /* запись есть сразу даже без содержимого: /getMapData тогда отдаст маркер
         {"builtinFile":…}, и клиент возьмёт карту со статики (resolveBuiltinMapData
         в game.js) — иначе в первые секунды весь каталог «за пределами» первичной
         докачки отвечает «карты нет». Когда файл докатится (offlineServer.js
         дергает seed() повторно), mapData наполнится здесь же. */
      maps.push(Object.assign({ mapName: b.mapName, mapType: b.mapType, mapData: data || '', author: b.author,
                  date: Date.now(), created: Date.now(), rating: 0, votes: {}, boostLikes: 0, boostDislikes: 0,
                  inGameModes: [], builtinVer: b.ver, builtinFile: b.file }, kind));
      changed = true;
    } else if (m.builtinVer && m.builtinVer < b.ver) {
      Object.assign(m, { mapData: data || m.mapData || '', mapType: b.mapType, builtinVer: b.ver }, kind);
      changed = true;
    } else if (m.builtinVer && !m.mapData && data) {
      /* каталог мог быть сохранён без содержимого карт (в браузере builtin-файлы
         живут в памяти и докачиваются с фона — см. offlineServer.js): вернём mapData */
      m.mapData = data;
      changed = true;
    }
  }
  if (changed) save();
}
let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      atomicWriteFileSync(MAPS_FILE, JSON.stringify(maps, null, 2));
    } catch (e) { console.log('не смог сохранить maps.json:', e.message); }
  }, 300);
}
load();

const low = s => String(s || '').toLowerCase();

/* Случайная карта режима. Вынесено из обработчика /getRandomMap, потому
   что теперь её зовёт и server.js: в прятках карту комнаты выбирает
   СЕРВЕР и рассылает всем, иначе каждый клиент дёргал /getRandomMap сам
   и игроки одной комнаты оказывались на разных картах — чужой персонаж
   при этом честно приходил с правильными координатами, но падал на
   другую геометрию и выглядел «парящим в воздухе». */
// без указания режима — любая карта, иначе — карты владельца
// плюс те, что он добавил кнопкой «Добавить в игру» в Maps Browser
/* pred — необязательный отбор карт (отдельные режимы пряток берут только подходящие, см.
   hsMapOk в server.js); если под него не подошла ни одна, берём весь пул режима — комната
   без карты хуже, чем карта без укрытий. */
/* Встроенный уровень своего режима (m.only, см. BUILTIN) попадает только туда, где pred его
   принял: в другие комнаты — нет, даже когда больше брать нечего. */
/* Карты «Two Player Adventure» оригинала — платформеры со спавном и финишем,
   они же карты гонки (mapType 'race', only ['race','adventure'], см. BUILTIN).
   Комнате «adventure» нужен свой пул — alias на 'race': rawPool('adventure')
   находит те же карты, а сами комнаты пряток их не видят (mapType другой + only). */
const KIND_OF = { adventure: 'race' };
const onlyOf = m => [].concat(m.only || []);
// все карты в игре этого вида — до отбора по pred и по m.only (см. poolFor)
function rawPool(t) {
  const kind = KIND_OF[t] || t;
  return !t
    ? maps.filter(m => !m.showcase)
    : maps.filter(m => {
        // владелец мог вручную добавить карту в конкретный режим — даже витрину
        // (builtin-карта без содержимого — ещё не докатилась в офлайн-сервере, в пул не берём)
        if (Array.isArray(m.inGameModes) && (m.inGameModes.indexOf(t) !== -1 || m.inGameModes.indexOf(kind) !== -1)) return !m.builtinVer || !!m.mapData;
        // встроенный уровень (см. BUILTIN) — в пуле своего режима, даже если автор не владелец
        return !m.showcase && (isOwnerName(m.author) || !!m.builtinVer) && m.mapType === kind && (!m.builtinVer || !!m.mapData);
      });
}
/* t — вид карты или несколько видов сразу: комната отдельного режима сначала берёт свои карты
   (Map Editor → War и т.п.), а карты пряток — только если своих подходящих нет (см. hsPickMap в server.js). */
function poolFor(t, pred) {
  const kinds = Array.isArray(t) ? t : [t];
  if (kinds.length > 1) {
    const own = rawPool(kinds[0]).filter(m => {
      // встроенная карта с only — в пуле только тех комнат, чей вид в only (см. BUILTIN:
      // only ['race','adventure'] у карт Two Player Adventure — гонка и «Приключение»)
      if (m.only && onlyOf(m).indexOf(kinds[0]) === -1 && !(Array.isArray(m.inGameModes) && m.inGameModes.indexOf(kinds[0]) !== -1)) return false;
      try { return !pred || !!pred(m); } catch (e) { return false; }
    });
    if (own.length) return own;
  }
  const seen = new Set(), all = [];
  kinds.forEach(k => rawPool(k).forEach(m => { if (!seen.has(m)) { seen.add(m); all.push(m); } }));
  if (pred) {
    const ok = all.filter(m => { try { return !!pred(m); } catch (e) { return false; } });
    if (ok.length) return ok;
  }
  return all.filter(m => !m.only || onlyOf(m).some(k => kinds.indexOf(k) !== -1) ||
                         (Array.isArray(m.inGameModes) && kinds.some(k => m.inGameModes.indexOf(k) !== -1)));
}

/* До n разных карт режима для голосования за следующую карту в прятках
   (см. hsOpenVote в server.js). Текущую карту предлагаем только тогда,
   когда без неё выбирать не из чего. */
function candidatesFor(mapType, not, n, pred) {
  const pool = poolFor(mapType, pred).slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const x = pool[i]; pool[i] = pool[j]; pool[j] = x;
  }
  const others = pool.filter(m => m.mapName !== not);
  const pick = others.slice(0, n);
  if (pick.length < Math.min(n, pool.length)) pool.forEach(m => { if (pick.length < n && pick.indexOf(m) === -1) pick.push(m); });
  return pick;
}

function randomFor(mapType, not, pred) {
  const pool = poolFor(mapType, pred);
  if (!pool.length) return null;
  let m = pool[Math.floor(Math.random() * pool.length)];
  // не повторяем ту же карту подряд, если есть выбор
  if (pool.length > 1 && not) {
    let guard = 0;
    while (m.mapName === not && guard++ < 8)
      m = pool[Math.floor(Math.random() * pool.length)];
  }
  return m;
}

// сохраняем ссылку на accounts.js, переданную в register(), — она же нужна
// вне обработчиков запросов, в renameAuthor() ниже (тот же приём, что
// accountsRef в server.js)
let accRef = null;

/* Ключ избранного/папки карты — "автор::карта" в нижнем регистре (см.
   favKey выше). Он ссылается на карту по имени АВТОРА, а не по её ID,
   поэтому при переименовании автора ключи у ВСЕХ, кто уже добавил его
   карту в избранное или разложил по папкам, тихо отвязываются от неё.
   Трогаем только те ключи, что действительно указывают на переименованные
   карты — свои избранные карты других авторов не задеть. */
function remapFavKey(k, fromKey, toKey, mapNamesKey) {
  const i = String(k).indexOf('::');
  if (i === -1) return k;
  const a = k.slice(0, i), mn = k.slice(i + 2);
  return (a === fromKey && mapNamesKey.indexOf(mn) !== -1) ? (toKey + '::' + mn) : k;
}

/* Игрок сменил ник (см. /changeNickname в accounts.js и /renameUser в
   extras.js) — карты остаются при нём, а не превращаются в чужие. Раньше
   их не удаляло, но и не находило под новым именем: m.author так и
   оставался старым, и для игрока это выглядело как пропажа. Переносим
   и подпись карты, и авторство её же комментариев, и — раз уж читаем всю
   базу — ключи избранного/папок у ДРУГИХ игроков, которые ссылались на
   эти карты по старому имени автора. */
function renameAuthor(oldName, newName) {
  const fromKey = low(oldName), toKey = low(newName);
  if (!fromKey || !toKey || fromKey === toKey) return;
  const mapNamesKey = [];
  maps.forEach(m => {
    if (low(m.author) !== fromKey) return;
    m.author = newName;
    mapNamesKey.push(low(m.mapName));
    if (Array.isArray(m.comments))
      m.comments.forEach(c => { if (low(c.author) === fromKey) c.author = newName; });
  });
  if (!mapNamesKey.length) return;
  save();
  if (!accRef) return;
  const db = accRef.getDb();
  Object.values(db.users).forEach(u => {
    if (Array.isArray(u.favoriteMaps))
      u.favoriteMaps = u.favoriteMaps.map(k => remapFavKey(k, fromKey, toKey, mapNamesKey));
    if (u.mapFolderOf && typeof u.mapFolderOf === 'object') {
      const next = {};
      Object.keys(u.mapFolderOf).forEach(k => { next[remapFavKey(k, fromKey, toKey, mapNamesKey)] = u.mapFolderOf[k]; });
      u.mapFolderOf = next;
    }
  });
  accRef.save();
}

function register(app, getUser, acc, cleanText) {
  accRef = acc;
  /* Награды за карты, опубликованные до того, как журнал монет стал их
     записывать, — в «Today/This Week» задним числом (см. backfillCoins).
     Витрины (builtinMaps) не публиковались и награды не давали. */
  if (acc && typeof acc.backfillCoins === 'function') {
    acc.backfillCoins(maps.filter(m => !m.showcase && m.created).map(m => {
      const u = acc.getDb().users[acc.key(m.author)];
      return u ? { name: u.name, amount: REWARD, at: m.created } : null;
    }).filter(Boolean));
  }
  // ---------- публикация карты из редактора ----------
  app.post('/uploadMap', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });

    /* Бан Maps Browser (фото IMG_3216): пока действует — публиковать нельзя */
    const ban = mapBanOf(u);
    if (ban) return res.json({
      status: 'error', banned: true,
      message: 'You have been banned from Maps Browser for ' + ban.days +
               ' days for ' + ban.reason + '.'
    });

    const mapName = String(req.body.mapName || '').trim();
    const mapType = String(req.body.mapType || 'hideAndSeek');
    const mapData = String(req.body.mapData || '');
    const overwrite = String(req.body.mapOverwrite || '') === 'true';

    if (mapName.length < 2 || mapName.length > 30)
      return res.json({ status: 'error', message: 'Map name: 2 to 30 characters' });
    if (MODES.indexOf(mapType) === -1)
      return res.json({ status: 'error', message: 'Unknown map mode' });
    if (!mapData)
      return res.json({ status: 'error', message: 'Map is empty' });

    const list = objectsOf(mapData);
    // objectsOf молча возвращает [] на любой мусор/битый JSON — без этой
    // проверки такой mapData спокойно проходил все лимиты (0 не больше
    // 2000, 0 монет не больше 3) и приносил полную награду ни за что
    if (!list.length)
      return res.json({ status: 'error', message: 'Map is corrupted or empty' });

    // objectsOf проверяет только o.type — числовые поля (x/y/w/h) из
    // чужого JSON долетали бы как есть. Клиентский loadMap() их уже
    // клэмпит защитно, но это единственная настоящая граница доверия:
    // без неё гигантское w/h всё равно попадёт на диск и до клэмпа
    // долетит buildGrid() у ЛЮБОГО, кто откроет карту до обновления
    // клиента — проще отказать сразу на публикации
    // маршрут лифта (o.path, до 16 точек — см. LIFT_MAX_PTS в редакторе)
    // проверяем по тем же границам, что и позицию самого объекта
    const badPath = o => o.path !== undefined && (!Array.isArray(o.path) || o.path.length > 16 ||
      o.path.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) ||
        Math.abs(p[0]) > 100000 || Math.abs(p[1]) > 100000));
    const badGeom = list.some(o =>
      !isFinite(o.x) || !isFinite(o.y) || !isFinite(o.w) || !isFinite(o.h) ||
      Math.abs(o.x) > 100000 || Math.abs(o.y) > 100000 ||
      o.w < 1 || o.w > 10000 || o.h < 1 || o.h > 10000 || badPath(o)
    );
    if (badGeom)
      return res.json({ status: 'error', message: 'Map is corrupted: an object has an invalid position or size' });

    /* «Текстуры» (stamp с children) считаются вместе со своими фигурами —
       иначе пачкой маленьких текстур можно обойти лимит карты
       (см. flattenStamps в game.html: движок играет по развёрнутым объектам). */
    const effList = [];
    for (const o of list) {
      if (o && o.type === 'stamp' && Array.isArray(o.children)) { for (const ch of o.children) if (ch) effList.push(ch); }
      else effList.push(o);
    }
    const effCount = effList.length;
    if (effCount > OBJ_LIMIT)
      return res.json({
        status: 'error',
        message: 'The map has ' + effCount + ' objects. No more than ' + OBJ_LIMIT + ' allowed.'
      });

    // за новую карту платим монетами — иначе публиковали бы карту из
    // одного объекта ради награды. Владельцу порог не мешает: его карты
    // для показов, не для заработка.
    if (effCount < OBJ_MIN && !isOwnerName(u.name))
      return res.json({
        status: 'error',
        message: 'The map has ' + effCount + ' objects. At least ' + OBJ_MIN +
                 ' are required to publish.'
      });

    // текстом легче всего накрутить число объектов, не строя саму карту —
    // ограничиваем его долю, а не количество, чтобы большие карты могли
    // позволить себе больше подписей
    const textCount = effList.filter(o => o.type === 'text').length;
    if (textCount > 0 && textCount > Math.floor(effCount * TEXT_MAX_RATIO) && !isOwnerName(u.name))
      return res.json({
        status: 'error',
        message: textCount + ' of ' + effCount + ' objects are text — more than ' +
                 Math.round(TEXT_MAX_RATIO * 100) + '% of the map. Add more actual geometry.'
      });

    const coins = effList.filter(o => o.type === 'coin').length;
    // владельцу лимит монет не мешает: его карты для показов
    if (coins > COIN_LIMIT && !isOwnerName(u.name))
      return res.json({
        status: 'error',
        message: 'The map has ' + coins + ' coins. No more than ' + COIN_LIMIT +
                 ' allowed — remove the extra ones and try again.'
      });

    const bad = wrongForMode(list, mapType);
    if (bad.length)
      return res.json({
        status: 'error',
        message: 'These objects don\'t work in the «' + mapType + '» mode: ' +
                 bad.map(t => TOOL_RU[t] || t).join(', ') + '. Remove them from the map.'
      });

    const i = maps.findIndex(m => low(m.author) === low(u.name) && low(m.mapName) === low(mapName));

    // лимит считаем только для новых карт — обновлять свои можно свободно
    if (i === -1) {
      const used = publishedToday(u);
      if (used >= DAILY_LIMIT) {
        const mins = Math.ceil(publishWait(u) / 60000);
        const h = Math.floor(mins / 60), mn = mins % 60;
        return res.json({
          status: 'error',
          message: 'Daily limit of ' + DAILY_LIMIT + ' maps reached. You can publish the next one in '
                   + (h > 0 ? h + 'h ' + mn + 'm' : mn + 'm') + '.'
        });
      }
    }

    if (i !== -1) {
      if (!overwrite)
        return res.json({ status: 'exists', message: 'A map with this name already exists. Overwrite it?' });
      maps[i].mapData = mapData;
      maps[i].mapType = mapType;
      maps[i].date = Date.now();
      save();
      return res.json({ status: 'success', message: 'Map updated' });
    }

    maps.push({
      mapName, mapType, mapData,
      author: u.name, date: Date.now(), created: Date.now(),
      rating: 0, votes: {}, boostLikes: 0, boostDislikes: 0, inGameModes: []
    });
    save();

    // за новую карту начисляем монеты; при обновлении старой — нет,
    // иначе можно было бы перезаливать одну и ту же карту без конца
    let balance = u.coins || 0;
    if (acc && typeof acc.save === 'function') {
      u.coins = balance = balance + REWARD;
      countPublish(u);
      acc.save();
      if (typeof acc.logCoins === 'function') acc.logCoins(u.name, REWARD);
    }

    const left = DAILY_LIMIT - publishedToday(u);
    res.json({
      status: 'success',
      reward: REWARD,
      coins: balance,
      left: Math.max(0, left),
      limit: DAILY_LIMIT,
      message: 'Map published. +' + REWARD + ' coins  ·  left today: ' +
               Math.max(0, left) + ' of ' + DAILY_LIMIT
    });
  });

  /* Статус бана Maps Browser (фото IMG_3216): Maps Browser показывает
     по нему диалог «You have been banned from Maps Browser for 21 days
     for map spamming.» с кнопкой-признанием. */
  app.get('/maps/banStatus', (req, res) => {
    const ban = mapBanOf(getUser(req));
    res.json({ banned: !!ban, days: ban ? ban.days : 0, reason: ban ? ban.reason : '', until: ban ? ban.until : 0 });
  });

  app.get('/getUploadLimit', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ limit: DAILY_LIMIT, left: DAILY_LIMIT, reward: REWARD, guest: true });
    res.json({
      limit: DAILY_LIMIT, reward: REWARD, guest: false,
      left: Math.max(0, DAILY_LIMIT - publishedToday(u))
    });
  });

  // "author::mapName" в нижнем регистре — тот же составной ключ, которым
  // карта адресуется везде (у карт нет отдельного числового id)
  const favKey = (author, mapName) => low(author) + '::' + low(mapName);

  // ---------- список карт для Maps Browser ----------
  function list(req, res) {
    const me = getUser(req);
    const myFavs = me && Array.isArray(me.favoriteMaps) ? me.favoriteMaps : [];
    const mapType = String(req.query.mapType || '');
    const author = low(req.query.author || '');
    // поиск по названию карты (просят с 2020 года): подстрока без учёта регистра
    const mapName = low(String(req.query.name || '').slice(0, 60));
    const sortBy = String(req.query.sortBy || 'date');
    const favoritesOnly = req.query.favoritesOnly === '1';
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const per = 10;

    /* ---------- «Мои карты» с папками (идея с фото: вкладки папок) ----------
       mine=1 — только свои карты; folderId: '' — все мои, 'none' — без папки
       (вкладка Unsorted), иначе — конкретная папка. */
    const mine = req.query.mine === '1' && !!me;
    const folderId = String(req.query.folderId || '');
    const myFolders = mine && Array.isArray(me.mapFolders) ? me.mapFolders : [];
    const myFolderOf = (mine && me.mapFolderOf) || {};
    /* ---------- Турнирные карты (вкладка Tournament maps с фото) ---------- */
    const tView = req.query.tournament === '1';
    // владелец видит и скрытые, и неодобренные номинации; автор — свою скрытую
    const ownerView = !!(me && isOwnerName(me.name));

    let out = maps.slice();
    if (mapType === 'adventure')
      // «Two Player Adventure» — встроенные карты оригинала (mapType 'race', only 'adventure', см. BUILTIN)
      out = out.filter(m => m.mapType === 'race' && onlyOf(m).indexOf('adventure') !== -1);
    else if (mapType) out = out.filter(m => m.mapType === mapType);
    if (author) out = out.filter(m => low(m.author).indexOf(author) !== -1);
    if (mapName) out = out.filter(m => low(m.mapName).indexOf(mapName) !== -1);
    if (favoritesOnly) out = out.filter(m => myFavs.indexOf(favKey(m.author, m.mapName)) !== -1);
    const category = String(req.query.category || '');
    if (category) out = out.filter(m => m.category === category);
    if (mine) {
      out = out.filter(m => low(m.author) === low(me.name));
      if (folderId === 'none') out = out.filter(m => !myFolderOf[favKey(m.author, m.mapName)]);
      else if (folderId) out = out.filter(m => myFolderOf[favKey(m.author, m.mapName)] === folderId);
    }
    if (tView) out = out.filter(m => m.tournament === 'approved' ||
                                    (ownerView && m.tournament === 'pending'));
    /* Exclude (владелец): карта спрятана из общего каталога, но не удалена —
       владелец видит её с пометкой, автор — во вкладке «Мои карты». */
    out = out.filter(m => !m.excluded || ownerView ||
                          (me && low(m.author) === low(me.name)));
    /* «Вперемешку»: порядок задаёт seed клиента, чтобы страницы не повторяли друг друга */
    const seed = String(req.query.seed || '').slice(0, 20);
    const mix = m => { let h = 2166136261; const k = seed + '|' + low(m.author) + '|' + low(m.mapName);
      for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619) >>> 0; return h; };
    const promoted = m => (m.promotedUntil || 0) > Date.now();

    out.sort((a, b) => {
      if (sortBy === 'random') return mix(a) - mix(b);
      // продвинутые карты — первыми в списке «новые»
      if (sortBy === 'date' && promoted(a) !== promoted(b)) return promoted(a) ? -1 : 1;
      if (sortBy === 'popular') return ((b.plays || 0) - (a.plays || 0)) || (b.date - a.date);
      if (sortBy === 'hot') return (weekPlays(b) - weekPlays(a)) || (b.date - a.date);
      if (sortBy === 'rating') return (b.rating - a.rating) || (b.date - a.date);
      if (sortBy === 'dislikes') return (tally(b).dislikes - tally(a).dislikes) || (b.date - a.date);
      if (sortBy === 'oldest') return a.date - b.date;
      return b.date - a.date;
    });

    const pages = Math.max(1, Math.ceil(out.length / per));
    const curPage = Math.min(page, pages);
    const slice = out.slice((curPage - 1) * per, curPage * per).map(m => {
      const t = tally(m);
      return {
        mapName: m.mapName, rating: t.rating, likes: t.likes, dislikes: t.dislikes,
        author: m.author, date: m.date, mapType: m.mapType,
        myVote: me ? ((m.votes || {})[low(me.name)] || 0) : 0,
        myFavorite: myFavs.indexOf(favKey(m.author, m.mapName)) !== -1,
        inGameModes: Array.isArray(m.inGameModes) ? m.inGameModes : [],
        commentCount: Array.isArray(m.comments) ? m.comments.length : 0,
        rankTiers: m.rankTiers || null,
        myMedal: medalOf(m, me),
        plays: m.plays || 0,
        category: m.category || '',
        promoted: promoted(m),
        copyable: (function () { try { return !!JSON.parse(m.mapData).copyable; } catch (e) { return false; } })(),
        record: Array.isArray(m.records) && m.records[0] ? { name: m.records[0].name, ms: m.records[0].ms } : null,
        /* состояние для управления картами: папка, скрытие, турнир (идеи с фото) */
        excluded: !!m.excluded,
        tournament: m.tournament || '',
        folderId: me ? (me.mapFolderOf || {})[favKey(m.author, m.mapName)] || '' : ''
      };
    });

    res.json({ page: String(curPage) + '/' + pages,
               pages, count: out.length, maps: slice,
               /* папки отдаём вместе со списком: вкладка «Мои карты»
                  перерисовывается тем же запросом (см. mapsBrowser.html) */
               myFolders: myFolders });
  }
  app.get('/getMaps', list);
  app.get('/getMapsForList', list);

  // ---------- категория карты (ставит автор) ----------
  app.post('/setMapCategory', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = find(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    if (low(m.author) !== low(u.name) && !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Only the author can change this' });
    const c = String(req.body.category || '');
    if (c && CATEGORIES.indexOf(c) === -1) return res.json({ status: 'error', message: 'Unknown category' });
    if (c) m.category = c; else delete m.category;
    save();
    res.json({ status: 'success', category: m.category || '' });
  });

  // ---------- продвижение карты за монеты: сутки первой в «новых» ----------
  app.post('/promoteMap', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = find(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    if (low(m.author) !== low(u.name)) return res.json({ status: 'error', message: 'You can only promote your own maps' });
    if ((u.coins || 0) < PROMO_PRICE) return res.json({ status: 'error', message: 'You need ' + (PROMO_PRICE - (u.coins || 0)) + ' more coins' });
    u.coins -= PROMO_PRICE;
    m.promotedUntil = Math.max(Date.now(), m.promotedUntil || 0) + PROMO_MS;
    save();
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success', coins: u.coins, until: m.promotedUntil });
  });

  // ---------- подборка недели: 5 гоночных карт, за все — награда ----------
  function weekKey(t) {
    const d = new Date(t || Date.now()); const wd = (d.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - wd)).toISOString().slice(0, 10);
  }
  function weekPack() {
    const pool = rawPool('race').filter(m => !m.showcase)
      .sort((a, b) => low(a.author + a.mapName) < low(b.author + b.mapName) ? -1 : 1);
    const wk = weekKey(), out = [];
    let h = 0;
    for (let i = 0; i < wk.length; i++) h = (h * 31 + wk.charCodeAt(i)) >>> 0;
    while (pool.length && out.length < PACK_SIZE) {
      h = (Math.imul(h, 1103515245) + 12345) >>> 0;
      out.push(pool.splice(h % pool.length, 1)[0]);
    }
    return out;
  }
  function packState(u) {
    const list = weekPack().map(m => ({ author: m.author, mapName: m.mapName,
      done: !!(u && u.rcBest && u.rcBest[m.author + '|' + m.mapName] > 0) }));
    return { week: weekKey(), maps: list, reward: PACK_REWARD,
             claimed: !!(u && u.packWeek === weekKey()), signed: !!u };
  }
  app.get('/mapPack', (req, res) => res.json(packState(getUser(req))));
  app.post('/mapPack/claim', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const st = packState(u);
    if (st.claimed) return res.json({ status: 'error', message: 'Already claimed this week' });
    if (!st.maps.length || st.maps.some(x => !x.done)) return res.json({ status: 'error', message: 'Finish every map of the pack first' });
    u.packWeek = st.week;
    u.coins = (u.coins || 0) + PACK_REWARD;
    if (acc && typeof acc.save === 'function') acc.save();
    if (acc && typeof acc.logCoins === 'function') acc.logCoins(u.name, PACK_REWARD);
    res.json({ status: 'success', coins: u.coins, reward: PACK_REWARD });
  });

  // ---------- подписка на автора карт ----------
  app.get('/follow/state', (req, res) => {
    const u = getUser(req);
    res.json({ on: !!(u && Array.isArray(u.follows) && u.follows.some(n => low(n) === low(req.query.name))) });
  });
  app.post('/follow', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const name = String(req.body.name || '').trim().slice(0, 40);
    if (!name || low(name) === low(u.name)) return res.json({ status: 'error', message: 'Bad name' });
    if (!Array.isArray(u.follows)) u.follows = [];
    u.follows = u.follows.filter(n => low(n) !== low(name));
    const on = req.body.on === '1';
    if (on) { if (u.follows.length >= 200) return res.json({ status: 'error', message: 'Too many' }); u.follows.push(name); }
    if (!u.mapsSeenAt) u.mapsSeenAt = Date.now();
    acc.save();
    res.json({ status: 'success', on });
  });
  /* ---------- жалоба на карту (идея «report map»): владелец видит список в своей панели ---------- */
  app.post('/reportMap', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = find(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'No such map' });
    if (!Array.isArray(m.reports)) m.reports = [];
    if (m.reports.some(r => low(r.by) === low(u.name))) return res.json({ status: 'success', message: 'Already reported' });
    m.reports.push({ by: u.name, why: cleanText(req.body.why, 200) || '', at: Date.now() });
    if (m.reports.length > 50) m.reports = m.reports.slice(-50);
    save();
    res.json({ status: 'success', message: 'Thanks, the owner will look at it' });
  });
  app.get('/owner/mapReports', (req, res) => {
    if (!acc.isOwner(getUser(req))) return res.json([]);
    res.json(maps.filter(m => Array.isArray(m.reports) && m.reports.length)
      .map(m => ({ author: m.author, mapName: m.mapName, reports: m.reports })));
  });

  // ---------- рекорды карты и карта дня ----------
  app.get('/getMapRecords', (req, res) => {
    const m = find(req.query.author, req.query.mapName);
    res.json({ records: m && Array.isArray(m.records) ? m.records.map(r => ({ name: r.name, ms: r.ms })) : [], plays: m ? m.plays || 0 : 0 });
  });
  /* Рекорды одного игрока на все его карты (идея GreenMatter: «в профиле
     видеть статистику времени прохождения для каждой карты»): сканируем
     топ-10 каждой карты на упоминание ника — список в памяти, так что это
     дёшево. Отдаём по возрастанию времени (лучшие — сверху). */
  app.get('/getPlayerRecords', (req, res) => {
    const who = low(req.query.name);
    if (!who) return res.json({ list: [] });
    const list = [];
    for (const m of allMaps()) {
      if (!Array.isArray(m.records)) continue;
      const r = m.records.find(x => low(x.name) === who);
      if (r) list.push({ author: m.author, mapName: m.mapName, ms: r.ms, at: r.at || 0, place: m.records.indexOf(r) + 1 });
    }
    list.sort((a, b) => a.ms - b.ms);
    res.json({ list: list.slice(0, 50) });
  });
  app.get('/getDailyMap', (req, res) => {
    const m = dailyMap();
    const u = getUser(req);
    res.json(m ? { author: m.author, mapName: m.mapName, date: dayKey(), done: !!(u && u.dailyDone === dayKey()), streak: u ? u.dailyStreak || 0 : 0 } : null);
  });

  // ---------- «Daily map»: три коробки с вопросом (фото-идея IMG_3189) ----------
  // GET — сегодняшняя тройка и, если игрок уже выбирал, его коробка.
  // POST — выбор коробки: номер запоминается на сутки, коробка открывается.
  app.get('/getDailyTrio', (req, res) => {
    const u = getUser(req);
    const day = dayKey();
    const trio = dailyTrio().map(m => ({ author: m.author, mapName: m.mapName, mapType: m.mapType }));
    const pick = u && u.dailyTrioPick && u.dailyTrioPick.day === day ? u.dailyTrioPick.index : -1;
    res.json({ date: day, trio: trio, pick: pick, pickMap: (pick >= 0 && trio[pick]) ? trio[pick] : null });
  });
  app.post('/pickDailyTrio', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const day = dayKey();
    const trio = dailyTrio();
    const i = parseInt(req.body.index, 10);
    if (!(i >= 0 && i < Math.min(3, trio.length))) return res.json({ status: 'error', message: 'No such box' });
    u.dailyTrioPick = { day: day, index: i };
    if (acc && typeof acc.save === 'function') acc.save();
    const m = trio[i];
    res.json({ status: 'success', pick: i, map: m ? { author: m.author, mapName: m.mapName, mapType: m.mapType } : null });
  });

  // ---------- данные карты ----------
  app.get('/getMapData', (req, res) => {
    const m = maps.find(x => low(x.author) === low(req.query.author) &&
                             low(x.mapName) === low(req.query.mapName));
    /* карта ещё не докатилась в офлайн-сервер — отдаём маркер: клиент сам
       возьмёт файл со статики (builtinMaps/<файл>, см. resolveBuiltinMapData в game.js) */
    res.json(m ? (m.mapData || (m.builtinFile ? JSON.stringify({ builtinFile: m.builtinFile }) : '')) : '');
  });

  // ---------- случайная карта режима ----------
  app.get('/getRandomMap', (req, res) => {
    const m = randomFor(req.query.mapType, req.query.not);
    if (!m) return res.json(null);
    res.json({ mapName: m.mapName, author: m.author, mapType: m.mapType, mapData: m.mapData });
  });

  // ---------- оценка ----------
  app.post('/uploadVote', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = maps.find(x => low(x.author) === low(req.body.author) &&
                             low(x.mapName) === low(req.body.mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    if (low(m.author) === low(u.name))
      return res.json({ status: 'error', message: 'You can\'t vote on your own map' });
    // мусор в запросе не должен молча превращаться в дизлайк
    const raw = parseInt(req.body.vote, 10);
    if (!(raw === 1 || raw === -1))
      return res.json({ status: 'error', message: 'Unknown vote value' });
    const v = raw;
    m.votes = m.votes || {};
    /* Квест «оцени 10 карт» засчитываем только за ПЕРВУЮ оценку карты.
       Раньше засчитывалась любая смена мнения, а лайк/дизлайк на одной и
       той же карте меняются как угодно часто — весь квест закрывался
       десятью кликами по одной кнопке, не открыв ни одной карты. */
    const fresh = m.votes[low(u.name)] === undefined;
    // повторный клик по той же кнопке снимает оценку
    if (m.votes[low(u.name)] === v) delete m.votes[low(u.name)];
    else {
      m.votes[low(u.name)] = v;
      if (fresh) require('./quests.js').track(u.name, 'map_vote');
      // монета автору за первый лайк каждого игрока (не больше LIKE_COIN_DAY в сутки)
      if (v === 1 && !m.showcase && !(m.likeCoined || {})[low(u.name)] && acc && typeof acc.getDb === 'function') {
        m.likeCoined = m.likeCoined || {}; m.likeCoined[low(u.name)] = 1;
        const au = acc.getDb().users[acc.key(m.author)];
        if (au) {
          const d = dayKey();
          if (au.likeCoinDay !== d) { au.likeCoinDay = d; au.likeCoinN = 0; }
          if (au.likeCoinN < LIKE_COIN_DAY) {
            au.likeCoinN++; au.coins = (au.coins || 0) + 1;
            acc.save(); if (typeof acc.logCoins === 'function') acc.logCoins(au.name, 1);
          }
        }
      }
    }
    const t = retally(m);
    save();
    res.json({ status: 'success', rating: t.rating, likes: t.likes, dislikes: t.dislikes,
               myVote: m.votes[low(u.name)] || 0 });
  });

  // ---------- кто лайкнул карту (#1311) ----------
  app.get('/map/likes', (req, res) => {
    const m = maps.find(x => low(x.author) === low(req.query.author) &&
                             low(x.mapName) === low(req.query.mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const votes = m.votes || {};
    const likedBy = Object.keys(votes).filter(k => votes[k] > 0).slice(0, 100);
    const dislikedBy = Object.keys(votes).filter(k => votes[k] < 0).slice(0, 100);
    res.json({ status: 'success', likedBy, dislikedBy, likes: likedBy.length, dislikes: dislikedBy.length });
  });

  // ---------- комментарии под картой ----------
  const COMMENT_MAX = 300;
  const COMMENT_COOLDOWN_MS = 8000;   // не чаще раза в 8 секунд с одного аккаунта
  const COMMENTS_PER_MAP_CAP = 200;   // старые обрезаем, чтобы maps.json не пух
  const lastCommentAt = {};           // login (lower-case) -> timestamp, только в памяти

  function findMap(author, mapName) {
    return maps.find(x => low(x.author) === low(author) && low(x.mapName) === low(mapName));
  }
  function canModerateComment(u, m, c) {
    return low(u.name) === low(c.author) || low(u.name) === low(m.author) || isOwnerName(u.name);
  }

  app.get('/getMapComments', (req, res) => {
    const m = findMap(req.query.author, req.query.mapName);
    if (!m) return res.json({ comments: [] });
    const u = getUser(req);
    const list = (m.comments || []).map(c => ({
      id: c.id, author: c.author, text: c.text, date: c.date,
      canDelete: !!u && canModerateComment(u, m, c)
    }));
    res.json({ comments: list });
  });

  app.post('/addMapComment', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = findMap(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const text = cleanText(req.body.text, COMMENT_MAX).trim();
    if (!text) return res.json({ status: 'error', message: 'Comment is empty' });
    const key = low(u.name);
    const now = Date.now();
    if (lastCommentAt[key] && now - lastCommentAt[key] < COMMENT_COOLDOWN_MS)
      return res.json({ status: 'error', message: 'Slow down a bit before commenting again' });
    lastCommentAt[key] = now;
    if (!Array.isArray(m.comments)) m.comments = [];
    const comment = { id: now + '_' + Math.random().toString(36).slice(2, 8), author: u.name, text, date: now };
    m.comments.push(comment);
    if (m.comments.length > COMMENTS_PER_MAP_CAP) m.comments.splice(0, m.comments.length - COMMENTS_PER_MAP_CAP);
    save();
    res.json({ status: 'success', comment: { id: comment.id, author: comment.author, text: comment.text, date: comment.date, canDelete: true } });
  });

  app.post('/deleteMapComment', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = findMap(req.body.author, req.body.mapName);
    if (!m || !Array.isArray(m.comments)) return res.json({ status: 'error', message: 'Not found' });
    const i = m.comments.findIndex(c => c.id === req.body.id);
    if (i === -1) return res.json({ status: 'error', message: 'Not found' });
    if (!canModerateComment(u, m, m.comments[i])) return res.json({ status: 'error', message: 'Not allowed' });
    m.comments.splice(i, 1);
    save();
    res.json({ status: 'success' });
  });

  /* Избранное — личный список игрока, а не свойство карты (в отличие от
     оценок): держим его на аккаунте (u.favoriteMaps), как friends/incoming/
     outgoing в accounts.js, а не на самой карте — так «мои избранные»
     не требует сканировать все карты в поиске своего имени. */
  app.post('/mapFavorite', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = maps.find(x => low(x.author) === low(req.body.author) &&
                             low(x.mapName) === low(req.body.mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const key = favKey(m.author, m.mapName);
    u.favoriteMaps = Array.isArray(u.favoriteMaps) ? u.favoriteMaps : [];
    const i = u.favoriteMaps.indexOf(key);
    if (i !== -1) u.favoriteMaps.splice(i, 1);
    else u.favoriteMaps.push(key);
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success', myFavorite: i === -1 });
  });

  /* Папки для своих карт — только у автора, живут на его же аккаунте,
     тем же приёмом, что и избранное: u.mapFolders — список {id,name,color},
     u.mapFolderOf — favKey карты -> id папки. Смотреть чужие папки
     (вкладка «Карты» в профиле) может кто угодно, редактировать — только
     сам владелец профиля (через getUser(req), не через ?name=). */
  const HEX_COLOR = /^#[0-9a-f]{6}$/i;
  function findAccount(name) {
    if (!acc || typeof acc.getDb !== 'function' || typeof acc.key !== 'function') return null;
    return acc.getDb().users[acc.key(name)] || null;
  }

  app.get('/mapFolders', (req, res) => {
    const u = findAccount(req.query.name);
    const folders = (u && Array.isArray(u.mapFolders)) ? u.mapFolders : [];
    const of = (u && u.mapFolderOf) || {};
    res.json({ folders, mapFolderOf: of });
  });

  app.post('/mapFolders/create', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const name = String(req.body.name || '').trim().slice(0, 30);
    if (!name) return res.json({ status: 'error', message: 'Name required' });
    const color = HEX_COLOR.test(req.body.color) ? req.body.color : '#000000';
    u.mapFolders = Array.isArray(u.mapFolders) ? u.mapFolders : [];
    if (u.mapFolders.length >= 30) return res.json({ status: 'error', message: 'Too many folders' });
    const id = String(u.mapFolders.reduce((mx, f) => Math.max(mx, parseInt(f.id, 10) || 0), 0) + 1);
    const folder = { id, name, color };
    u.mapFolders.push(folder);
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success', folder });
  });

  app.post('/mapFolders/edit', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const id = String(req.body.id || '');
    const f = (Array.isArray(u.mapFolders) ? u.mapFolders : []).find(x => x.id === id);
    if (!f) return res.json({ status: 'error', message: 'Folder not found' });
    if (req.body.name !== undefined) {
      const name = String(req.body.name || '').trim().slice(0, 30);
      if (!name) return res.json({ status: 'error', message: 'Name required' });
      f.name = name;
    }
    if (req.body.color !== undefined) {
      if (!HEX_COLOR.test(req.body.color)) return res.json({ status: 'error', message: 'Bad color' });
      f.color = req.body.color;
    }
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success', folder: f });
  });

  app.post('/mapFolders/delete', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const id = String(req.body.id || '');
    u.mapFolders = (Array.isArray(u.mapFolders) ? u.mapFolders : []).filter(f => f.id !== id);
    // карты из удалённой папки не трогаем — становятся «без папки»
    const of = u.mapFolderOf || {};
    Object.keys(of).forEach(k => { if (of[k] === id) delete of[k]; });
    u.mapFolderOf = of;
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success' });
  });

  // пустой/отсутствующий folderId — убрать карту из любой папки
  app.post('/mapFolders/assign', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = maps.find(x => low(x.author) === low(u.name) && low(x.mapName) === low(req.body.mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const key = favKey(m.author, m.mapName);
    const folderId = String(req.body.folderId || '');
    u.mapFolderOf = u.mapFolderOf || {};
    if (folderId) {
      const exists = (Array.isArray(u.mapFolders) ? u.mapFolders : []).some(f => f.id === folderId);
      if (!exists) return res.json({ status: 'error', message: 'Folder not found' });
      u.mapFolderOf[key] = folderId;
    } else {
      delete u.mapFolderOf[key];
    }
    if (acc && typeof acc.save === 'function') acc.save();
    res.json({ status: 'success' });
  });

  // ---------- Exclude (идея с фото: кнопка Exclude рядом с Remove) ----------
  /* Владелец прячет карту из общего каталога, НЕ удаляя её: автор видит свою
     карту с пометкой «Hidden» и может исправить и перезалить, а владелец в
     любой момент вернуть её кнопкой Restore. */
  app.post('/maps/exclude', (req, res) => {
    const u = getUser(req);
    if (!u || !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Not available' });
    const m = find(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const on = req.body.on === '1' || req.body.on === 'true';
    if (on) m.excluded = true; else delete m.excluded;
    save();
    res.json({ status: 'success', excluded: !!m.excluded });
  });

  // ---------- Турнирные карты (вкладка «Tournament maps» с галочкой и крестиком, с фото) ----------
  /* Игрок номинирует СВОЮ карту: она попадает в очередь на рассмотрение
     (tournament: 'pending'). Владелец в Maps Browser на вкладке Tournament
     видит очередь и решает: галочка — одобрить (карта получает трофей и видна
     всем во вкладке Tournament), крестик — отклонить (метка снимается). */
  app.post('/maps/tournament/nominate', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = find(u.name, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    if (m.tournament) return res.json({ status: 'success', tournament: m.tournament });
    m.tournament = 'pending';
    save();
    res.json({ status: 'success', tournament: 'pending' });
  });

  // автор снимает свою ещё не одобренную номинацию
  app.post('/maps/tournament/withdraw', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const m = find(u.name, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    if (m.tournament === 'approved')
      return res.json({ status: 'error', message: 'Approved by the owner — ask them to remove it' });
    delete m.tournament;
    save();
    res.json({ status: 'success' });
  });

  // решение владельца: ok=1 — одобрить, иначе — отклонить/убрать из турнира
  app.post('/maps/tournament/review', (req, res) => {
    const u = getUser(req);
    if (!u || !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Not available' });
    const m = find(req.body.author, req.body.mapName);
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    const ok = req.body.ok === '1' || req.body.ok === 'true';
    if (ok) m.tournament = 'approved'; else delete m.tournament;
    save();
    res.json({ status: 'success', tournament: m.tournament || '' });
  });

  // ---------- удаление ----------
  function remove(author, mapName) {
    const i = maps.findIndex(x => low(x.author) === low(author) && low(x.mapName) === low(mapName));
    if (i === -1) return false;
    maps.splice(i, 1);
    save();
    return true;
  }
  // свою карту удаляет автор (вкладка «Карты» в профиле),
  // чужую — только владелец сайта
  function canDelete(u, author) {
    if (!u) return false;
    if (low(u.name) === low(author)) return true;
    return isOwnerName(u.name);
  }

  app.post('/removeMap', (req, res) => {
    const u = getUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const author = String(req.body.author || u.name);
    if (!canDelete(u, author))
      return res.json({ status: 'error', message: 'You can only delete your own maps' });
    res.json({ status: remove(author, req.body.mapName) ? 'success' : 'error' });
  });

  app.post('/map/disable', (req, res) => {
    const u = getUser(req);
    if (!canDelete(u, req.body.author_name))
      return res.json({ status: 'error', message: 'You can only delete your own maps' });
    res.json({ status: remove(req.body.author_name, req.body.map_name) ? 'success' : 'error' });
  });

  // отдельный вход для владельца: удалить любую карту из Maps Browser
  app.post('/owner/removeMap', (req, res) => {
    const u = getUser(req);
    if (!u || !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Not available' });
    const author = String(req.body.author || '').trim();
    const mapName = String(req.body.mapName || '').trim();
    if (!remove(author, mapName))
      return res.json({ status: 'error', message: 'Map not found' });
    res.json({ status: 'success', message: '«' + mapName + '» deleted' });
  });

  // текущие пороги карты — подгрузить форму в owner.js перед правкой
  app.get('/owner/getMapRankTiers', (req, res) => {
    const u = getUser(req);
    if (!u || !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Not available' });
    const m = maps.find(x => low(x.author) === low(req.query.author) && low(x.mapName) === low(req.query.mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });
    res.json({ status: 'success', mapType: m.mapType, rankTiers: m.rankTiers || null });
  });

  /* Медали за время на карте (см. ranks.js — это добавка к общей формуле
     ранга, не отдельный ранг). Задаёт ТОЛЬКО владелец сайта, своей
     панелью в Maps Browser (см. owner.js): лестница порогов "буква ->
     время в мс", своя для Race (finishMs) и своя для каждой роли в
     Hide and Seek (hider — дольше лучше, seeker — быстрее лучше). Пустой
     объект/null тиров для режима карты снимает медали с этой карты. */
  app.post('/owner/setMapRankTiers', (req, res) => {
    const u = getUser(req);
    if (!u || !isOwnerName(u.name))
      return res.json({ status: 'error', message: 'Not available' });
    const author = String(req.body.author || '').trim();
    const mapName = String(req.body.mapName || '').trim();
    const m = maps.find(x => low(x.author) === low(author) && low(x.mapName) === low(mapName));
    if (!m) return res.json({ status: 'error', message: 'Map not found' });

    let raw;
    try { raw = JSON.parse(String(req.body.tiers || 'null')); }
    catch (e) { return res.json({ status: 'error', message: 'Bad tiers JSON' }); }
    const parsed = parseRankTiers(raw, m.mapType);
    if (parsed === false)
      return res.json({ status: 'error', message: 'Bad tiers: use rank letters S/A+/A/B+/B/C+/C and times in seconds' });

    m.rankTiers = parsed;   // null — медали с карты снова сняты
    save();
    res.json({ status: 'success', rankTiers: m.rankTiers });
  });

  // ---------- карты игрока (вкладка Maps в профиле) ----------
  app.get('/userMaps', (req, res) => {
    const mine = maps.filter(m => low(m.author) === low(req.query.name));
    const owner = findAccount(req.query.name);
    const folderOf = (owner && owner.mapFolderOf) || {};
    res.json({ count: mine.length, maps: mine.map(m => {
      const t = tally(m);
      return { mapName: m.mapName, mapType: m.mapType, rating: t.rating,
               likes: t.likes, dislikes: t.dislikes, date: m.date, inGame: !!m.inGame,
               folderId: folderOf[favKey(m.author, m.mapName)] || '' };
    }) });
  });
}

// ---------- доступ для инструментов владельца ----------
/* ---------- счётчик игр, рекорды и карта дня (идеи игроков) ----------
   plays — сколько раундов сыграно на карте всего; playDays — по дням за последние 2 недели
   (для сортировки «Горячие»); records — 10 лучших времён гонки, по одному на игрока. */
const dayKey = t => new Date(t || Date.now()).toISOString().slice(0, 10);
function countPlay(author, mapName) {
  const m = find(author, mapName);
  if (!m) return;
  m.plays = (m.plays || 0) + 1;
  const d = dayKey();
  if (!m.playDays || typeof m.playDays !== 'object') m.playDays = {};
  m.playDays[d] = (m.playDays[d] || 0) + 1;
  const keep = dayKey(Date.now() - 14 * 864e5);
  Object.keys(m.playDays).forEach(k => { if (k < keep) delete m.playDays[k]; });
  save();
}
function weekPlays(m) {
  if (!m.playDays) return 0;
  const from = dayKey(Date.now() - 7 * 864e5);
  let n = 0;
  Object.keys(m.playDays).forEach(k => { if (k >= from) n += m.playDays[k] || 0; });
  return n;
}
/* Адаптивная сложность гонки (идея игроков): сколько стартовало и дошло до финиша на карте —
   по этой доле подбираем следующую карту полегче или посложнее (см. raceStartLobby). */
function raceStat(author, mapName, starts, fins) {
  const m = find(author, mapName);
  if (!m || !(starts > 0)) return;
  m.raceStarts = (m.raceStarts || 0) + starts;
  m.raceFins = (m.raceFins || 0) + Math.min(starts, fins || 0);
  save();
}
function finishRate(m) { return m && m.raceStarts >= 3 ? (m.raceFins || 0) / m.raceStarts : null; }
function addRecord(author, mapName, name, ms) {
  const m = find(author, mapName);
  if (!m || !(ms > 0) || !name) return null;
  const list = Array.isArray(m.records) ? m.records : [];
  const i = list.findIndex(r => low(r.name) === low(name));
  if (i !== -1 && list[i].ms <= ms) return null;
  if (i !== -1) list.splice(i, 1);
  list.push({ name: String(name), ms: Math.round(ms), at: Date.now() });
  list.sort((a, b) => a.ms - b.ms);
  m.records = list.slice(0, 10);
  save();
  const place = m.records.findIndex(r => low(r.name) === low(name));
  return place === -1 ? null : place + 1;
}
/* Карта дня — одна гоночная карта на сутки для всех: из карт гонки в игре, по дате. Играется
   в своей комнате race:daily (см. raceStartLobby в server.js); первый финиш за день — бонус. */
function dailyMap(t) {
  const pool = rawPool('race').filter(m => !m.showcase).sort((a, b) => low(a.author + a.mapName) < low(b.author + b.mapName) ? -1 : 1);
  if (!pool.length) return null;
  const d = dayKey(t);
  let h = 0;
  for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) >>> 0;
  return pool[h % pool.length];
}
function find(author, mapName) {
  return maps.find(x => low(x.author) === low(author) && low(x.mapName) === low(mapName));
}
/* Тройка «Daily map» (фото-идея IMG_3189: три коробки «?» и кнопка
   «Take your pick!»): три РАЗНЫЕ карты на сутки, одинаковые для всех.
   Выбор детерминированный, по дате, — как у карты дня выше, поэтому
   игроки в песочнице и на сервере видят одну и ту же тройку. */
function dailyTrio(t) {
  const pool = maps.filter(m => !m.showcase && (m.mapType === 'race' || m.mapType === 'hideAndSeek'))
    .sort((a, b) => (low(a.author + a.mapName) < low(b.author + b.mapName) ? -1 : 1));
  if (pool.length < 3) return [];
  const s = dayKey(t);
  const used = {};
  const out = [];
  for (let i = 0; i < 3; i++) {
    let h = 7;
    const seed = s + '#' + i;
    for (let j = 0; j < seed.length; j++) h = (h * 31 + seed.charCodeAt(j)) >>> 0;
    let idx = h % pool.length, tries = 0;
    while (used[idx] && tries < pool.length) { idx = (idx + 1) % pool.length; tries++; }
    used[idx] = 1;
    out.push(pool[idx]);
  }
  return out;
}
// копия списка карт — для ranks.js (см. build(): только оттуда и собираются
// rankTiers всех карт сразу, по одному циклу на пересчёт, а не по карте)
function allMaps() {
  return maps.slice();
}
/* Владелец задаёт ИТОГОВОЕ число лайков и дизлайков, а не прибавку.
   Считаем, сколько живых голосов уже есть, и подгоняем поправку так,
   чтобы на карточке вышло ровно запрошенное. Новые голоса игроков
   после этого продолжают учитываться поверх. */
function setBoost(author, mapName, likes, dislikes) {
  const m = find(author, mapName);
  if (!m) return null;

  const votes = Object.values(m.votes || {});
  const realUp = votes.filter(v => v > 0).length;
  const realDown = votes.filter(v => v < 0).length;

  if (likes !== null && likes !== undefined && likes !== '')
    m.boostLikes = Math.max(0, parseInt(likes) || 0) - realUp;
  if (dislikes !== null && dislikes !== undefined && dislikes !== '')
    m.boostDislikes = Math.max(0, parseInt(dislikes) || 0) - realDown;

  const t = retally(m);
  save();
  return t;
}
// добавить/убрать карту в конкретном игровом режиме
function setInGame(author, mapName, mode, on) {
  const m = find(author, mapName);
  if (!m) return null;
  if (MODES.indexOf(mode) === -1) return { bad: true };

  m.inGameModes = Array.isArray(m.inGameModes) ? m.inGameModes : [];
  const i = m.inGameModes.indexOf(mode);
  if (on && i === -1) m.inGameModes.push(mode);
  if (!on && i !== -1) m.inGameModes.splice(i, 1);
  save();
  return {
    modes: m.inGameModes.slice(), mode, on: !!on,
    mapName: m.mapName, author: m.author, mapType: m.mapType
  };
}
function inGameList() {
  return maps.filter(m => Array.isArray(m.inGameModes) && m.inGameModes.length)
             .map(m => ({ mapName: m.mapName, author: m.author,
                          mapType: m.mapType, modes: m.inGameModes.slice() }));
}

/* Карты друзей, опубликованные после того, как игрок в последний раз
   открывал Maps Browser (см. notifications.js). Метка времени лежит на
   аккаунте, а не список «прочитанных карт»: карты только добавляются,
   поэтому одного числа хватает, и оно не растёт с ростом каталога. */
function newFromFriends(user) {
  const out = { count: 0, authors: [], newest: 0 };
  const follows = user && Array.isArray(user.follows) ? user.follows : [];
  if (!user || ((!Array.isArray(user.friends) || !user.friends.length) && !follows.length)) return out;
  const since = Number(user.mapsSeenAt) || 0;
  // ни разу не открывал Maps Browser — не заваливаем его всем каталогом
  if (!since) return out;
  // друзья и авторы, на которых подписан (см. /follow) — новые карты обоих приходят в шапку
  const friends = new Set((Array.isArray(user.friends) ? user.friends : []).map(low).concat(follows.map(low)));
  for (const m of maps) {
    if (!(m.date > since) || !friends.has(low(m.author))) continue;
    out.count++;
    if (out.authors.indexOf(m.author) === -1) out.authors.push(m.author);
    if (m.date > out.newest) out.newest = m.date;
  }
  return out;
}

module.exports = { raceStat, finishRate, CATEGORIES, PROMO_PRICE, countPlay, addRecord, dailyMap, dailyTrio, dayKey, register, reload: load, seed: seedBuiltin, MODES, FAMILY, familyOf, COIN_LIMIT, OBJ_LIMIT, OBJ_MIN, TEXT_MAX_RATIO, REWARD, TOOL_MODES, find, allMaps, setBoost, setInGame, inGameList, tally, newFromFriends, randomFor, candidatesFor, renameAuthor };
