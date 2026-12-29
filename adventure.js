'use strict';
/* ================== ПРИКЛЮЧЕНИЕ (Two Player Adventure) ==================
   Как в оригинальном brofist.io (twoPlayer): кооп-паззл-платформер. Комната
   играет одну карту сообщества (только:'adventure', см. maps.js — настоящие
   карты brofist.io, скачанные и конвертированные scripts/fetch_orig_maps.py):
   кнопки держат ворота открытыми (стоять вместе — классическая помощь друг
   другу), рычаги включают платформы, яд убивает и возвращает на чекпоинт,
   Ctrl (3 секунды) делает призраком — летай сквозь всё, в счёт выхода не
   идёт. Выход — «ворота» (exit gate): победа, когда все НЕ-призраки в
   комнате в них стоят (клиент шлёт advFinish, сервер проверяет позиции).
   Время раунда — roundTime самой карты (у классики 150 секунд).

   Награда за победу: монеты сложности (Easy +1 / Normal +3 / Hard +5) плюс
   собранные монеты (на картах-оригиналах монет нет — там 0, движок умеет).
   Карты обычные платформенные: parseMap/fromObjects возвращают мету «ран»
   (нужен финиш, монеты считаются по объектам). Старые PvE-карты (Башня/
   Оборона) больше не играются: их меты parseMap больше не узнаёт. */

const VARIANTS = ['adventure'];
function isAdv(v) { return VARIANTS.indexOf(v) !== -1; }
/* Сложность (фото IMG_3208 «Two Player Adventure»): Easy зелёный +1 монета,
   Normal оранжевый +3, Hard красный +5 — платится каждому, кто дошёл до конца
   раунда в комнате-победителе, плюс собранные монеты карты. */
const DIFFS = {
  easy:   { coins: 1 },
  normal: { coins: 3 },
  hard:   { coins: 5 }
};
const diffOf = a => DIFFS[a && (a.diff || a.advDiff)] || DIFFS.normal;

const fin = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d;
/* Мета «ран» из описания adv (не обязательно) — обычные карты без описания
   тоже годятся: считаем монеты по объектам карты (тип coin). */
function parseMap(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.kind !== 'run') return null;
  return { kind: 'run', coins: fin(raw.coins, 0, 500, 0) };
}
/* Для приключения годится не любая карта, а платформенная: с финишем
   (чекпоинты, яд и монеты движок умеет сам). Без финиша совместный ран
   никогда бы не кончился победой. Монеты считаем по объектам карты. */
function fromObjects(list) {
  const objs = Array.isArray(list) ? list : [];
  const hasFinish = objs.some(o => o && o.type === 'finishline');
  if (!hasFinish) return null;
  const coins = objs.filter(o => o && o.type === 'coin').length;
  return { kind: 'run', coins: Math.min(500, coins) };
}

module.exports = function createAdventure(d) {
  const { io, gameState, hsMembers, sessionName, credit, creditScore, endEarly } = d;
  const nameOf = (id) => { const p = gameState.players.get(id); return p ? p.name : ''; };
  const posOf = (id) => { const p = gameState.players.get(id); return p && p.position ? p.position : null; };

  // вариант раунда: всегда «adventure» (карта есть — иначе hsFixedBlock не пускает старт)
  function pick(st) { return st.advMap ? 'adventure' : 'classic'; }
  /* Длина раунда: roundTime с самой карты (как у оригинала: у каждой карты
     свой лимит, у классики brofist.io — 150 секунд), иначе ADV_ROUND_MS,
     иначе 6 минут. roundMs карты кладёт в advMap сервер (см. hsMapOk). */
  function roundMs(st) {
    const m = st && st.advMap && Number(st.advMap.roundMs);
    if (Number.isFinite(m) && m > 0) return Math.max(30000, Math.min(600000, m));
    return ADV.round || 360000;
  }
  /* Классы убраны — совместный ран не про классы. Заглушки оставлены для
     старых вызовов server.js (advCls в hsPhase) и офлайн-режима. */
  function classes() { return {}; }
  function classOf() { return 'warrior'; }
  function pickClass() {}

  function start(st, room) {
    if (!isAdv(st.variant) || !st.advMap) { st.adv = null; return; }
    st.adv = { kind: 'run', coins: new Map(), coinsMax: st.advMap.coins || 0, over: false, win: false,
               diff: (st.advDiff === 'easy' || st.advDiff === 'hard') ? st.advDiff : 'normal' };
    io.to(room).emit('advMeta', { coinsMax: st.adv.coinsMax, diff: st.adv.diff });
  }
  function lobby(st) { st.adv = null; }
  function tick() {}

  /* Монеты: клиент считает подборы сам (движок), сервер только ставит
     потолок — больше монет карты заработать нельзя. */
  function coinPick(st, room, id) {
    const a = st.adv;
    if (!a || st.phase !== 'round' || a.over) return;
    a.coins.set(id, Math.min(a.coinsMax, (a.coins.get(id) || 0) + 1));
  }

  /* Финиш: клиент сообщает «все на финише», сервер проверяет по позициям —
     у каждого в комнате fin=true (флаг финиша движка, см. movePlayer). */
  function finishReq(st, room, id) {
    const a = st.adv;
    if (!a || st.phase !== 'round' || a.over) return;
    const members = hsMembers(room);
    if (!members.some(m => m.id === id)) return;
    /* Как у оригинала: выход-«ворота» засчитывает всех, кто в них стоит, а
       призрак (Ctrl 3с) летает мимо игры и в счёт не идёт (см. g в movePlayer).
       Победа только когда в воротах есть хоть один настоящий игрок — комната
       из одних призраков выход не открывает. */
    const allIn = members.every(m => { const p = posOf(m.id) || {}; return p.g || p.fin; })
      && members.some(m => !!(posOf(m.id) || {}).fin);
    if (!allIn) return;
    finish(st, room, true);
  }

  /* ---------- итог ---------- */
  function finish(st, room, win) {
    const a = st.adv;
    if (!a || a.over) return;
    a.over = true; a.win = win;
    io.to(room).emit('advEnd', { win });
    endEarly(room, st);
  }
  function reveal(st, room) {
    const a = st.adv;
    if (!a) return false;
    const coins = hsMembers(room).map(m => ({ name: nameOf(m.id), c: a.coins.get(m.id) || 0 }))
      .sort((x, y) => y.c - x.c).slice(0, 5);
    io.to(room).emit('hsReveal', { variant: 'adventure', win: !!a.win, coins, coinsMax: a.coinsMax,
      diff: a.diff, diffCoins: diffOf(a).coins });
    return true;
  }
  // победа — монеты сложности и собранные монеты каждому, кто был в комнате до конца
  function award(st, room) {
    const a = st.adv;
    if (!a || !a.win) return;
    const got = diffOf(a).coins;
    hsMembers(room).forEach((m) => {
      const sock = io.sockets.sockets.get(m.id);
      const acct = sock && sessionName(sock.handshake.headers.cookie);
      if (!acct) return;
      credit(sock, acct, got + (a.coins.get(m.id) || 0), 'hsWin');
      creditScore(acct);
    });
  }
  function join() {}
  function leave(st, room, id) {
    const a = st.adv;
    if (!a) return;
    a.coins.delete(id);
  }
  // всё, что нужно клиенту: при старте раунда (hsPhase) и вошедшему посреди (hsState)
  function state(st) {
    const a = st.adv;
    if (!a) return null;
    const coins = {};
    a.coins.forEach((v, k) => { coins[k] = v; });
    return { v: 'adventure', coinsMax: a.coinsMax, coins, diff: a.diff };
  }

  /* Старые PvE-методы (advHit/advShot/advHeal/advGhost) больше ничего не
     делают: классы, враги и босс убраны вместе с башней и обороной. */
  function shot() {}
  function hit() {}
  function heal() {}
  function ghostOn() { return false; }

  const ADV = { round: Number(process.env.ADV_ROUND_MS) || 0 };   // для тестов: длина раунда
  return { isAdv, parseMap, fromObjects, pick, roundMs, classes, classOf, pickClass, start, lobby, tick, shot, hit, heal, ghostOn,
           coinPick, finishReq, reveal, award, join, leave, state, DIFFS, ADV };
};
module.exports.isAdv = isAdv;
module.exports.parseMap = parseMap;
module.exports.fromObjects = fromObjects;
