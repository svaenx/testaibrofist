/* Тест нового оружия войны: бывшие предметы магазина за монеты (два П90 и две
   снайперки) теперь берутся в магазине войны за жетоны, стреляют и наносят урон.
   Свой сервер на копии репозитория (как test-war.js): короткое лобби, FFA. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const ROOT = __dirname;
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ok ' : '  FAIL ') + m + (x === undefined ? '' : '  ' + JSON.stringify(x))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await sleep(40); } return null; };

function server(port) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-guns-'));
  fs.cpSync(ROOT, tmp, { recursive: true, filter: x => {
    const r = path.relative(ROOT, x);
    return !(/^(node_modules|data|\.git|builtinMaps)(\/|$)/.test(r) || /^(dbg_|shot_)/.test(r));
  } });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'));
  fs.mkdirSync(path.join(tmp, 'data'));
  const objects = [{ id: 1, type: 'spawn', x: 700, y: 450, w: 30, h: 100 }, { id: 2, type: 'rect', x: 0, y: 560, w: 3000, h: 80 },
    { id: 10, type: 'rect', x: 300, y: 460, w: 80, h: 100, hideSpot: true }, { id: 11, type: 'rect', x: 1600, y: 460, w: 80, h: 100, hideSpot: true }];
  fs.writeFileSync(path.join(tmp, 'data', 'maps.json'), JSON.stringify([{ mapName: 'Arena', mapType: 'hideAndSeek',
    mapData: JSON.stringify({ mode: 'hideAndSeek', objects }), author: 'gunt', date: Date.now(), created: Date.now(),
    rating: 0, votes: {}, boostLikes: 0, boostDislikes: 0, inGameModes: [] }]));
  const proc = spawn('node', ['server.js'], { cwd: tmp, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), OWNER_ALIASES: 'gunt', HS_LOBBY_MS: '2000', HS_ROUND_MS: '60000',
      WAR_RESPAWN_MS: '1000', WAR_FFA_WIN: '50', TOK_EVERY_MS: '400' } });
  return { base: 'http://127.0.0.1:' + port, kill: () => { try { proc.kill(); } catch (e) {} try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {} } };
}

let ipN = 0;
function player(base, name, room) {
  const s = io(base, { transports: ['websocket'], forceNew: true, extraHeaders: { 'CF-Connecting-IP': '10.77.' + (++ipN) + '.1' } });
  const p = { s, name, ev: [], x: 700, y: 486, sid: 1, toks: [], bank: 0 };
  ['hsRoulette', 'hsPhase', 'hsState', 'hsReveal', 'warShot', 'warHp', 'warDown', 'warAmmo',
   'tokBank', 'shopOk', 'shopNo'].forEach(e => s.on(e, d => p.ev.push({ e, d, t: Date.now() })));
  s.on('toks', d => { p.toks = ((d && d.list) || []).slice(); });
  s.on('tokAdd', t => { if (t && t.id) p.toks.push(t); });
  s.on('tokGone', d => { p.toks = p.toks.filter(t => t.id !== d.id); });
  s.on('tokBank', d => { p.bank = d.n; });
  p.join = () => s.emit('join', { playerName: name, gameMode: 'hideAndSeek', room });
  p.at = (x, y) => { p.x = x; p.y = y === undefined ? 486 : y; s.emit('movePlayer', { position: { x: p.x, y: p.y, w: 30, h: 74 } }); };
  const hb = setInterval(() => s.connected && s.emit('movePlayer', { position: { x: p.x, y: p.y, w: 30, h: 74 } }), 800);
  s.on('disconnect', () => clearInterval(hb));
  p.last = (e, f, after) => { const x = p.ev.filter(v => v.e === e && v.t > (after || 0) && (!f || f(v.d))).pop(); return x && x.d; };
  p.fire = (w, extra) => { const sid = p.sid++; s.emit('warShot', Object.assign({ w, sid, x: p.x, y: p.y, vx: 10, vy: 0 }, extra || {})); return sid; };
  p.hitT = (t, sid, extra) => s.emit('warHit', Object.assign({ t: t.s.id, sid }, extra || {}));
  return p;
}

(async () => {
  const S = server(3291);
  process.on('exit', () => S.kill());
  if (!await until(() => fetch(S.base + '/').then(r => r.ok).catch(() => false), 20000)) throw new Error('сервер не поднялся');

  // каталог косметики больше не продаёт оружие
  const r1 = await fetch(S.base + '/cosm/shop').then(r => r.json());
  ok(!r1.items.some(i => String(i.id).indexOf('wpn_') === 0), 'в каталоге косметики нет оружия', r1.items.length);

  const room = 'war-' + Math.floor(Math.random() * 1e6);
  const a = player(S.base, 'gun_a', room), b = player(S.base, 'gun_b', room);
  await Promise.all([a, b].map(p => new Promise(r => p.s.once('connect', r))));
  a.join(); await sleep(200); b.join();
  const roundAt = Date.now();
  const phase = await until(() => a.last('hsPhase', d => d.phase === 'round'), 15000);
  ok(!!phase, 'раунд войны начался', phase && phase.phase);
  ok(!!a.last('hsRoulette', d => d.shop !== false), 'в войне есть магазин');

  // собираем жетоны: живой список жетонов (toks + tokAdd − tokGone), ходим к каждому
  async function collect(p, need, ms) {
    const t0 = Date.now();
    let x = 500, dir = 1;
    while (p.bank < need && Date.now() - t0 < (ms || 22000)) {
      if (p.toks.length) {
        const tk = p.toks[0];
        p.at(tk.x - 15, tk.y - 37);
        await sleep(130);
        p.s.emit('tokTake', { id: tk.id });
        await sleep(160);
        p.toks.shift();
      } else {
        p.at(x);
        x += dir * 200; if (x > 2600) { x = 2600; dir = -1; } else if (x < 400) { x = 400; dir = 1; }
        await sleep(220);
      }
    }
    return p.bank;
  }
  const banks = [await collect(a, 12), await collect(b, 12)];
  ok(banks[0] >= 12, 'игрок a собрал жетоны на оружие', banks[0]);
  ok(banks[1] >= 12, 'игрок b собрал жетоны на оружие', banks[1]);

  // покупки: три ствола из бывшего магазина монет
  a.s.emit('shopBuy', { item: 'p90v' });
  const okA = await until(() => a.last('shopOk', d => d.item === 'p90v'), 3000);
  ok(!!okA && okA.ammo && okA.ammo.p90v === 25, 'куплен П90 «Виолет» — 25 пуль', okA && okA.ammo);
  a.s.emit('shopBuy', { item: 'snipa' });
  const okS = await until(() => a.last('shopOk', d => d.item === 'snipa'), 3000);
  ok(!!okS && okS.ammo && okS.ammo.snipa === 5, 'куплена снайперка «Арктика» — 5 пуль', okS && okS.ammo);
  b.s.emit('shopBuy', { item: 'p90b' });
  const okB = await until(() => b.last('shopOk', d => d.item === 'p90b'), 3000);
  ok(!!okB && okB.ammo && okB.ammo.p90b === 20, 'куплен П90 «Пузырёк» — 20 пуль', okB && okB.ammo);
  b.s.emit('shopBuy', { item: 'snips' });
  const okS2 = await until(() => b.last('shopOk', d => d.item === 'snips'), 3000);
  ok(!!okS2 && okS2.ammo && okS2.ammo.snips === 6, 'куплена снайперка «Зефирка» — 6 пуль', okS2 && okS2.ammo);

  // расходимся и стреляем: П90 — 13 урона, снайперка — 60; b на 1100 — в пределах reach П90
  a.at(300); b.at(1100);
  await sleep(400);
  let sid = a.fire('p90v', { vx: 1.35 });
  await sleep(80); a.hitT(b, sid);
  const hp1 = await until(() => b.last('warHp', d => d.id === b.s.id && d.by === a.s.id && d.hp !== undefined), 4000, roundAt);
  ok(!!hp1 && hp1.hp === 87, 'пуля П90 нанесла 13 урона (100 → 87)', hp1 && hp1.hp);
  sid = a.fire('snipa', { vx: 2.1 });
  await sleep(80); a.hitT(b, sid);
  const hp2 = await until(() => b.last('warHp', d => d.id === b.s.id && d.by === a.s.id && d.hp === 27), 4000, roundAt);
  ok(!!hp2, 'пуля снайперки нанесла 60 урона (87 → 27)', hp2 && hp2.hp);
  // пуля застревает: повторное засчитывание того же выстрела не бьёт
  a.hitT(b, sid);
  await sleep(400);
  const hp2b = b.last('warHp', d => d.id === b.s.id && d.by === a.s.id);
  ok(!hp2b || hp2b.hp === 27, 'та же пуля второй раз урона не наносит', hp2b && hp2b.hp);
  // b видел выстрел а (рассылка warShot)
  ok(!!b.last('warShot', d => d.w === 'p90v' && d.id === a.s.id, roundAt), 'выстрел П90 виден другим игрокам');
  // патроны кончились — сервер прислал warAmmo с нулём: 25 пуль по выстрелу
  for (let k = 0; k < 26; k++) { a.fire('p90v', { vx: 1.35 }); await sleep(200); }
  const am = a.last('warAmmo');
  ok(!!am && am.ammo && am.ammo.p90v === 0, 'после 25 выстрелов патроны кончились — warAmmo', am && am.ammo);
  // невиданное оружие сервер не пропускает
  a.fire('laser', { sid: 9999 });
  await sleep(300);
  ok(!a.last('warShot', d => d.w === 'laser', roundAt), 'неизвестное оружие отклонено');
  // в обычных прятках новое оружие не продаётся (как и старое)
  const hsRoom = '' + Math.floor(Math.random() * 1e6);
  const c = player(S.base, 'gun_c', hsRoom), d2 = player(S.base, 'gun_d', hsRoom);
  await Promise.all([c, d2].map(p => new Promise(r => p.s.once('connect', r))));
  c.join(); await sleep(200); d2.join();
  await until(() => c.last('hsPhase'), 15000);
  await sleep(300);
  c.s.emit('shopBuy', { item: 'p90v' });
  ok(!!await until(() => c.last('shopNo', d => d.item === 'p90v' && d.why === 'closed'), 2500), 'П90 в прятках не продаётся');
  [a, b, c, d2].forEach(p => p.s.close());
  console.log(`\n${pass} ok, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
