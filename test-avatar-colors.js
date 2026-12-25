/* Страница Avatar: одна карточка «Colors» с двумя ячейками — цвет чата и цвет ника
   (одна покупка открывает оба, каждый сохраняется отдельно), а в окне «Change nickname»
   кнопка «Change» целиком внутри окна — на десктопе, телефоне и по-русски.
   Проверка в песочнице, как на GitHub Pages: страницы отдаются статикой, все /api
   отвечает offlineServer.js прямо в браузере (те же accounts.js и цены). Игроку с
   монетами заранее пишем users.json и сессию в localStorage. Запуск: node test-avatar-colors.js */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { chromium } = require(process.env.PW || '/opt/node22/lib/node_modules/playwright');
const ROOT = __dirname;
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m + (x === undefined ? '' : '  ' + x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/json' };

(async () => {
  // обычная раздача файлов: сайт без Node-сервера, как на статическом хостинге (GitHub Pages)
  const srv = http.createServer((req, res) => {
    let p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(p) && fs.existsSync(p + '.html')) p += '.html';
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const errs = [];

  // игрок песочницы с монетами: users.json в фейковой fs песочницы + сессия sid.
  // Язык — в самом аккаунте (themes.js: выбор в аккаунте главнее браузерного у вошедшего)
  const SID = 'ab'.repeat(32);
  const SEED_USER = { name: 'AvaBro', joined: Date.now(), lastSeen: Date.now(), coins: 700, score: 0, hsScore: 0,
    friends: [], incoming: [], outgoing: [], avatar: '0', about: '' };

  async function open(opts) {
    opts = opts || {};
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 } }, opts.ctx || {}));
    const seed = JSON.stringify({ users: { avabro: Object.assign({}, SEED_USER, { lang: opts.lang || '' }) },
      sessions: { [SID]: { name: 'AvaBro', created: Date.now(), seen: Date.now() } } });
    await ctx.addInitScript(([s, sid]) => {
      // сеем только в пустую песочницу: после перезагрузки её сохранённое состояние живёт
      if (localStorage.getItem('aibrofist.local.v2.vfs:/srv/data/users.json') === null) {
        localStorage.setItem('aibrofist.local.v2.vfs:/srv/data/users.json', s);
        localStorage.setItem('aibrofist.local.v2.sid', sid);
      }
    }, [seed, SID]);
    const page = await ctx.newPage();
    if (opts.lang) {
      await ctx.addInitScript(l => { try { localStorage.setItem('bfLang', l); } catch (e) {} }, opts.lang);
    }
    page.on('pageerror', e => errs.push(e.message.slice(0, 140)));
    await page.goto(BASE + '/avatar', { waitUntil: 'networkidle' });
    await page.evaluate(() => { const c = document.getElementById('bfConsent'); if (c) c.remove(); });
    await page.waitForSelector('#avBody', { state: 'visible' });
    await sleep(400);
    return { page, ctx };
  }
  const vis = (page, sel) => page.isVisible(sel).catch(() => false);
  const bio = page => page.evaluate(() => fetch('/getMyBio', { credentials: 'same-origin' }).then(r => r.json()));

  // ---- до покупки: одна карточка с кнопкой Unlock, пипеток нет ----
  {
    const { page, ctx } = await open();
    await page.waitForSelector('#avUnlockBtn', { timeout: 12000 });
    ok(await vis(page, '#avUnlockBtn') && /Unlock colors/i.test(await page.textContent('#avUnlockBtn')), 'до покупки — кнопка «Unlock colors» с ценой');
    ok(/One purchase unlocks both/i.test(await page.textContent('#avColorsCard')), 'сказано, что одна покупка открывает оба цвета');
    ok(!(await vis(page, '#avChatInput')) && !(await vis(page, '#avNickInput')), 'пипеток цветов пока нет');
    await page.click('#avUnlockBtn');
    await page.waitForSelector('#avChatInput', { timeout: 9000 });
    ok(await vis(page, '#avNickInput'), 'после покупки появились обе пипетки в одной карточке');
    ok(/messages in the game chat/i.test(await page.textContent('#avColorsCard')) && /under your character/i.test(await page.textContent('#avColorsCard')),
       'у каждой своё пояснение: чат — сообщения, ник — под фигурой');
    ok((await bio(page)).coins === 200, 'монеты списаны один раз', String((await bio(page)).coins));

    // каждый цвет сохраняется отдельно и не трогает второй
    const setColor = (sel, v) => page.evaluate(([s, c]) => { const i = document.querySelector(s); i.value = c; i.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);
    await setColor('#avChatInput', '#e11d48');
    await page.click('#avChatSave');
    await page.waitForSelector('#avColorsErr.good', { timeout: 9000 });
    let b = await bio(page);
    ok(b.chatColor === '#e11d48' && b.nickColor === '#ffffff', 'сохранён только цвет чата, ник по умолчанию белый', b.chatColor + ' ' + b.nickColor);
    await setColor('#avNickInput', '#16a34a');
    await page.click('#avNickSave');
    await page.waitForSelector('#avColorsErr.good', { timeout: 9000 });
    b = await bio(page);
    ok(b.chatColor === '#e11d48' && b.nickColor === '#16a34a', 'цвет ника сохранён отдельно, цвет чата не изменился', b.chatColor + ' ' + b.nickColor);

    // после перезагрузки обе пипетки показывают сохранённое (та же сессия песочницы)
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => { const c = document.getElementById('bfConsent'); if (c) c.remove(); });
    await page.waitForSelector('#avChatInput', { timeout: 12000 });
    ok((await page.inputValue('#avChatInput')) === '#e11d48' && (await page.inputValue('#avNickInput')) === '#16a34a', 'после перезагрузки в обоих выборах сохранённые цвета');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await ctx.close();
  }

  // ---- окно смены ника: кнопка целиком внутри окна ----
  const inside = async page => page.evaluate(() => {
    const box = document.querySelector('.bf-box').getBoundingClientRect();
    const b = document.getElementById('avModalNickBtn').getBoundingClientRect();
    const i = document.getElementById('avModalNick').getBoundingClientRect();
    const cs = getComputedStyle(document.querySelector('.bf-box'));
    const padR = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
    return { fits: b.right <= box.right - padR + 0.5 && b.left >= box.left && b.width > 40, gap: Math.round(b.left - i.right),
             w: Math.round(b.width), right: Math.round(box.right - padR - b.right) };
  });
  for (const [name, opts, text] of [
    ['десктоп', {}, /^Change$/],
    ['телефон 360px', { ctx: { viewport: { width: 360, height: 700 }, hasTouch: true, isMobile: true } }, /^Change$/],
    ['по-русски', { lang: 'ru' }, /^Изменить$/],
    ['по-русски на телефоне', { lang: 'ru', ctx: { viewport: { width: 340, height: 700 }, hasTouch: true, isMobile: true } }, /^Изменить$/]]) {
    const { page, ctx } = await open(opts);
    await page.click('#avNickOpenBtn');
    await page.waitForSelector('#avModalNickBtn', { state: 'visible' });
    await sleep(200);
    const r = await inside(page);
    ok(r.fits, 'кнопка в окне смены ника целиком видна: ' + name, 'ширина ' + r.w + ', до края ' + r.right + ', от поля ' + r.gap);
    ok(text.test((await page.textContent('#avModalNickBtn')).trim()), 'на кнопке полный текст: ' + name, (await page.textContent('#avModalNickBtn')).trim());
    // и она нажимается: пустое поле даёт ошибку, а не клик мимо
    await page.click('#avModalNickBtn');
    ok(((await page.textContent('#avModalNickErr')) || '').trim().length > 0, 'по кнопке клик доходит: ' + name);
    if (name === 'десктоп' && process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });
    await ctx.close();
  }

  ok(errs.length === 0, 'ошибок скриптов нет', errs.join(' | '));
  await browser.close();
  try { srv.close(); } catch (e) {}
  console.log(pass + ' ok, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
