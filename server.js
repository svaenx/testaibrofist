const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
/* TCP_NODELAY: каждый пакет уходит в сеть сразу, без копейки «на отправку
   пачкой». Для игры, где каждое сообщение — позиция на 30 кадров в секунду,
   даже лишние 10–20 мс от алгоритма Нейгла заметны глазу. */
server.on('connection', (tcp) => { try { tcp.setNoDelay(true); } catch (e) {} });
const io = socketIo(server, {
  cors: { origin: true, credentials: true },   // только собственный домен: куки идут вместе с рукопожатием
  /* Сокеты разрешены только «своим» страницам: источник рукопожатия
     должен сидеть на том же хосте, к которому подключается. Чужой сайт
     больше не может даже открыть сокет — ни websocket, ни polling.
     Одинаково работает на своём домене, на *.railway.app и на localhost. */
  allowRequest: (handshake, cb) => {
    try {
      const origin = String(handshake.headers.origin || '');
      if (!origin) return cb(null, true);            // клиент без заголовка — пустят гостем
      const oh = new URL(origin).host.toLowerCase().split(':')[0];
      const host = String(handshake.headers.host || '').toLowerCase().split(':')[0];
      const ok = (oh && oh === host) || oh === "localhost" || oh === "127.0.0.1";
      /* Первый аргумент cb — СТРОКА ошибки (не объект Error!): движок
         вставляет её прямо в заголовок ответа, и объект Error роняет
         abort соединения — блокировка превращалась в тыкву. */
      cb(ok ? null : 'foreign origin', ok);
    } catch (e) { cb(null, true); }                  // разобрать не смогли — не баним
  },
  maxHttpBufferSize: 1e6,
  /* Сжатие на мелких частых пакетах позиции — чистые потери процессорного
     времени на обеих сторонах: выигрыш в байтах копеечный, а задержка
     добавляется каждому сообщению. */
  perMessageDeflate: false,
  pingInterval: 5000,
  pingTimeout: 12000,
  transports: ['websocket', 'polling']
});

let accountsRef = null;   // заполняется ниже, нужен для проверки прав на owner.js

/* Свой домен.
   Задайте переменную окружения PRIMARY_HOST (например aibrofist.pp.ua), и
   старый адрес *.up.railway.app будет отправлять на него постоянный
   редирект — старые ссылки, закладки и поисковая выдача не потеряются.
   Если переменная не задана, ничего не меняется. */
const PRIMARY_HOST = String(process.env.PRIMARY_HOST || '').trim().toLowerCase();
app.use((req, res, next) => {
  if (!PRIMARY_HOST) return next();
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  if (!host || host === PRIMARY_HOST) return next();
  // localhost при разработке не трогаем
  if (host === 'localhost' || host === '127.0.0.1') return next();
  res.redirect(301, 'https://' + PRIMARY_HOST + req.originalUrl);
});

/* Служебные файлы наружу не отдаём.

   Раньше здесь был СПИСОК ЗАПРЕЩЁННОГО, и он неизбежно отставал от
   репозитория: каждый новый серверный модуль по умолчанию оказывался
   в интернете, пока кто-нибудь не вспомнит дописать его сюда. Так
   наружу утекли story.js, quests.js, dailyRewards.js, messages.js,
   imgModeration.js, mapGen.js и прочие — то есть ровно та логика, по
   которой удобно писать читы: пороги поимки, веса призов, крючки
   квестов.

   Теперь наоборот — СПИСОК РАЗРЕШЁННОГО: наружу уходят только те .js,
   которые действительно грузит браузер. Ошибиться в безопасную сторону
   так нельзя: забыл вписать новый КЛИЕНТСКИЙ скрипт — страница сразу
   не работает и это видно на первой же проверке; добавил новый
   СЕРВЕРНЫЙ модуль — он закрыт сам, без единой правки здесь. */
const PUBLIC_JS = new Set([
  'modeart.js', 'abuseshow.js', 'account.js', 'adminabuse.js', 'coin.js', 'consent.js',
  'dailyreward.js', 'device.js', 'editorai.js', 'editorhelp.js', 'game.js',
  'gifplayer.js', 'gifuct.bundle.js', 'i18n.js', 'owner.js',
  'roomlist.js', 'shell.js', 'skinavatar.js', 'skincanvas.js', 'skinrender.js',
  'sound.js', 'theme.js', 'livetext.js', 'cosmdraw.js', 'lobbychat.js',
  'noteblocks.js', 'voice.js',   // ноты-блоки редактора и голосовой чат — клиентские скрипты
  'menumusic.js',                // музыка меню (#1479) — клиентский генеративный модуль
  'fontswitch.js',               // «Change font» — клиентский переключатель шрифта окна входа
  'arcade.js',                   // мини-игры Arcade — клиентский скрипт страницы /arcade
  'profanity.js',                // фильтр мата в чате — клиентская часть
  'offline.js', 'offlineserver.js', 'offlinemodes.js'
                                 // офлайн-слой: страницы грузят его всегда, на сервере он
                                 // просто не активирует режим без сервера — но отдавать надо
]);
// owner.js и adminAbuse.js разрешены здесь только затем, чтобы запрос дошёл
// до своих маршрутов выше — там они проверяют права владельца отдельно.

// исходники и конфиги: в вебе им делать нечего ни под каким именем
const PRIVATE_EXT = /\.(md|py|json|lock|ya?ml|sh|bat|ps1|ini|conf|log|db|sqlite3?|pem|key|crt|env)$/;
// /skinparts сюда НЕ ходит — оттуда клиент грузит детали скинов (skinRender.js)
const PRIVATE_PREFIX = ['/data', '/node_modules', '/stats.html'];   // stats.html — только по секретной ссылке
app.use((req, res, next) => {
  /* Проверяем РАСКОДИРОВАННЫЙ путь — тот же, что потом откроет
     express.static. Иначе %2e вместо точки проходил мимо всех проверок
     ниже: /%2egit/config, /server%2ejs, /CLAUDE%2emd отдавались как есть. */
  let p;
  try { p = decodeURIComponent(req.path).toLowerCase(); }
  catch (e) { return res.status(400).send('Bad request'); }
  if (p.indexOf('\\') !== -1 || p.indexOf('\0') !== -1) return res.status(404).send('Not found');

  /* Точки в начале ЛЮБОГО сегмента пути. Без этого express.static отдавал
     весь каталог .git — /.git/index плюс pack-файлы это полный исходник
     сервера со всей историей, включая каждый «приватный» файл из списка
     выше. (Сам express прячет только dot-ФАЙЛ, dot-КАТАЛОГ проходил
     насквозь: /.gitignore давал 404, а /.git/config — 200.) */
  if (p.indexOf('/.') !== -1) return res.status(404).send('Not found');

  if (PRIVATE_EXT.test(p)) return res.status(404).send('Not found');
  for (let i = 0; i < PRIVATE_PREFIX.length; i++)
    if (p.indexOf(PRIVATE_PREFIX[i]) === 0) return res.status(404).send('Not found');

  // .js только из белого списка и только из корня сайта
  if (p.slice(-3) === '.js' && !PUBLIC_JS.has(p.slice(1)))
    return res.status(404).send('Not found');

  next();
});

/* ================== БЕЗОПАСНОСТЬ ================== */

/* Заголовки защиты: чужие сайты не встраивают игру в iframe,
   браузеру запрещено «догадываться» о типе файла, а посторонние
   скрипты и стили не исполняются — даже если их вписали в поле ввода. */
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob: https:; " +
    "media-src 'self' data: blob:; " +
    "font-src 'self' data:; " +
    "connect-src 'self' ws: wss:; " +
    "frame-src 'self'; " +
    "object-src 'none'; " +
    "base-uri 'self'; " +
    "form-action 'self'; " +
    "frame-ancestors 'self'");
  next();
});

/* CSRF: POST-запросы принимаем только со своего сайта.
   Кука и так SameSite=Lax, это вторая линия обороны. */
app.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  const host = String(req.headers.host || '').toLowerCase();      // хост с портом
  const src = String(req.headers.origin || req.headers.referer || '').toLowerCase();
  if (!src) return next();            // старые клиенты без заголовков — пропускаем
  let hostOrigin = '';
  try { hostOrigin = new URL(src).host || ''; } catch (e) { return res.status(403).json({ status: 'error', message: 'Forbidden' }); }
  if (hostOrigin && hostOrigin !== host)
    return res.status(403).json({ status: 'error', message: 'Forbidden' });
  next();
});

// owner.js отдаём ТОЛЬКО владельцу. Обычный игрок получает пустой файл,
// поэтому у него нет ни кнопок, ни разметки, ни адресов служебных запросов.
app.get('/owner.js', (req, res) => {
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  let allowed = false;
  try { allowed = accountsRef && accountsRef.isOwner(accountsRef.currentUser(req)); }
  catch (e) { allowed = false; }
  if (!allowed) return res.send('/* */');
  res.sendFile(path.join(__dirname, 'owner.js'));
});

/* adminAbuse.js — то же правило, что и у owner.js: обычный игрок получает
   пустышку, поэтому у него нет ни кнопки, ни адресов служебных запросов. */
app.get('/adminAbuse.js', (req, res) => {
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  let allowed = false;
  try { allowed = accountsRef && accountsRef.isOwner(accountsRef.currentUser(req)); }
  catch (e) { allowed = false; }
  // чужому — обычное «нет такого файла», а не пустышка: так о панели
  // вообще ничего не узнать
  if (!allowed) return res.status(404).send('Not found');
  res.sendFile(path.join(__dirname, 'adminAbuse.js'));
});

// картинки скинов лежат в data/skinimg — отдаём только их.
// sandbox+CSP: даже подложенный в картинку SVG-скрипт не исполнится никогда.
app.use('/skinimg', (req, res, next) => {
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.set('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(path.join(__dirname, 'data', 'skinimg'), {
  maxAge: '7d', fallthrough: true
}));

/* Картинки новостей: лежат в data/logimg, отдаём только их.
   Имя файла случайное и больше не меняется, поэтому кэш ставим годовой —
   один раз скачал и больше не дёргаем сервер. Песочница та же, что у
   скинов: даже SVG со скриптом внутри ничего не выполнит. */
app.use('/logimg', (req, res, next) => {
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.set('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(require('./extras.js').IMG_DIR, {
  maxAge: '365d', immutable: true, fallthrough: true
}));

/* Поисковикам: что можно обходить и где карта сайта.
   Хост берём из запроса — тогда файл верен и на своём домене, и на
   railway.app, и на localhost, без правок в коде. */
function siteOrigin(req) {
  const host = PRIMARY_HOST || String(req.headers.host || 'aibrofist.online');
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  return proto + '://' + host;
}

app.get('/robots.txt', (req, res) => {
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send([
    'User-agent: *',
    'Allow: /',
    // игровые комнаты и профили в выдаче не нужны: их бесконечно много
    'Disallow: /game',
    'Sitemap: ' + siteOrigin(req) + '/sitemap.xml',
    ''
  ].join('\n'));
});

app.get('/sitemap.xml', (req, res) => {
  const base = siteOrigin(req);
  const pages = ['/', '/hide-and-seek', '/race', '/murder-mystery', '/team-battle', '/war', '/party', '/adventure', '/mapsBrowser',
                 '/editor', '/leaderboard', '/logs', '/training', '/supporters', '/shop', '/team',
                 '/users', '/quests', '/daily', '/clans'];
  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send('<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + pages.map(p => '  <url><loc>' + base + p + '</loc></url>').join('\n')
    + '\n</urlset>\n');
});

/* Версия скриптов и стилей, с которой собраны страницы: число после ?v= у shell.js
   в index.html (его поднимают на каждой выкладке, см. CLAUDE.md). Уже открытая
   вкладка или установленное приложение сверяют с ним свою версию и предлагают
   обновиться (shell.js). Читаем один раз при старте: код внутри контейнера не
   меняется, новая версия — это новый контейнер. */
const ASSET_VERSION = (() => {
  try {
    const m = /shell\.js\?v=(\d+)/.exec(require('fs').readFileSync(path.join(__dirname, 'index.html'), 'utf8'));
    return m ? m[1] : '';
  } catch (e) { return ''; }
})();
app.get('/assetVersion', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ v: ASSET_VERSION });
});

// иконки сайта: браузер запрашивает /favicon.ico ещё до загрузки страницы
app.get('/favicon.ico', (req, res) => {
  res.set('Cache-Control', 'public, max-age=604800');
  res.sendFile(path.join(__dirname, 'favicon.ico'));
});

/* Чистые адреса без .html — index.html сюда не входит, у него отдельный
   маршрут на "/" (см. ниже). Старые прямые ссылки на файл (закладки,
   уже проиндексированные поисковиком страницы) не ломаем — 301 уводит
   на короткий адрес, а не отдаёт 404; query-строка (?mode=.../?room=...
   у game.html, ?name=... у users.html и т.п.) просто едет дальше как
   есть, оба маршрута на неё вообще не смотрят. Сам редирект нужен
   раньше express.static (см. ниже) — иначе static успеет отдать файл
   первым, до того как маршрут до него доберётся. */
const PAGE_FILES = ['adventure', 'arcade', 'avatar', 'clans', 'daily', 'editor', 'game', 'hide-and-seek',
  'leaderboard', 'logs', 'mapsBrowser', 'messages', 'promocodes', 'quests', 'race', 'servers', 'settings', 'shop', 'skinsBrowser', 'story', 'supporters', 'team', 'terms', 'training', 'users', 'privacy'];
/* Превью ссылки на профиль (идея «og-meta профиля»): в мессенджерах и Discord ссылка
   users?name=… показывает ник игрока, а не общий заголовок сайта. */
app.get('/users', (req, res, next) => {
  const name = String(req.query.name || '').slice(0, 40);
  if (!name) return next();
  require('fs').readFile(path.join(__dirname, 'users.html'), 'utf8', (err, html) => {
    if (err) return next();
    const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const t = esc(name) + ' — AIBROFIST';
    const meta = '<meta property="og:title" content="' + t + '"><meta property="og:description" content="' + esc(name) + "'s profile on AIBROFIST" + '">'
      + '<meta property="og:type" content="profile">';
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(html.replace(/<title>[^<]*<\/title>/, '<title>' + t + '</title>' + meta));
  });
});
app.get(PAGE_FILES.map(p => '/' + p + '.html'), (req, res) => {
  const qs = req.originalUrl.split('?')[1];
  res.redirect(301, req.path.slice(0, -5) + (qs ? '?' + qs : ''));
});

/* Страницы и скрипты приложения (.html/.js в корне) без явного
   Cache-Control браузер вправе показывать из кэша часами без единого
   обращения к серверу (эвристическое кэширование по Last-Modified) —
   после каждого деплоя часть игроков продолжает видеть старую версию,
   пока не очистят кэш сами. no-cache не запрещает хранить копию —
   только требует сперва спросить сервер, не устарела ли она (дешёвая
   проверка по ETag, без повторной скачки, если файл не менялся). */
app.use((req, res, next) => {
  if (req.path === '/' || /\.(html|js|css)$/i.test(req.path)
      || PAGE_FILES.indexOf(req.path.slice(1)) !== -1) res.set('Cache-Control', 'no-cache');
  next();
});
app.use(express.static(__dirname));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// те же страницы, но уже по чистому адресу (см. редирект с .html выше)
app.get(PAGE_FILES.map(p => '/' + p), (req, res) => {
  res.sendFile(path.join(__dirname, req.path.slice(1) + '.html'));
});
/* Отдельные режимы на главной — одна страница variant.html на оба, режим она берёт из адреса
   (комнаты «murder-1» и «team-1», см. hsFixedOf). */
const VARIANT_PAGES = ['murder-mystery', 'team-battle', 'war', 'party'];
app.get(VARIANT_PAGES.map(p => '/' + p), (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'variant.html'));
});

/* Страница Stats (stats.html) — сводная статистика игры. Файл лежал в
   репозитории, но маршрута у него не было, и адрес /stats отдавал 404,
   поэтому в меню он не добавляли. Раздел теперь в боковой панели и на
   главной — маршрут нужен. */
app.get('/stats', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'stats.html'));
});

/* Режимов Two Player Adventure и Sandbox в игре нет: страницы удалены,
   остались только Hide and Seek и Race. Старые ссылки и закладки уводим
   на главную, чтобы вместо них не выпадала 404. */
app.get('/two-player.html', (req, res) => res.redirect(301, '/'));
app.get('/sandbox.html', (req, res) => res.redirect(301, '/'));

/* Резервные копии: бэкап приходит одним большим POST-запросом, поэтому
   маршрут надо зарегистрировать ДО скромных глобальных лимитов тела
   (тот же приём, что у /abuse/upload ниже). Права перепроверяются на
   каждый запрос внутри backup.js — обычному игроку маршруты невидимы. */
require('./backup.js').register(app, {
  acc: () => accountsRef,
  reloadAll: () => {
    require('./accounts.js').reload();
    require('./maps.js').reload();
    require('./userSkins.js').reload();
    require('./messages.js').reload();
    require('./clans.js').reload();
    require('./extras.js').reload();
    require('./abuse.js').reload();
  }
});

/* Владелец грузит видео и гифки для общего шоу — они приходят в base64,
   поэтому для ЭТОГО маршрута тело должно вмещать десятки мегабайт.
   Остальные маршруты получают скромный лимит: огромные тела —
   это лазейка для забивания памяти. */
// клиент шлёт этот запрос как JSON (adminAbuse.js: form-urlencoded раздувал
// бы 40-мегабайтное видео втрое из-за процентного кодирования base64) —
// увеличенный лимит должен висеть именно на json-парсере, иначе тело режет
// глобальный express.json({limit:'512kb'}) ниже, и загрузка молча падает.
app.post('/abuse/upload', express.json({ limit: '60mb' }));
// картинка новости приходит тем же способом — base64 в теле запроса
app.post('/log/upload', express.urlencoded({ extended: false, limit: '20mb' }));
// нажатия кнопок из Discord: подпись проверяется по сырому телу запроса
app.post('/discord/interactions', express.raw({ type: '*/*', limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '512kb' }));
app.use(express.json({ limit: '512kb' }));

// система аккаунтов, друзей и профилей
const accounts = require('./accounts.js');
accountsRef = accounts;
accounts.register(app);
require('./maps.js').register(app, accounts.currentUser, accounts, cleanText);
require('./ranks.js').register(app, accounts.currentUser, accounts);
require('./userSkins.js').register(app, accounts);
require('./messages.js').register(app, accounts);
require('./clans.js').register(app, accounts);
require('./themes.js').register(app, accounts);
require('./notifications.js').register(app, accounts);
require('./updateTimer.js').register(app, accounts);
require('./abuse.js').register(app, accounts);
// файлы шоу владельца отдаём как статику: сами по себе они безобидны
app.use('/abusefile', express.static(require('./abuse.js').FILE_DIR,
        { maxAge: '1h', fallthrough: true }));
require('./extras.js').register(app, accounts);
// новые записи updates.json -> лента Logs и канал #updates в Discord
require('./updatesFeed.js').start(require('./extras.js'));
// бот Discord: правила в #rules, автомодерация и команды (только с DISCORD_BOT_TOKEN)
require('./discordBot.js').start();
require('./discordBot.js').register(app);   // /discord/status — состояние бота, без секретов
require('./dailyRewards.js').register(app, accounts);
// ULTRA BRO (фото-идея IMG_3193): статус поддержки, список supporters и бейдж профиля
require('./supporters.js').register(app, accounts);
/* Ежедневный челлендж (идея #391 «Daily challenge for special rewards»):
   одна задача на сутки у всех, прогресс считается из тех же событий, что
   и монеты, награда — особая. См. dailyChallenge.js. */
require('./dailyChallenge.js').register(app, accounts);
const dailyChallenge = require('./dailyChallenge.js');
require('./quests.js').register(app, accounts);
require('./progress.js').register(app, accounts);   // уровень, значки, промокоды, подарки монет
require('./cosmShop.js').register(app, accounts);  // косметика за монеты: шляпы, плащи, след, питомец
require('./social.js').register(app, accounts);    // репутация, зал славы, общий чат на главной
require('./story.js').register(app, accounts);
require('./arcadeServer.js').register(app, accounts); // мини-игры Arcade: рекорды и монеты за них
require('./achievements.js').register(app, accounts); // достижения: вехи с разовыми наградами
require('./reports.js').register(app, accounts);      // жалобы на игроков: кнопка в профиле и в списке игроков
/* Сезонные события (идея «easter eggs on events»): зимние/праздничные яйца
   на картах с монетами за находку. См. seasonEvent.js. */
require('./seasonEvent.js').register(app, accounts);

// адреса, на которые ссылается шапка сайта
// автоподбор комнаты: та, где сейчас больше всего игроков этого режима
// аватарка игрока: одна картинка на всех, отдаётся прямо из кода
const AVATAR_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMgAAADICAYAAACtWK6eAAACxElEQVR4nO3dQVIbQRAAQdn//7N996HAaHa3GzLPRKhjp2ukA4jXCwAAAAAAAAAAAAAAAAAAAAAAAAAAAH6WX08PwOvPJ37GOT3Eg7/fZ4L4iHO7iQd9nxNh/Mv5XcwDvt4VYfzLOV7k99MDfHN3xHHn6/w4bp5rPLmwzvQg7yDnPX2bP/3634pAzpqynFPmWE8g50xbymnzrCSQM6Yu49S51hAIBIG8b/otPX2+0QTyni3Lt2XOcQQCQSBft+1W3jbvCAKBIJCv2Xobb537MQKBIBAIAoEgkP+3/XP89vlvJRAIAoEgEAgCgSAQCAKBIBAIAoEgkP+3/Xunts9/K4FAEAgEgUAQyNds/Ry/de7HCASCQL5u2228bd4RBAJBIO/ZcitvmXMcgbxv+vJNn280gUAQyBlTb+mpc60hkHOmLeO0eVYSyFlTlnLKHOsJ5Lynl/Pp1/9WPMxr3fkdVM7yAt5BrnXX0orjIh7sfa54N3F+F/OA73ciFOd2Ew/6eZ8JxjkBAAAAAAAAAMB…