/* Brofist.online local runtime, часть 3: настоящие серверные модули — в браузере.
   В песочнице (offline.js, GitHub Pages) сервера нет, и раньше всё, что отвечает сервер, было
   переписано вручную и не целиком: смена ника, цвета, темы, друзья, папки карт, логи и т.д.
   просто не работали. Здесь те же файлы, что на сервере (accounts.js, maps.js, extras.js…),
   запускаются прямо на странице: файлы data/*.json живут в localStorage (поддельный fs),
   маршруты app.get/app.post отвечают на fetch страницы (поддельный express). Игрок песочницы —
   обычный аккаунт «Local Tester» с сессией, как после входа на настоящем сайте.
   Тут же панель песочницы: монеты, очки, боты в комнатах, права владельца, сброс. */
(function () {
  'use strict';
  if (window.BFOfflineServer || !window.BFOffline || !BFOffline.raw) return;
  var raw = BFOffline.raw;
  var LS = 'aibrofist.local.v2.';
  var ROOT = '/srv';
  var ME = 'Local Tester';

  function lsGet(k) { try { return localStorage.getItem(LS + k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(LS + k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(LS + k); } catch (e) {} }
  function sandbox() { try { return JSON.parse(lsGet('sandbox') || '{}') || {}; } catch (e) { return {}; } }
  function setSandbox(o) { lsSet('sandbox', JSON.stringify(o)); }

  /* ---------- Buffer: только то, что зовут модули (hex/base64/utf8) ---------- */
  function Buf(bytes) { var b = new Uint8Array(bytes); b.toString = bufToString; return b; }
  function bufToString(enc) {
    var s = '', i;
    if (enc === 'hex') { for (i = 0; i < this.length; i++) s += (this[i] < 16 ? '0' : '') + this[i].toString(16); return s; }
    for (i = 0; i < this.length; i++) s += String.fromCharCode(this[i]);
    if (enc === 'base64') return btoa(s);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }
  var Buffer = {
    from: function (v, enc) {
      var s = String(v), out = [], i;
      if (v && v.length !== undefined && typeof v !== 'string') return Buf(v);
      if (enc === 'hex') { for (i = 0; i + 1 < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16)); return Buf(out); }
      if (enc === 'base64') { var b = atob(s); for (i = 0; i < b.length; i++) out.push(b.charCodeAt(i)); return Buf(out); }
      var u = unescape(encodeURIComponent(s)); for (i = 0; i < u.length; i++) out.push(u.charCodeAt(i));
      return Buf(out);
    },
    isBuffer: function (b) { return b instanceof Uint8Array; },
    byteLength: function (s) { return Buffer.from(s).length; }
  };

  /* ---------- fs: файлы — ключи localStorage «vfs:<путь>» ----------
     builtin-карты каталога (490 шт., ~13 МБ) в localStorage НЕ помещаются
     (квота ~5 МБ): они лежат в памяти вкладки (memFs) и докачиваются с
     статики при каждом boot — браузер их кэширует. Хранимые данные
     (data/*.json) как раньше — в localStorage, но builtin-содержимое
     карт из data/maps.json при сохранении вырезается (его seed возвращает
     из memFs — см. maps.js seedBuiltin, ветка «refill» для пустых mapData). */
  var memFs = {};
  function isBuiltinPath(p) { return /\/builtinMaps\//.test(String(p)); }
  function stripBuiltinData(s) {
    try {
      var arr = JSON.parse(s);
      if (Array.isArray(arr)) {
        var ch = false;
        arr.forEach(function (m) { if (m && m.builtinVer && m.mapData) { m.mapData = ''; ch = true; } });
        if (ch) return JSON.stringify(arr);
      }
    } catch (e) {}
    return s;
  }
  function enoent(p) { var e = new Error('ENOENT: no such file ' + p); e.code = 'ENOENT'; return e; }
  function vfsKeys(prefix) {
    var out = [];
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf(LS + 'vfs:' + prefix) === 0) out.push(k.slice((LS + 'vfs:').length)); } } catch (e) {}
    return out;
  }
  var fs = {
    existsSync: function (p) { return Object.prototype.hasOwnProperty.call(memFs, String(p)) || lsGet('vfs:' + p) !== null || vfsKeys(p + '/').length > 0 || /\/(data|builtinMaps|logimg|abuse)$/.test(p); },
    mkdirSync: function () {},
    readFileSync: function (p, enc) {
      var v = Object.prototype.hasOwnProperty.call(memFs, String(p)) ? memFs[String(p)] : lsGet('vfs:' + p);
      if (v === null || v === undefined) throw enoent(p);
      if (v.indexOf('b64:') === 0) { var b = Buffer.from(v.slice(4), 'base64'); return enc ? b.toString(enc) : b; }
      return enc ? v : Buffer.from(v);
    },
    writeFileSync: function (p, data) {
      p = String(p);
      var val = data instanceof Uint8Array ? 'b64:' + bufToString.call(data, 'base64') : String(data);
      if (isBuiltinPath(p)) { memFs[p] = val; return; }        // builtin-карты: только память
      if (/(^|\/)\.?maps\.json(\.|$)/.test(p)) val = stripBuiltinData(val); // builtin mapData в хранилище не пишем
      lsSet('vfs:' + p, val);
    },
    renameSync: function (a, b) {
      a = String(a); b = String(b);
      if (isBuiltinPath(a) || isBuiltinPath(b)) { if (isBuiltinPath(a)) { memFs[b] = memFs[a]; delete memFs[a]; } return; }
      var v = lsGet('vfs:' + a); if (v === null) throw enoent(a); lsSet('vfs:' + b, v); lsDel('vfs:' + a);
    },
    unlinkSync: function (p) { p = String(p); if (isBuiltinPath(p)) { delete memFs[p]; return; } lsDel('vfs:' + p); },
    readdirSync: function (d) {
      var seen = {};
      vfsKeys(d + '/').forEach(function (k) { seen[k.slice(d.length + 1).split('/')[0]] = 1; });
      Object.keys(memFs).forEach(function (k) { if (k.indexOf(d + '/') === 0) seen[k.slice(d.length + 1).split('/')[0]] = 1; });
      return Object.keys(seen);
    },
    statSync: function (p) { return { mtimeMs: Date.now(), size: ((Object.prototype.hasOwnProperty.call(memFs, String(p)) ? memFs[String(p)] : lsGet('vfs:' + p)) || '').length, isDirectory: function () { return false; }, isFile: function () { return true; } }; }
  };
  var pathMod = {
    sep: '/',
    join: function () {
      var parts = [].slice.call(arguments).join('/').split('/'), out = [];
      parts.forEach(function (s, i) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); else if (i === 0 && s === '') out.push(''); });
      var r = out.join('/'); return r.charAt(0) === '/' ? r : (r ? r : '.');
    },
    dirname: function (p) { return String(p).replace(/\/[^/]*$/, '') || '/'; },
    basename: function (p, ext) { var b = String(p).split('/').pop(); return ext && b.slice(-ext.length) === ext ? b.slice(0, -ext.length) : b; },
    extname: function (p) { var m = /\.[^./]*$/.exec(String(p)); return m ? m[0] : ''; },
    resolve: function () { return pathMod.join.apply(null, arguments); }
  };
  function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Buf(a); }
  // пароли в песочнице не нужны всерьёз: стойкий scrypt заменён простой свёрткой той же длины
  function fakeScrypt(pw, salt, len) {
    var s = String(pw) + '|' + String(salt), out = [], h = 2166136261;
    for (var i = 0; i < (len || 32); i++) { for (var j = 0; j < s.length; j++) h = Math.imul(h ^ s.charCodeAt(j) ^ i, 16777619); out.push(h & 255); }
    return Buf(out);
  }
  var cryptoMod = {
    randomBytes: rnd,
    scryptSync: fakeScrypt,
    timingSafeEqual: function (a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; },
    createHash: function () { var s = ''; var h = { update: function (v) { s += String(v); return h; }, digest: function (enc) { return fakeScrypt(s, 'h', 32).toString(enc || 'hex'); } }; return h; },
    randomUUID: function () { return rnd(16).toString('hex'); }
  };
  var osMod = { loadavg: function () { return [0, 0, 0]; }, cpus: function () { return [{}]; }, totalmem: function () { return 1e9; }, freemem: function () { return 5e8; }, uptime: function () { return 1; } };

  /* ---------- таймеры модулей: .unref() как в node, и отложенные сохранения не теряются при уходе ---------- */
  var pending = {};
  function tm(id) { return { _id: id, unref: function () { return this; }, ref: function () { return this; }, hasRef: function () { return false; } }; }
  function mSetTimeout(fn, ms) {
    var args = [].slice.call(arguments, 2), id = setTimeout(function () { delete pending[id]; fn.apply(null, args); }, ms);
    pending[id] = function () { fn.apply(null, args); };
    return tm(id);
  }
  function mClearTimeout(t) { var id = t && t._id !== undefined ? t._id : t; clearTimeout(id); delete pending[id]; }
  function mSetInterval(fn, ms) { return tm(setInterval(fn, ms)); }
  function mClearInterval(t) { clearInterval(t && t._id !== undefined ? t._id : t); }
  function flush() { Object.keys(pending).forEach(function (id) { var f = pending[id]; delete pending[id]; clearTimeout(+id); try { f(); } catch (e) {} }); }
  addEventListener('pagehide', flush);
  addEventListener('beforeunload', flush);

  /* ---------- express: маршруты по методу и пути (с :параметрами) ---------- */
  var routes = [];
  function addRoute(method) {
    return function (p) {
      var fns = [].slice.call(arguments, 1);
      if (typeof p !== 'string') return;
      var names = [], re = new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:(\w+)/g, function (_, n) { names.push(n); return '([^/]+)'; }) + '$');
      routes.push({ method: method, re: re, names: names, fns: fns.filter(function (f) { return typeof f === 'function'; }) });
    };
  }
  var app = { get: addRoute('GET'), post: addRoute('POST'), all: addRoute('ALL'), put: addRoute('PUT'), delete: addRoute('DELETE'),
    use: function () {}, set: function () {}, locals: {} };

  function sid() { return lsGet('sid') || ''; }
  function handle(path, sp, method, data) {
    for (var i = 0; i < routes.length; i++) {
      var r = routes[i], m = (r.method === method || r.method === 'ALL') && r.re.exec(path);
      if (m) return run(r, m, path, sp, method, data);
    }
    return null;
  }
  function run(r, m, path, sp, method, data) {
    return new Promise(function (resolve) {
      var params = {}; r.names.forEach(function (n, i) { params[n] = decodeURIComponent(m[i + 1]); });
      var query = {}; sp.forEach(function (v, k) { query[k] = v; });
      var headers = { cookie: sid() ? 'sid=' + sid() : '', host: location.host, 'user-agent': navigator.userAgent };
      var req = { method: method, path: path, url: path + (sp.toString() ? '?' + sp : ''), originalUrl: path, query: query, body: data || {}, params: params,
        headers: headers, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' }, connection: { remoteAddress: '127.0.0.1' },
        get: function (h) { return headers[String(h).toLowerCase()]; } };
      var hdr = {}, status = 200, done = false;
      function finish(body, type) {
        if (done) return; done = true;
        var c = hdr['set-cookie']; (Array.isArray(c) ? c : c ? [c] : []).forEach(function (s) {
          var mm = /^sid=([^;]*)/.exec(s); if (!mm) return;
          if (!mm[1] || /Max-Age=0/i.test(s)) lsDel('sid'); else lsSet('sid', mm[1]);
        });
        // картинки Logs и файлы Admin Abuse лежат в «файлах» localStorage — статики /logimg/ и /abusefile/
        // на хостинге нет, отдаём их прямо в ответе
        if (typeof body === 'string' && /\/(logimg|abusefile)\//.test(body)) body = body.replace(/\/(logimg|abusefile)\/([A-Za-z0-9._-]+)/g, function (all, dir, f) {
          var v = lsGet('vfs:' + ROOT + '/data/' + (dir === 'logimg' ? 'logimg' : 'abuse') + '/' + f); if (v === null) return all;
          var ext = (/\.(\w+)$/.exec(f) || [0, 'png'])[1].toLowerCase();
          var mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' }[ext] || 'image/' + ext;
          return 'data:' + mime + ';base64,' + (v.indexOf('b64:') === 0 ? v.slice(4) : btoa(v));
        });
        resolve(new Response(body, { status: status, headers: { 'Content-Type': type || 'application/json' } }));
      }
      var res = { req: req, locals: {},
        status: function (c) { status = c; return res; }, sendStatus: function (c) { status = c; finish(''); return res; },
        set: function (k, v) { if (typeof k === 'object') Object.keys(k).forEach(function (x) { hdr[x.toLowerCase()] = k[x]; }); else hdr[String(k).toLowerCase()] = v; return res; },
        setHeader: function (k, v) { hdr[String(k).toLowerCase()] = v; return res; }, header: function (k, v) { return res.set(k, v); },
        getHeader: function (k) { return hdr[String(k).toLowerCase()]; }, type: function () { return res; }, cookie: function () { return res; },
        json: function (d) { finish(JSON.stringify(d === undefined ? null : d)); return res; },
        send: function (d) { if (d && typeof d === 'object') return res.json(d); finish(String(d == null ? '' : d), 'text/plain'); return res; },
        end: function (d) { finish(d == null ? '' : String(d), 'text/plain'); return res; },
        redirect: function (a, b) { var to = b || a; finish(JSON.stringify({ status: 'redirect', url: to })); return res; },
        sendFile: function () { status = 404; finish('Not found', 'text/plain'); return res; } };
      var k = 0;
      function next(err) {
        if (err) { status = 500; return finish(JSON.stringify({ status: 'error', message: String(err.message || err) })); }
        var f = r.fns[k++]; if (!f) return finish(JSON.stringify({ status: 'error', message: 'Not found' }));
        try { f(req, res, next); } catch (e) { console.error('[offline server]', path, e); next(e); }
      }
      next();
    });
  }

  /* ---------- модули сервера: исходники грузим разом, require — синхронно из кэша ---------- */
  var FILES = ['accounts', 'maps', 'ranks', 'quests', 'themes', 'extras', 'messages', 'notifications', 'clans',
               'userSkins', 'skins', 'skinPresets', 'dailyRewards', 'dailyChallenge', 'serversInfo', 'fsAtomic', 'abuse', 'progress', 'cosmShop', 'social',
               'supporters',
               'arcadeServer', 'achievements', 'reports', 'seasonEvent'];
  /* только карты оригинала (см. maps.js, scripts/fetch_hs_sb_maps.py и
     scripts/convert_orig_batch.py): все карты пряток и песочницы оригинала
     + небольшие карты «Приключения» для офлайна */
          var BUILTIN = ['adv_orig_1', 'sb_orig_1', 'sb_orig_2', 'sb_orig_3', 'sb_orig_4', 'sb_orig_5',
    'sb_orig_6', 'adv_orig_2', 'hs_orig_1', 'sb_orig_7', 'sb_orig_8', 'hs_orig_2',
    'adv_orig_3', 'adv_orig_4', 'sb_orig_9', 'adv_orig_5', 'sb_orig_10', 'sb_orig_11',
    'sb_orig_12', 'adv_orig_6', 'adv_orig_7', 'adv_orig_8', 'adv_orig_9', 'adv_orig_10',
    'adv_orig_11', 'sb_orig_13', 'sb_orig_14', 'adv_orig_12', 'adv_orig_13', 'adv_orig_14',
    'adv_orig_15', 'adv_orig_16', 'adv_orig_17', 'adv_orig_18', 'adv_orig_19', 'hs_orig_3',
    'adv_orig_20', 'adv_orig_21', 'adv_orig_22', 'adv_orig_23', 'sb_orig_15', 'sb_orig_16',
    'sb_orig_17', 'sb_orig_18', 'sb_orig_19', 'sb_orig_20', 'sb_orig_21', 'adv_orig_24',
    'adv_orig_25', 'adv_orig_26', 'sb_orig_22', 'sb_orig_23', 'sb_orig_24', 'sb_orig_25',
    'adv_orig_27', 'adv_orig_28', 'adv_orig_29', 'sb_orig_26', 'adv_orig_30', 'adv_orig_31',
    'sb_orig_27', 'adv_orig_32', 'adv_orig_33', 'adv_orig_34', 'adv_orig_35', 'adv_orig_36',
    'adv_orig_37', 'adv_orig_38', 'adv_orig_39', 'sb_orig_28', 'sb_orig_29', 'sb_orig_30',
    'adv_orig_40', 'sb_orig_31', 'sb_orig_32', 'sb_orig_33', 'sb_orig_34', 'adv_orig_41',
    'adv_orig_42', 'adv_orig_43', 'hs_orig_4', 'adv_orig_44', 'sb_orig_35', 'adv_orig_45',
    'sb_orig_36', 'adv_orig_46', 'adv_orig_47', 'sb_orig_37', 'sb_orig_38', 'sb_orig_39',
    'sb_orig_40', 'sb_orig_41', 'adv_orig_48', 'adv_orig_49', 'sb_orig_42', 'adv_orig_50',
    'adv_orig_51', 'adv_orig_52', 'adv_orig_53', 'adv_orig_54', 'adv_orig_55', 'sb_orig_43',
    'adv_orig_56', 'adv_orig_57', 'adv_orig_58', 'adv_orig_59', 'adv_orig_60', 'sb_orig_44',
    'sb_orig_45', 'hs_orig_5', 'adv_orig_61', 'adv_orig_62', 'sb_orig_46', 'adv_orig_63',
    'adv_orig_64', 'adv_orig_65', 'adv_orig_66', 'adv_orig_67', 'adv_orig_68', 'sb_orig_47',
    'adv_orig_69', 'adv_orig_70', 'adv_orig_71', 'adv_orig_72', 'adv_orig_73', 'adv_orig_74',
    'sb_orig_48', 'adv_orig_75', 'adv_orig_76', 'adv_orig_77', 'adv_orig_78', 'adv_orig_79',
    'sb_orig_49', 'adv_orig_80', 'sb_orig_50', 'sb_orig_51', 'adv_orig_81', 'sb_orig_52',
    'adv_orig_82', 'adv_orig_83', 'sb_orig_53', 'sb_orig_54', 'hs_orig_6', 'sb_orig_55',
    'adv_orig_84', 'hs_orig_7', 'adv_orig_85', 'hs_orig_8', 'hs_orig_9', 'hs_orig_10',
    'sb_orig_56', 'adv_orig_86', 'sb_orig_57', 'adv_orig_87', 'hs_orig_11', 'sb_orig_58',
    'sb_orig_59', 'adv_orig_88', 'sb_orig_60', 'sb_orig_61', 'sb_orig_62', 'sb_orig_63',
    'hs_orig_12', 'adv_orig_89', 'sb_orig_64', 'adv_orig_90', 'adv_orig_91', 'adv_orig_92',
    'adv_orig_93', 'adv_orig_94', 'adv_orig_95', 'adv_orig_96', 'adv_orig_97', 'adv_orig_98',
    'adv_orig_99', 'adv_orig_100', 'adv_orig_101', 'adv_orig_102', 'adv_orig_103',
    'sb_orig_65', 'adv_orig_104', 'adv_orig_105', 'sb_orig_66', 'adv_orig_106', 'adv_orig_107',
    'adv_orig_108', 'adv_orig_109', 'adv_orig_110', 'adv_orig_111', 'adv_orig_112',
    'adv_orig_113', 'adv_orig_114', 'adv_orig_115', 'adv_orig_116', 'adv_orig_117',
    'adv_orig_118', 'adv_orig_119', 'adv_orig_120', 'adv_orig_121', 'adv_orig_122',
    'adv_orig_123', 'adv_orig_124', 'adv_orig_125', 'adv_orig_126', 'adv_orig_127',
    'adv_orig_128', 'adv_orig_129', 'adv_orig_130', 'adv_orig_131', 'adv_orig_132',
    'adv_orig_133', 'adv_orig_134', 'adv_orig_135', 'adv_orig_136', 'adv_orig_137',
    'adv_orig_138', 'adv_orig_139', 'adv_orig_140', 'adv_orig_141', 'adv_orig_142',
    'adv_orig_143', 'adv_orig_144', 'adv_orig_145', 'adv_orig_146', 'adv_orig_147',
    'adv_orig_148', 'adv_orig_149', 'adv_orig_150', 'adv_orig_151', 'adv_orig_152',
    'adv_orig_153', 'adv_orig_154', 'adv_orig_155', 'adv_orig_156', 'adv_orig_157',
    'adv_orig_158', 'adv_orig_159', 'adv_orig_160', 'adv_orig_161', 'adv_orig_162',
    'adv_orig_163', 'adv_orig_164', 'adv_orig_165', 'adv_orig_166', 'adv_orig_167',
    'adv_orig_168', 'adv_orig_169', 'adv_orig_170', 'adv_orig_171', 'adv_orig_172',
    'adv_orig_173', 'adv_orig_174', 'adv_orig_175', 'adv_orig_176', 'adv_orig_177',
    'adv_orig_178', 'adv_orig_179', 'adv_orig_180', 'adv_orig_181', 'adv_orig_182',
    'adv_orig_183', 'adv_orig_184', 'adv_orig_185', 'adv_orig_186', 'adv_orig_187',
    'adv_orig_188', 'adv_orig_189', 'adv_orig_190', 'adv_orig_191', 'adv_orig_192',
    'adv_orig_193', 'adv_orig_194', 'adv_orig_195', 'adv_orig_196', 'adv_orig_197',
    'adv_orig_198', 'adv_orig_199', 'adv_orig_200', 'adv_orig_201', 'adv_orig_202',
    'adv_orig_203', 'adv_orig_204', 'adv_orig_205', 'adv_orig_206', 'adv_orig_207',
    'adv_orig_208', 'adv_orig_209', 'adv_orig_210', 'adv_orig_211', 'adv_orig_212',
    'adv_orig_213', 'adv_orig_214', 'adv_orig_215', 'adv_orig_216', 'adv_orig_217',
    'adv_orig_218', 'adv_orig_219', 'adv_orig_220', 'adv_orig_221', 'adv_orig_222',
    'adv_orig_223', 'adv_orig_224', 'adv_orig_225', 'adv_orig_226', 'adv_orig_227',
    'adv_orig_228', 'hs_orig_13', 'sb_orig_67', 'adv_orig_229', 'sb_orig_68', 'adv_orig_230',
    'adv_orig_231', 'adv_orig_232', 'adv_orig_233', 'adv_orig_234', 'adv_orig_235',
    'adv_orig_236', 'adv_orig_237', 'adv_orig_238', 'adv_orig_239', 'adv_orig_240',
    'adv_orig_241', 'adv_orig_242', 'adv_orig_243', 'adv_orig_244', 'adv_orig_245',
    'adv_orig_246', 'adv_orig_247', 'adv_orig_248', 'adv_orig_249', 'sb_orig_69',
    'adv_orig_250', 'hs_orig_14', 'adv_orig_251', 'adv_orig_252', 'adv_orig_253',
    'adv_orig_254', 'adv_orig_255', 'adv_orig_256', 'adv_orig_257', 'adv_orig_258',
    'sb_orig_70', 'adv_orig_259', 'adv_orig_260', 'adv_orig_261', 'adv_orig_262',
    'adv_orig_263', 'adv_orig_264', 'adv_orig_265', 'adv_orig_266', 'adv_orig_267',
    'adv_orig_268', 'adv_orig_269', 'adv_orig_270', 'adv_orig_271', 'adv_orig_272',
    'adv_orig_273', 'adv_orig_274', 'adv_orig_275', 'adv_orig_276', 'adv_orig_277',
    'adv_orig_278', 'adv_orig_279', 'adv_orig_280', 'adv_orig_281', 'adv_orig_282',
    'adv_orig_283', 'adv_orig_284', 'sb_orig_71', 'sb_orig_72', 'sb_orig_73', 'adv_orig_285',
    'adv_orig_286', 'adv_orig_287', 'adv_orig_288', 'adv_orig_289', 'adv_orig_290',
    'sb_orig_74', 'adv_orig_291', 'adv_orig_292', 'adv_orig_293', 'adv_orig_294', 'sb_orig_75',
    'adv_orig_295', 'adv_orig_296', 'sb_orig_76', 'adv_orig_297', 'sb_orig_77', 'adv_orig_298',
    'adv_orig_299', 'adv_orig_300', 'sb_orig_78', 'adv_orig_301', 'adv_orig_302',
    'adv_orig_303', 'adv_orig_304', 'adv_orig_305', 'adv_orig_306', 'adv_orig_307',
    'adv_orig_308', 'adv_orig_309', 'adv_orig_310', 'adv_orig_311', 'adv_orig_312',
    'adv_orig_313', 'hs_orig_15', 'adv_orig_314', 'hs_orig_16', 'adv_orig_315', 'adv_orig_316',
    'adv_orig_317', 'adv_orig_318', 'adv_orig_319', 'adv_orig_320', 'adv_orig_321',
    'adv_orig_322', 'adv_orig_323', 'adv_orig_324', 'adv_orig_325', 'sb_orig_79',
    'adv_orig_326', 'adv_orig_327', 'adv_orig_328', 'adv_orig_329', 'sb_orig_80',
    'adv_orig_330', 'sb_orig_81', 'adv_orig_331', 'adv_orig_332', 'adv_orig_333',
    'adv_orig_334', 'adv_orig_335', 'adv_orig_336', 'sb_orig_82', 'adv_orig_337',
    'adv_orig_338', 'sb_orig_83', 'adv_orig_339', 'adv_orig_340', 'adv_orig_341',
    'adv_orig_342', 'adv_orig_343', 'sb_orig_84', 'adv_orig_344', 'sb_orig_85', 'adv_orig_345',
    'adv_orig_346', 'adv_orig_347', 'adv_orig_348', 'adv_orig_349', 'adv_orig_350',
    'adv_orig_351', 'adv_orig_352', 'adv_orig_353', 'adv_orig_354', 'adv_orig_355',
    'sb_orig_86', 'adv_orig_356', 'adv_orig_357', 'adv_orig_358', 'adv_orig_359',
    'adv_orig_360', 'adv_orig_361', 'adv_orig_362', 'adv_orig_363', 'adv_orig_364',
    'adv_orig_365', 'adv_orig_366', 'adv_orig_367', 'adv_orig_368', 'adv_orig_369',
    'adv_orig_370', 'adv_orig_371', 'adv_orig_372', 'adv_orig_373', 'adv_orig_374',
    'adv_orig_375', 'adv_orig_376', 'adv_orig_377', 'adv_orig_378', 'sb_orig_87',
    'adv_orig_379', 'adv_orig_380', 'adv_orig_381', 'adv_orig_382', 'adv_orig_383',
    'adv_orig_384', 'sb_orig_88', 'adv_orig_385', 'adv_orig_386'];
  var src = {}, cache = {};
  function env() {
    var sb = sandbox();
    // права владельца — у того аккаунта песочницы, за который сейчас играешь.
    // Включены по умолчанию: владелец сайта пока — Local Tester (игрок
    // попросил «сделай пока его владельцем», см. задачу про скины на проверку).
    // В панели песочницы флаг можно выключить — тогда sb.owner === false.
    return { OWNER_NAME: 'System', OWNER_ALIASES: 'System,Brofist.online,Local Tester' + (sb.owner !== false ? ',' + (lsGet('meName') || ME) : ''), NODE_ENV: 'sandbox', PASSWORD_AUTH: '1' };
  }
  var proc = { env: env(), cwd: function () { return ROOT; }, on: function () {}, nextTick: function (f) { Promise.resolve().then(f); }, platform: 'browser', memoryUsage: function () { return { rss: 0, heapUsed: 0 }; }, uptime: function () { return 1; } };
  var STUB = {
    './discordAuth.js': { exchangeCode: function () { return Promise.reject(new Error('Discord is not available in the sandbox')); }, fetchProfile: function () { return Promise.reject(new Error('Discord is not available in the sandbox')); } },
    './discordApi.js': { api: function () { return Promise.reject(new Error('offline')); } },
    './discordBot.js': {}
  };
  function req(name) {
    if (name === 'fs') return fs; if (name === 'path') return pathMod; if (name === 'crypto') return cryptoMod; if (name === 'os') return osMod;
    if (STUB[name]) return STUB[name];
    var n = String(name).replace(/^\.\//, '').replace(/\.js$/, '');
    if (cache[n]) return cache[n].exports;
    if (!src[n]) throw new Error('offline server: no module ' + name);
    var m = { exports: {} }; cache[n] = m;
    new Function('module', 'exports', 'require', 'process', '__dirname', '__filename', 'Buffer', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'global',   // eslint-disable-line no-new-func
      src[n] + '\n//# sourceURL=offline-server/' + n + '.js')(m, m.exports, req, proc, ROOT, ROOT + '/' + n + '.js', Buffer, mSetTimeout, mClearTimeout, mSetInterval, mClearInterval, function (f) { return mSetTimeout(f, 0); }, window);
    return m.exports;
  }
  function fetchText(f) { return raw(f, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); }); }

  var acc = null;
  /* первая загрузка: игрок песочницы (монеты и очки из прежней песочницы), пара соседей для друзей
     и поиска, карты прежней песочницы — в каталог настоящего maps.js */
  function seed() {
    var usersFile = ROOT + '/data/users.json';
    var legacy = BFOffline.legacyUser ? BFOffline.legacyUser() : {};
    if (lsGet('vfs:' + usersFile) === null) {
      var t = Date.now(), users = {}, s = rnd(32).toString('hex');
      var mk = function (name, o) { users[name.toLowerCase()] = Object.assign({ name: name, joined: t - 864e5 * 30, coins: 0, score: 0, hsScore: 0, friends: [], incoming: [], outgoing: [], avatar: '0', about: '' }, o || {}); };
      mk(ME, { joined: t, coins: Number(legacy.coins) || 0, score: Number(legacy.score) || 0, hsScore: Number(legacy.hsScore) || 0, about: legacy.bio || '' });
      mk('Local Bot', { coins: 340, score: 120, hsScore: 60, about: 'A sample player of the sandbox.' });
      mk('Test Pilot', { coins: 90, score: 45, about: 'Another sample player.' });
      mk('Sample Boss', { coins: 800, score: 80, hsScore: 200 });
      var sessions = {}; sessions[s] = { name: ME, created: t, seen: t };
      fs.writeFileSync(usersFile, JSON.stringify({ users: users, sessions: sessions }));
      lsSet('sid', s);
    }
    var mapsFile = ROOT + '/data/maps.json';
    if (lsGet('vfs:' + mapsFile) === null) {
      var old = (BFOffline.legacyMaps ? BFOffline.legacyMaps() : []).map(function (m) {
        // без created: иначе maps.js засчитал бы их как свежие публикации и записал «награду» в журнал монет
        return { mapName: m.mapName, author: m.author, mapType: m.mapType, date: m.date || Date.now(),
          mapData: typeof m.mapData === 'string' ? m.mapData : JSON.stringify(m.mapData), rating: 0, votes: {}, boostLikes: 0, boostDislikes: 0, inGameModes: [] };
      });
      fs.writeFileSync(mapsFile, JSON.stringify(old));
    }
  }

  /* Починка песочниц, созданных раньше: тестовые карты были записаны на Local Tester с датой
     публикации — maps.js добавлял за них по 10 монет в «Today/This Week» (лидерборд, профиль),
     хотя на баланс они не приходили. Возвращаем их автору «Local Test» и убираем эти записи. */
  var SAMPLE = ['Local Race Lab', 'Local Race Playground', 'Local Hide-and-Seek Lab', 'Local Hide-and-Seek Playground'];
  function repairSamples() {
    var mf = ROOT + '/data/maps.json', cf = ROOT + '/data/coinlog.json', list, log;
    try { list = JSON.parse(lsGet('vfs:' + mf) || 'null'); } catch (e) { return; }
    if (!Array.isArray(list)) return;
    var stamps = {}, changed = false;
    list.forEach(function (m) {
      if (SAMPLE.indexOf(m.mapName) === -1 || m.author === 'Local Test') return;
      if (m.created) stamps[m.created] = String(m.author).toLowerCase();
      m.author = 'Local Test'; delete m.created; changed = true;
    });
    if (!changed) return;
    fs.writeFileSync(mf, JSON.stringify(list));
    try { log = JSON.parse(lsGet('vfs:' + cf) || '[]'); } catch (e) { log = []; }
    fs.writeFileSync(cf, JSON.stringify(log.filter(function (e) { return !(e && stamps[e.at] === String(e.name).toLowerCase() && e.amount === 10); })));
  }

  function boot() {
    seed();
    repairSamples();
    acc = req('accounts');
    var cleanText = function (v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f​-‏‪-‮]/g, '').slice(0, max); };
    acc.register(app);
    req('maps').register(app, acc.currentUser, acc, cleanText);
    req('ranks').register(app, acc.currentUser, acc);
    req('userSkins').register(app, acc);
    req('messages').register(app, acc);
    req('clans').register(app, acc);
    req('themes').register(app, acc);
    req('notifications').register(app, acc);
    req('abuse').register(app, acc);                 // Admin Abuse владельца: погода, монеты с неба, картинки и музыка
    req('extras').register(app, acc);
    req('dailyRewards').register(app, acc);
    req('dailyChallenge').register(app, acc);        // ежедневный челлендж — тот же модуль, что на сайте
    req('quests').register(app, acc);
    req('arcadeServer').register(app, acc);          // мини-игры Arcade: те же рекорды и монеты, что на сайте
    req('achievements').register(app, acc);          // достижения
    req('reports').register(app, acc);               // жалобы на игроков (панель владельца их читает)
    req('progress').register(app, acc);              // уровень, значки, промокоды, подарки монет
    req('supporters').register(app, acc);            // ULTRA BRO (фото-идея IMG_3193) — статус и список supporters
    req('cosmShop').register(app, acc);
    req('social').register(app, acc);
    req('seasonEvent').register(app, acc);           // сезонные яйца — те же окна событий, что на сайте
    req('serversInfo').register(app, { snapshot: snapshot, extra: function () { return { maps: req('maps').allMaps().length, accounts: Object.keys(acc.getDb().users).length, discord: null }; } });
    // вышел из аккаунта — остаёшься гостем, как на сайте; войти снова — окно входа (account.js) или TestPanel
  }
  // входим под последним ником игрока песочницы (после смены ника — под новым), иначе — Local Tester
  function login() {
    var db = acc.getDb(), s = rnd(32).toString('hex'), t = Date.now(), last = lsGet('meName');
    var name = last && db.users[last.toLowerCase()] ? db.users[last.toLowerCase()].name : ME;
    if (!db.users[name.toLowerCase()]) db.users[name.toLowerCase()] = { name: name, joined: t, coins: 0, score: 0, hsScore: 0, friends: [], incoming: [], outgoing: [], avatar: '0' };
    db.sessions[s] = { name: name, created: t, seen: t };
    lsSet('sid', s); acc.save(); flush();
  }
  // Servers и Discord: в песочнице одна комната — та, где сейчас идёт игра на этой странице
  function snapshot() {
    var r = window.BFOffline && BFOffline.liveRoom && BFOffline.liveRoom();
    return { rooms: r ? [r] : [], sockets: r ? r.players : 0 };
  }

  /* ядро каталога — качаем ДО boot: все прятки + первые песочницы + первые
     «Приключения» (комнатные режимы выбирают карту из уже скачанных).
     Остальной каталог (~10 МБ, adv_orig_31..386 и sb_orig_21..88) докачивается
     в фоне партиями по 8 карт с пересидом maps.js — builtin-файлы идут
     с обычным HTTP-кэшем браузера, в localStorage не пишутся (квота). */
  function numOf(b, pre) { var m = new RegExp(pre + '_orig_(\\d+)$').exec(b); return m ? +m[1] : 0; }
  var CORE = BUILTIN.filter(function (b) { return b.indexOf('hs_orig_') === 0; })
    .concat(BUILTIN.filter(function (b) { return b.indexOf('sb_orig_') === 0 && numOf(b, 'sb') <= 20; }))
    .concat(BUILTIN.filter(function (b) { return b.indexOf('adv_orig_') === 0 && numOf(b, 'adv') <= 30; }));
  var REST = BUILTIN.filter(function (b) { return CORE.indexOf(b) === -1; });
  function fetchMap(b) {
    return raw('builtinMaps/' + b + '.json').then(function (r) {
      if (!r.ok) throw new Error('builtinMaps/' + b + ' ' + r.status);
      return r.text();
    }).then(function (t) {
      fs.writeFileSync(ROOT + '/builtinMaps/' + b + '.json', t);
      return true;
    }, function () { return false; });
  }
  var ready = Promise.all(FILES.map(function (f) { return fetchText(f + '.js').then(function (t) { src[f] = t; }); })
    .concat(CORE.map(fetchMap)))
    .then(boot)
    .then(function () {
      var mapsApi = null;
      try { mapsApi = req('maps'); } catch (e) {}
      var i = 0;
      (function chunk() {
        var batch = REST.slice(i, i + 8); i += 8;
        if (!batch.length) return;
        Promise.all(batch.map(fetchMap)).then(function (got) {
          if (mapsApi && got.some(Boolean)) { try { mapsApi.seed(); } catch (e) {} }
          setTimeout(chunk, 60);
        });
      })();
      return true;
    }, function (e) { console.warn('[offline server] not started, using the simple local API:', e && e.message); routes = []; return false; });

  var lastName = null;
  function me() {
    if (!acc) return null;
    var u = acc.currentUser({ headers: { cookie: 'sid=' + sid() } });
    if (u && u.name !== lastName) { lastName = u.name; lsSet('meName', u.name); }
    return u || null;
  }

  window.BFOfflineServer = {
    ready: ready,
    handle: handle,
    routes: function () { return routes.map(function (r) { return r.method + ' ' + r.re.source; }); },
    me: me,
    acc: function () { return acc; },
    maps: function () { return acc ? req('maps') : null; },
    save: function () { if (acc) acc.save(); flush(); },
    login: login,
    playAs: function (n) { return playAs(n); },
    createAccount: function (n) { return createAccount(n); },
    sandbox: sandbox,
    setSandbox: setSandbox
  };

  /* ---------- аккаунты песочницы: сколько угодно, вход за любой ---------- */
  function playAs(name) {
    var db = acc.getDb(), u = db.users[String(name).toLowerCase()];
    if (!u) return false;
    var s2 = rnd(32).toString('hex'), t = Date.now();
    db.sessions[s2] = { name: u.name, created: t, seen: t };
    lsSet('sid', s2); lsSet('meName', u.name); acc.save(); flush();
    return true;
  }
  function createAccount(name) {
    name = String(name || '').trim();
    var bad = acc.checkName(name);
    if (bad) return bad;
    var db = acc.getDb();
    if (db.users[name.toLowerCase()]) return 'Username «' + name + '» is already taken';
    db.users[name.toLowerCase()] = { name: name, joined: Date.now(), coins: 0, score: 0, hsScore: 0, friends: [], incoming: [], outgoing: [], avatar: '0', about: '' };
    acc.save(); flush();
    return null;
  }
  function deleteAccount(name) {
    var db = acc.getDb(), k = String(name).toLowerCase();
    delete db.users[k];
    Object.keys(db.sessions).forEach(function (sid2) { var x = db.sessions[sid2]; if (String(x && x.name || x).toLowerCase() === k) delete db.sessions[sid2]; });
    Object.values(db.users).forEach(function (u) { ['friends', 'incoming', 'outgoing'].forEach(function (f) { u[f] = (u[f] || []).filter(function (n) { return String(n).toLowerCase() !== k; }); }); });
    acc.save(); flush();
  }

  /* ---------- панель песочницы: три вкладки — аккаунт, игра, владелец ---------- */
  function panel() {
    if (document.getElementById('bfSandboxBtn') || !document.body) return;
    var css = document.createElement('style');
    css.textContent =
      '#bfSandboxBtn{position:fixed;left:50%;transform:translateX(-50%);bottom:10px;z-index:2147483000;background:#000000;color:#fff;border:0;border-radius:0;' +
      'padding:8px 14px;font:600 12px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);opacity:.88;touch-action:none}' +
      '#bfSandboxBtn:hover{opacity:1}' +
      // на телефоне — маленький круглый значок, чтобы не закрывать страницу
      '@media (max-width:700px){#bfSandboxBtn{font-size:0;width:34px;height:34px;padding:0;opacity:.7}#bfSandboxBtn::before{content:"\\2699";font-size:17px}}' +
      '#bfSandbox{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483001;width:380px;max-width:calc(100vw - 24px);max-height:calc(100vh - 40px);' +
      'display:none;flex-direction:column;background:#fff;color:#000000;border:1px solid #dcdcdc;border-radius:0;box-shadow:0 20px 60px rgba(0,0,0,.3);font:13px/1.35 system-ui,sans-serif}' +
      '#bfSandbox.open{display:flex}' +
      '#bfSandbox .sbHead{display:flex;align-items:center;gap:8px;padding:14px 16px 0}#bfSandbox .sbHead b{font-size:15px;flex:1}' +
      '#bfSandbox .sbX{border:0;background:#f3f4f6;width:28px;height:28px;border-radius:0;cursor:pointer;font-size:16px;line-height:1;color:#333333}' +
      '#bfSandbox .sbTabs{display:flex;gap:4px;padding:10px 16px 0}' +
      '#bfSandbox .sbTab{flex:1;border:0;background:#f3f4f6;color:#4d4d4d;padding:7px 0;border-radius:0;cursor:pointer;font:600 12.5px system-ui,sans-serif}' +
      '#bfSandbox .sbTab.on{background:#000000;color:#fff}' +
      '#bfSandbox .sbBody{padding:12px 16px 16px;overflow:auto}' +
      '#bfSandbox .sbCard{border:1px solid #f0f0f0;border-radius:0;padding:10px 12px;margin-bottom:10px}' +
      '#bfSandbox .sbTitle{font-weight:700;font-size:12px;color:#595959;text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px}' +
      '#bfSandbox .sbRow{display:flex;gap:6px;align-items:center;margin:6px 0}#bfSandbox .sbRow>span{min-width:92px;font-weight:600}' +
      '#bfSandbox input[type=number],#bfSandbox input[type=text]{flex:1;min-width:0;padding:7px 9px;border:1px solid #d1d5db;border-radius:0;font:inherit;background:#fff;color:#000000}' +
      '#bfSandbox input[type=range]{flex:1}' +
      '#bfSandbox button.b{padding:7px 11px;border:1px solid #d1d5db;background:#f5f5f5;border-radius:0;cursor:pointer;font:600 12px system-ui,sans-serif;color:#000000;white-space:nowrap}' +
      '#bfSandbox button.b:hover{background:#eef2f7}#bfSandbox button.go{background:#000000;color:#fff;border-color:#000000}' +
      '#bfSandbox button.bad{color:#000000;border-color:#000000;background:#ffffff}' +
      '#bfSandbox .sbChips{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}' +
      '#bfSandbox .sbAcc{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #f3f4f6}#bfSandbox .sbAcc:first-child{border-top:0}' +
      '#bfSandbox .sbAcc .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}#bfSandbox .sbAcc .c{color:#595959;font-size:12px}' +
      '#bfSandbox .sbList{max-height:180px;overflow:auto}' +
      '#bfSandbox .sbHint{color:#595959;font-size:12px;margin-top:4px}' +
      '#bfSandbox .sbMsg{min-height:16px;font-size:12px;color:#000000;padding:0 16px 12px}#bfSandbox .sbMsg.err{color:#000000;font-weight:700}' +
      '#bfSandbox .sbSwitch{display:flex;align-items:center;justify-content:space-between;gap:10px}';
    document.head.appendChild(css);
    var btn = document.createElement('button'); btn.id = 'bfSandboxBtn'; btn.textContent = 'TestPanel'; btn.title = 'Drag to move';
    var box = document.createElement('div'); box.id = 'bfSandbox';
    document.body.appendChild(btn); document.body.appendChild(box);

    /* кнопку можно утащить в любое место (запоминается); в игре по умолчанию — над кнопкой сообщений,
       чтобы не закрывать полоску здоровья и подпись карты внизу */
    function putBtn(x, y) {
      x = Math.max(4, Math.min(innerWidth - btn.offsetWidth - 4, x)); y = Math.max(4, Math.min(innerHeight - btn.offsetHeight - 4, y));
      btn.style.left = x + 'px'; btn.style.top = y + 'px'; btn.style.bottom = 'auto'; btn.style.transform = 'none';
    }
    var saved = null; try { saved = JSON.parse(lsGet('sandboxBtn') || 'null'); } catch (e) {}
    if (saved) putBtn(saved.x * innerWidth, saved.y * innerHeight);
    else if (/\/game(\.html)?$/.test(location.pathname)) {
      // на телефоне внизу слева — кнопки движения: туда нельзя, ставим под шапку
      if (/(^| )is-(mobile|tablet)( |$)/.test(document.documentElement.className)) { var tb = document.getElementById('gTop'); putBtn(12, tb ? tb.getBoundingClientRect().bottom + 8 : 64); }
      else putBtn(12, innerHeight - 106);
    }
    var drag = null, moved = false;
    btn.addEventListener('pointerdown', function (e) { var r = btn.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY }; moved = false; btn.setPointerCapture(e.pointerId); });
    btn.addEventListener('pointermove', function (e) {
      if (!drag) return;
      if (!moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 5) return;
      moved = true; putBtn(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    btn.addEventListener('pointerup', function () {
      if (drag && moved) { var r = btn.getBoundingClientRect(); lsSet('sandboxBtn', JSON.stringify({ x: r.left / innerWidth, y: r.top / innerHeight })); }
      drag = null;
    });
    function toggle(open) { box.classList.toggle('open', open); if (open) draw(); }
    btn.onclick = function () { if (moved) { moved = false; return; } toggle(!box.classList.contains('open')); };
    addEventListener('keydown', function (e) { if (e.key === 'Escape' && box.classList.contains('open')) toggle(false); });

    var tab = lsGet('sandboxTab') || 'account', note = '', noteErr = false;
    function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
    function fmt(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
    function num(id) { var e = document.getElementById(id); return Math.max(0, Math.floor(Number(e && e.value) || 0)); }
    function say(t, err) { note = t; noteErr = !!err; var m = document.getElementById('sbMsg'); if (m) { m.textContent = t; m.className = 'sbMsg' + (err ? ' err' : ''); } }
    function changed(t) {
      BFOfflineServer.save(); draw(); say(t);
      var u = me(); if (u && window.BFShell && BFShell.refreshCoins) try { BFShell.refreshCoins(u.coins); } catch (e) {}
    }
    function draw() {
      var u = me() || {}, sb = sandbox(), bots = sb.bots === undefined ? 3 : sb.bots, html = '';
      if (tab === 'account') {
        var users = Object.values(acc.getDb().users).sort(function (a, b) { return a.name === u.name ? -1 : b.name === u.name ? 1 : a.name.localeCompare(b.name); });
        html =
          '<div class="sbCard"><div class="sbTitle">Playing as ' + esc(u.name || '—') + '</div>' +
          '<div class="sbRow"><span>Coins</span><input type="number" id="sbCoins" value="' + (u.coins || 0) + '"><button class="b go" data-a="coins">Set</button></div>' +
          '<div class="sbChips"><button class="b" data-add="100">+100</button><button class="b" data-add="1000">+1K</button><button class="b" data-add="100000">+100K</button><button class="b" data-add="1000000">+1M</button></div>' +
          '<div class="sbRow"><span>Race score</span><input type="number" id="sbScore" value="' + (u.score || 0) + '"><button class="b go" data-a="score">Set</button></div>' +
          '<div class="sbRow"><span>H&amp;S score</span><input type="number" id="sbHs" value="' + (u.hsScore || 0) + '"><button class="b go" data-a="hs">Set</button></div></div>' +
          '<div class="sbCard"><div class="sbTitle">Accounts · ' + users.length + '</div>' +
          '<div class="sbRow"><input type="text" id="sbNew" maxlength="20" placeholder="New account name"><button class="b go" data-a="create">Create</button></div>' +
          '<div class="sbList">' + users.map(function (x) {
            var mine = x.name === u.name;
            return '<div class="sbAcc"><div class="n">' + esc(x.name) + '</div><div class="c">' + fmt(x.coins) + ' coins</div>' +
              (mine ? '<button class="b" disabled>You</button>' : '<button class="b go" data-play="' + esc(x.name) + '">Play as</button><button class="b bad" data-del="' + esc(x.name) + '" title="Delete">×</button>') + '</div>';
          }).join('') + '</div></div>';
      } else if (tab === 'game') {
        html =
          '<div class="sbCard"><div class="sbTitle">Bots in rooms</div>' +
          '<div class="sbRow"><input type="range" id="sbBotsR" min="0" max="39" value="' + bots + '"><input type="number" id="sbBots" min="0" max="39" value="' + bots + '" style="flex:0 0 64px"><button class="b go" data-a="bots">Set</button></div>' +
          '<div class="sbHint">Rivals in Race, players in Hide and Seek, Murder Mystery, Team Battle, War and Party, allies in Adventure. Applies when you join a room.</div></div>' +
          '<div class="sbCard"><div class="sbTitle">Shortcuts</div>' +
          '<div class="sbRow"><button class="b" data-a="unlock" style="flex:1">Unlock all themes and colors</button></div>' +
          '<div class="sbRow"><button class="b" data-a="limits" style="flex:1">Reset daily reward, quests and limits</button></div></div>';
      } else {
        html =
          '<div class="sbCard"><div class="sbSwitch"><div><b>Owner rights</b><div class="sbHint">For ' + esc(u.name || '—') + ': owner panel, Edit and Admin Abuse.</div></div>' +
          '<button class="b ' + (sb.owner ? 'go' : '') + '" data-a="owner">' + (sb.owner ? 'On' : 'Off') + '</button></div></div>' +
          '<div class="sbCard"><div class="sbTitle">Danger zone</div><button class="b bad" data-a="reset" style="width:100%">Reset sandbox (all accounts, maps, clans)</button></div>';
      }
      box.innerHTML =
        '<div class="sbHead"><b>TestPanel</b><button class="sbX" data-a="close" title="Close">×</button></div>' +
        '<div class="sbTabs">' + [['account', 'Account'], ['game', 'Game'], ['admin', 'Admin']].map(function (t) {
          return '<button class="sbTab' + (tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<div class="sbBody">' + html + '</div><div class="sbMsg' + (noteErr ? ' err' : '') + '" id="sbMsg">' + esc(note) + '</div>';
      var r = document.getElementById('sbBotsR'), n = document.getElementById('sbBots');
      if (r && n) { r.oninput = function () { n.value = r.value; }; n.oninput = function () { r.value = n.value; }; }
      var nw = document.getElementById('sbNew'); if (nw) nw.onkeydown = function (e) { if (e.key === 'Enter') box.querySelector('[data-a="create"]').click(); };
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || b.disabled) return;
      var u = me(), sb = sandbox(), a = b.dataset.a;
      note = '';
      if (b.dataset.tab) { tab = b.dataset.tab; lsSet('sandboxTab', tab); return draw(); }
      if (a === 'close') return toggle(false);
      if (b.dataset.add) { if (!u) return; u.coins = (u.coins || 0) + Number(b.dataset.add); return changed('Coins: ' + fmt(u.coins)); }
      if (b.dataset.play) { playAs(b.dataset.play); return location.reload(); }
      if (b.dataset.del) {
        if (!confirm('Delete the account «' + b.dataset.del + '»?')) return;
        deleteAccount(b.dataset.del); draw(); return say('Account deleted');
      }
      if (a === 'create') {
        var nm = (document.getElementById('sbNew').value || '').trim(), err = createAccount(nm);
        if (err) return say(err, true);
        draw(); return say('Created «' + nm + '» — press Play as to switch');
      }
      if (a === 'coins' && u) { u.coins = num('sbCoins'); return changed('Coins: ' + fmt(u.coins)); }
      if (a === 'score' && u) { u.score = num('sbScore'); return changed('Race score: ' + fmt(u.score)); }
      if (a === 'hs' && u) { u.hsScore = num('sbHs'); return changed('Hide and Seek score: ' + fmt(u.hsScore)); }
      if (a === 'bots') { sb.bots = Math.min(39, num('sbBots')); setSandbox(sb); draw(); return say('Bots: ' + sb.bots + ' — rejoin a room to apply'); }
      if (a === 'unlock' && u) { u.themeUnlocked = true; u.chatColorUnlocked = true; return changed('Themes and colors unlocked'); }
      if (a === 'limits' && u) { u.rewardDay = ''; u.mapDay = 0; u.mapCount = 0; u.questDay = ''; u.coinWin = 0; u.scoreWin = 0; u.hsWin = 0; return changed('Daily reward, quests, map uploads and earning limits reset'); }
      if (a === 'owner') { sb.owner = !sb.owner; setSandbox(sb); flush(); return location.reload(); }
      if (a === 'reset') {
        if (!confirm('Delete all sandbox data in this browser (accounts, maps, clans, messages)?')) return;
        try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(LS) === 0) localStorage.removeItem(k); }); } catch (e2) {}
        pending = {}; return location.reload();
      }
    });
  }
  ready.then(function (ok) { if (!ok) return; if (document.body) panel(); else addEventListener('DOMContentLoaded', panel); });
})();
