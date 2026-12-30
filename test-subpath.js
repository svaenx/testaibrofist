/* Тестовый сайт живёт на GitHub Pages не в корне домена, а в /testaibrofist/ — абсолютные пути
   ('/game', '/skinparts/', href="/") уводят мимо сайта. Здесь своя мини-копия Pages (порт 3388):
   выход и вход за аккаунты песочницы, ссылка сюжета, детали скинов, «На главную», ни одного 404.
   Запуск: node test-subpath.js */
// Мини-копия GitHub Pages: репозиторий под /testaibrofist/, чистые адреса обрабатывает настоящий 404.html
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = __dirname, SUB = '/testaibrofist';
const start = (port) => new Promise(ok => {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === SUB) { res.writeHead(301, { Location: SUB + '/' }); return res.end(); }
    if (p.indexOf(SUB + '/') !== 0) { res.writeHead(404); return res.end('404 outside site'); }
    p = p.slice(SUB.length); if (p.endsWith('/')) p += 'index.html';
    let f = path.join(ROOT, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/html', 'X-Pages-Fallback': '1' });
      fs.createReadStream(path.join(ROOT, '404.html')).pipe(res); return;
    }
    const ext = path.extname(f).slice(1);
    res.writeHead(200, { 'Content-Type': ({ html: 'text/html', js: 'application/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg' })[ext] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(port, () => ok(srv));
});

const { chromium } = require(process.env.PW || '/home/kimi/.npm-global/lib/node_modules/playwright');
let pass = 0, fail = 0; const ok = (c, n, d) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (d !== undefined ? '  ' + String(d).slice(0, 200) : '')); };
(async () => {
  const srv = await start(3388); const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const B = 'http://localhost:3388/testaibrofist/';
  const errs = [], nf = new Set();
  const open = async (u) => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(u + ': ' + e.message.slice(0, 160)));
    p.on('response', r => { if (r.status() === 404 && !/socket\.io/.test(r.url()) && !(r.request().resourceType() === 'document' && r.headers()['x-pages-fallback'])) nf.add(r.url()); });
    await p.goto(B + u);
    const clean = /^([A-Za-z0-9_-]+)(?:[?#].*)?$/.exec(u);
    if (clean) await p.waitForURL(url => url.pathname === SUB + '/' + clean[1] + '.html', { timeout: 20000 });
    await p.waitForFunction(() => window.BFOfflineServer && document.getElementById('bfSandboxBtn'), null, { timeout: 20000 }); return p; };

  console.log('Выход и вход:');
  const p = await open('');
  ok(p.url() === B, 'корень /testaibrofist/ остаётся главной страницей', p.url());
  await p.evaluate(() => fetch('/logOut', { method: 'POST' })); await p.reload(); await p.waitForTimeout(2500);
  ok((await p.evaluate(() => fetch('/whoAmI').then(r => r.json()))).guest === true, 'после выхода — гость');
  { const ag = await p.$('#bfConsent button:last-child, #bfConsent .bfcYes, #bfConsent [data-a="yes"]'); if (ag) await ag.click(); await p.waitForTimeout(400); } await p.click('#bfProfileName'); await p.waitForTimeout(300); await p.click('.bfDropItem'); await p.waitForTimeout(500);
  const t = await p.evaluate(() => document.querySelector('.bf-box') && document.querySelector('.bf-box').innerText);
  ok(/Local Tester/.test(t) && !/Discord/.test(t), 'окно входа: аккаунты песочницы, без Discord', t && t.replace(/\n/g, ' | '));
  await p.fill('#bfSbNew', 'NewGuy'); await p.click('#bfSbCreate'); await p.waitForTimeout(2500);
  ok((await p.evaluate(() => fetch('/whoAmI').then(r => r.json()))).name === 'NewGuy', 'новый аккаунт из окна входа');
  await p.evaluate(() => BFOfflineServer.playAs('Local Tester'));

  console.log('Чистые адреса через настоящий 404.html:');
  const tr = await open('leaderboard?from=clean#top');
  ok(tr.url() === B + 'leaderboard.html?from=clean#top', '/testaibrofist/leaderboard сохраняет страницу, query и hash', tr.url());
  const unknown = await ctx.newPage();
  await unknown.goto(B + 'missing/deep?from=unknown#top');
  await unknown.waitForURL(B + 'index.html?from=unknown#top', { timeout: 20000 });
  ok(unknown.url() === B + 'index.html?from=unknown#top', 'неизвестный вложенный путь ведёт на главную', unknown.url());
  await unknown.close();

  console.log('Сюжет:');
  const s = await open('story');
  const sr = await s.evaluate(() => fetch('/story/create', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'author=qwied&mapName=Bro%20Arena&limitMin=10' }).then(r => r.json()));
  const link = await s.evaluate(() => new URL('game?mode=race&story=1&room=x', location.href).href);
  ok(sr.status === 'success' && /\/testaibrofist\/game\?/.test(link), 'ссылка сюжета внутри сайта', link);

  console.log('Скины:');
  const a = await open('avatar');
  const base = await a.evaluate(() => { const sc = [...document.scripts].find(x => /skinRender/.test(x.src)); return sc ? new URL('skinparts/', sc.src).href : null; });
  const r = await ctx.request.get(base + 's1_r1_00_body.webp');
  ok(r.status() === 200, 'детали скинов грузятся из подпапки', base);

  console.log('Ссылки «на главную»:');
  const rc = await open('race');
  const back = await rc.evaluate(() => document.querySelector('.mdBack').href);
  ok(back === B, '«На главную» ведёт в /testaibrofist/', back);

  console.log('Относительные PWA, spectator и sandbox-ссылки:');
  const manifestResponse = await ctx.request.get(B + 'site.webmanifest');
  const manifest = await manifestResponse.json();
  ok(manifest.start_url === './' && manifest.scope === './' && manifest.icons.every(i => /^\.\/icon-(192|512)\.png$/.test(i.src)),
    'PWA start_url, scope и иконки относительные', JSON.stringify(manifest));
  ok(new URL(manifest.start_url, B + 'site.webmanifest').href === B && new URL(manifest.scope, B + 'site.webmanifest').href === B &&
    manifest.icons.every(i => new URL(i.src, B + 'site.webmanifest').href.indexOf(B) === 0), 'PWA-адреса остаются внутри /testaibrofist/');
  const gameSource = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const spectatorExits = gameSource.match(/location\.href = 'servers';/g) || [];
  ok(spectatorExits.length === 2 && gameSource.indexOf("location.href = '/servers'") === -1 &&
    new URL('servers', B + 'game.html').href === B + 'servers' && new URL('servers', 'file:///site/game.html').href === 'file:///site/servers',
    'оба выхода наблюдателя относительные для subpath и file://');
  const settings = await open('settings');
  const discordState = await settings.evaluate(() => ({ hidden: getComputedStyle(document.getElementById('stDiscordBtn')).display === 'none',
    href: document.getElementById('stDiscordBtn').getAttribute('href'), text: document.getElementById('stDiscordVal').textContent }));
  ok(discordState.hidden && discordState.href === '/auth/discord' && /unavailable in the offline sandbox/.test(discordState.text),
    'Discord OAuth скрыт с понятным состоянием в static sandbox', JSON.stringify(discordState));

  ok(nf.size === 0, 'нет 404', [...nf].join(' '));
  ok(errs.length === 0, 'нет ошибок скриптов', errs.join(' | '));
  console.log(`\n${pass} ok, ${fail} fail`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})();
