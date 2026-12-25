/* Тест Skin Editor -> проверка владельцем (userSkins.js + messages.systemPost).
   Без браузера: настоящий express в процессе, настоящий accounts.js. */
'use strict';
const express = require('express');
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');

// чистый журнал скинов на время теста (data/ не в git — только живые прогоны)
try { fs.writeFileSync(__dirname + '/data/skinsubmits.json', '[]'); } catch (e) {}

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 140))); };

/* минимальный настоящий PNG 128x142 RGBA (цветной прямоугольник) — как export из canvas редактора */
function makePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; raw[o + 3] = 255;
    }
  }
  const idat = zlib.deflateSync(raw);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crcT = require('zlib').crc32 ? 0 : 0; // crc считаем сами
    return { len, body, needCrc: true };
  };
  function crc32(buf) {
    let c, table = [];
    for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
    let crc = 0xffffffff;
    for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  function part(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([Buffer.from([0, 0, 0, data.length]), body, crc]);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', ihdr), part('IDAT', idat), part('IEND', Buffer.alloc(0))
  ]);
}
const IMG_A = 'data:image/png;base64,' + makePng(128, 142, [124, 58, 237]).toString('base64');
const IMG_B = 'data:image/png;base64,' + makePng(128, 142, [36, 86, 201]).toString('base64');

process.env.PASSWORD_AUTH = '1';
process.env.SKIN_RESUBMIT_MS = '1';            // в тесте отправляем без ожидания
// OWNER_ALIASES не переопределяем: проверяем «Local Tester — владелец», как на сайте

const app = express();
app.use(express.urlencoded({ extended: false, limit: '512kb' }));
app.use(express.json({ limit: '512kb' }));
const accounts = require('./accounts.js');
accounts.register(app);
require('./userSkins.js').register(app, accounts);
require('./userSkins.js').reload();
require('./messages.js').register(app, accounts);

const srv = http.createServer(app);
const base = 'http://127.0.0.1:3391';
const TS = Date.now().toString(36).slice(-6);   // уникальные ники: data/users.json живой
let jar = {};

function post(path, data, jarName) {
  const body = new URLSearchParams(data).toString();
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded',
               cookie: jar[jarName] ? 'sid=' + jar[jarName] : '' },
    body
  }).then(r => {
    const sc = r.headers.get('set-cookie');
    if (sc) { const m = /sid=([^;]*)/.exec(sc); if (m) jar[jarName] = m[1]; }
    return r.json();
  });
}
function get(path, jarName) {
  return fetch(base + path, { headers: { cookie: jar[jarName] ? 'sid=' + jar[jarName] : '' } }).then(r => r.json());
}

(async () => {
  await new Promise(r => srv.listen(3391, r));

  // игроки: Local Tester — владелец по умолчанию (OWNER_ALIASES в accounts.js).
  // Владельца нельзя завести через /signUp (ник из OWNER_ALIASES зарезервирован —
  // защита от самозахвата), на живом сайте его создаёт сам data/users.json —
  // тест делает то же самое, как offlineServer.js в песочнице.
  try {
    const db = accounts.getDb();
    const sid = 'sidtest' + Math.random().toString(36).slice(2);
    db.users['local tester'] = { name: 'Local Tester', joined: Date.now(), coins: 0, score: 0, hsScore: 0,
      friends: [], incoming: [], outgoing: [], avatar: '0', about: '' };
    db.sessions[sid] = { name: 'Local Tester', created: Date.now(), seen: Date.now() };
    jar.owner = sid;
    accounts.save();
  } catch (e) {}
  for (const [n, p, j] of [['SkinFanZ' + TS, 'pw-fan-1', 'fan'], ['SecondBroZ' + TS, 'pw-bro-1', 'bro']]) {
    const r = await post('/signUp', { name: n, password: p }, j);
    ok(r.status === 'success', 'регистрация ' + n, r);
  }
  const FAN = 'SkinFanZ' + TS, BRO = 'SecondBroZ' + TS;
  const who = await get('/whoAmI', 'owner');
  ok(who && who.owner === true && who.name === 'Local Tester', 'Local Tester — владелец', who);

  // гость не может отправить
  const g = await post('/skins/submit', { name: 'GuestArt', img: IMG_A }, 'guest');
  ok(g.status === 'error', 'гость отправить не может', g);

  // мусорная картинка отклоняется
  const bad = await post('/skins/submit', { name: 'Junk', img: 'data:image/png;base64,AAAA' + 'A'.repeat(200) }, 'fan');
  ok(bad.status === 'error', 'не-PNG не проходит', bad);
  const big = await post('/skins/submit', { name: 'Big', img: IMG_A.slice(0, 60) }, 'fan');
  ok(big.status === 'error', 'битая base64 не проходит', big);

  // фильтр без входа: /skins/review только владелец
  const noAcc = await get('/skins/review', 'guest');
  ok(noAcc.status === 'error', '/skins/review без входа закрыт', noAcc);
  const notOwner = await get('/skins/review', 'fan');
  ok(notOwner.status === 'error', '/skins/review не-владельцу закрыт', notOwner);

  // Skin Fan отправляет два скина
  const s1 = await post('/skins/submit', { name: 'Violet Runner', img: IMG_A }, 'fan');
  ok(s1.status === 'success', 'скин 1 отправлен', s1);
  const s2 = await post('/skins/submit', { name: 'Blue Sniper', img: IMG_B }, 'fan');
  ok(s2.status === 'success', 'скин 2 отправлен', s2);
  const s3 = await post('/skins/submit', { name: 'Third', img: IMG_A }, 'fan');
  ok(s3.status === 'success', 'скин 3 отправлен (лимит — 3)', s3);
  const s4 = await post('/skins/submit', { name: 'Fourth', img: IMG_A }, 'fan');
  ok(s4.status === 'error' && /3 skins/.test(s4.message), 'больше 3 одновременно нельзя', s4);

  // очередь видна владельцу
  const rev = await get('/skins/review', 'owner');
  ok(rev.status === 'success' && rev.pending.length === 3, 'владелец видит 3 скина на проверке', rev.pending && rev.pending.length);

  // надеть свой до решения — можно; чужой свой — нельзя
  const mine = await get('/skins/mine', 'fan');
  ok(mine.status === 'success' && mine.skins.length === 3 && mine.wearing === '', 'мои скины отдаются', mine.skins && mine.skins.length);
  const wearOwn = await post('/skins/wear', { id: 'm:' + mine.skins[0].id }, 'fan');
  ok(wearOwn.status === 'success', 'свой скин можно носить до одобрения', wearOwn);
  const wearForeign = await post('/skins/wear', { id: 'm:' + mine.skins[0].id }, 'bro');
  ok(wearForeign.status === 'error', 'чужой неподтверждённый носить нельзя', wearForeign);
  const mySkin = await get('/skin/my', 'fan');
  ok(mySkin && mySkin.img && mySkin.kind === 'accessory2', '/skin/my отдаёт надетый рисунок', mySkin.kind);

  // одобрение: галочка
  const ok1 = await post('/skins/review/decision', { id: rev.pending[0].id, ok: '1' }, 'owner');
  ok(ok1.status === 'success' && ok1.ok === 1, 'галочка добавляет скин', ok1);
  // каталог сообщества
  const comm = await get('/skins/community', 'bro');
  ok(comm.status === 'success' && comm.skins.length === 1 && comm.skins[0].name === 'Violet Runner',
     'одобренный скин в каталоге сообщества', comm.skins);
  // картинка по id
  const img = await get('/skins/img?ids=' + comm.skins[0].id, 'bro');
  ok(img.imgs[comm.skins[0].id] && img.imgs[comm.skins[0].id].indexOf('data:image/png') === 0, 'картинка каталога отдаётся', Object.keys(img.imgs));
  // Second Bro надевает одобренный
  const wearC = await post('/skins/wear', { id: 'c:' + comm.skins[0].id }, 'bro');
  ok(wearC.status === 'success', 'одобренный скин надевает любой', wearC);
  // виден другим через /skins/many
  const many = await get('/skins/many?names=' + encodeURIComponent(BRO), 'fan');
  ok(many.skins[BRO] && many.skins[BRO].img && many.skins[BRO].kind === 'accessory2',
     '/skins/many отдаёт скин по нику', Object.keys(many.skins));

  // отклонение: крестик
  const no1 = await post('/skins/review/decision', { id: rev.pending[1].id, ok: '0' }, 'owner');
  ok(no1.status === 'success' && no1.ok === 0, 'крестик не добавляет скин', no1);
  const comm2 = await get('/skins/community', 'bro');
  ok(comm2.skins.length === 1, 'отклонённый в каталоге не появился', comm2.skins.length);
  // автор больше не может носить отклонённый
  const wearRej = await post('/skins/wear', { id: 'm:' + rev.pending[1].id }, 'fan');
  ok(wearRej.status === 'error', 'отклонённый свой носить нельзя', wearRej);
  // повторное решение невозможно
  const again = await post('/skins/review/decision', { id: rev.pending[0].id, ok: '1' }, 'owner');
  ok(again.status === 'error', 'повторное решение закрыто', again);

  // автор получил личные сообщения о решениях («почта» в игре)
  const th = await get('/messages/threads', 'fan');
  const list = th && Array.isArray(th.threads) ? th.threads : [];
  ok(list.length >= 1, 'автору пришло сообщение о решении', list.length);
  if (list.length) {
    const full = await get('/messages/thread?id=' + list[0].id, 'fan');
    const texts = (full.messages || []).map(m => m.text || '').join(' | ');
    ok(/added to the game/.test(texts) && /was not added/.test(texts), 'в сообщении и «добавлен», и «не добавлен»', texts.slice(0, 120));
    ok(full.messages.every(m => m.from === 'AIBROFIST'), 'сообщения от имени AIBROFIST');
  }

  // снятие скина
  const off = await post('/skins/wear', { id: '' }, 'bro');
  ok(off.status === 'success', 'снять скин можно', off);
  const mySkin2 = await get('/skin/my', 'bro');
  ok(!mySkin2.img, 'после снятия /skin/my пуст', mySkin2);

  console.log(fail ? `\nRESULT FAIL (${fail})` : `\nRESULT PASS (${pass})`);
  srv.close();
  // прибираем за собой: журнал скинов и тестовые аккаунты (data/ живой)
  try { fs.writeFileSync(__dirname + '/data/skinsubmits.json', '[]'); } catch (e) {}
  try {
    const db = accounts.getDb();
    ['Local Tester', FAN, BRO].forEach(n => {
      delete db.users[n.toLowerCase()];
      Object.keys(db.sessions).forEach(sid => { if (String(db.sessions[sid].name || '').toLowerCase() === n.toLowerCase()) delete db.sessions[sid]; });
    });
    accounts.save();
  } catch (e) { console.log('cleanup skipped:', e.message); }
  process.exitCode = fail ? 1 : 0;
  process.exit(process.exitCode);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
