/* Brofist.online — встроенные образы (built-in looks) для страницы Avatar.
   Как у оригинального brofist.io: каталог из 30 фигур-кож (мумия, зомби,
   коты, жнец...), все бесплатны (price 0 — см. getStoreCosmetics оригинала),
   карточки в сетке Buy/Owned, клик — надеть.

   Рисунок каждой кожи — SVG в системе координат стандартной фигуры:
   голова-круг cx=50 cy=50 r=50, тело-капсула y=116.5..336 (те же числа,
   что в skinRender.js). Один модуль работает и в браузере
   (window.BFSkinPresets — карточки на avatar.html / skinsBrowser.html),
   и на сервере (require('./skinPresets') — userSkins.js отдаёт скин
   картинкой data:image/svg+xml, которую и сайт, и игра рисуют без
   изменений: /skin/my и /skins/many возвращают { img, kind: 'full' }).

   viewBox -10 -10 120 356: поле вокруг фигуры — для ушек котов, короны,
   серпа жнеца и нимба, которые выходят за силуэт. У всех кож рамка одна,
   поэтому в игре и на сайте они одного размера. */
'use strict';

var HEAD = '<circle cx="50" cy="50" r="50"/>';
var BODY = '<rect x="0" y="116.5" width="100" height="219.5" rx="22"/>';

/* силуэт целиком одним цветом */
function base(c) {
  return '<g fill="' + c + '">' + HEAD + BODY + '</g>';
}
/* силуэт одним цветом + рисунок, обрезанный по силуэту (текстуры не
   вылезают за фигуру — как у оригинальных кож). Рисунок вкладывается
   дважды — отдельно в клип головы и отдельно в клип тела: некоторые
   рендеры (cairosvg) не умеют объединение нескольких фигур в одном
   clipPath, а два однофигурных клипа работают везде одинаково. */
function clipped(c, inner) {
  return '<defs>'
    + '<clipPath id="f1">' + HEAD + '</clipPath>'
    + '<clipPath id="f2">' + BODY + '</clipPath>'
    + '</defs>'
    + base(c)
    + '<g clip-path="url(#f1)">' + inner + '</g>'
    + '<g clip-path="url(#f2)">' + inner + '</g>';
}
function o(x, y, r, fill, extra) {
  return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '"' + (extra || '') + '/>';
}
function rect(x, y, w, h, fill, rx, extra) {
  return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"'
    + (rx ? ' rx="' + rx + '"' : '') + ' fill="' + fill + '"' + (extra || '') + '/>';
}
function line(x1, y1, x2, y2, stroke, w) {
  return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 +
    '" stroke="' + stroke + '" stroke-width="' + (w || 3) + '" stroke-linecap="round"/>';
}
/* морда животного: глаза, нос, рот, усы */
function face(opt) {
  var s = '';
  if (opt.eyes) s += o(opt.eyeL, opt.eyeY || 46, opt.eyeR || 6, opt.eyeC || '#101010') +
                      o(opt.eyeR2, opt.eyeY || 46, opt.eyeR || 6, opt.eyeC || '#101010');
  if (opt.nose) s += '<path d="M' + (opt.noseX - 7) + ' ' + opt.noseY + ' L' + (opt.noseX + 7) + ' ' +
    opt.noseY + ' L' + opt.noseX + ' ' + (opt.noseY + 8) + ' Z" fill="' + opt.nose + '"/>';
  if (opt.mouth) s += '<path d="M' + (opt.noseX - 9) + ' ' + (opt.noseY + 13) + ' Q' + opt.noseX + ' ' +
    (opt.noseY + 21) + ' ' + (opt.noseX + 9) + ' ' + (opt.noseY + 13) +
    '" fill="none" stroke="' + opt.mouth + '" stroke-width="3" stroke-linecap="round"/>';
  if (opt.whisk) {
    var w = opt.whiskC || '#3c3c3c';
    s += line(opt.whiskX1, opt.noseY + 2, opt.whiskX1 - 26, opt.noseY - 6, w, 2.4)
       + line(opt.whiskX1, opt.noseY + 8, opt.whiskX1 - 26, opt.noseY + 12, w, 2.4)
       + line(opt.whiskX2, opt.noseY + 2, opt.whiskX2 + 26, opt.noseY - 6, w, 2.4)
       + line(opt.whiskX2, opt.noseY + 8, opt.whiskX2 + 26, opt.noseY + 12, w, 2.4);
  }
  return s;
}
/* уши кота поверх головы: треугольники с розовой серединой */
function catEars(fur, inner) {
  return '<path d="M22 20 L33 -6 L45 16 Z" fill="' + fur + '"/>'
       + '<path d="M78 20 L67 -6 L55 16 Z" fill="' + fur + '"/>'
       + '<path d="M28 12 L33 0 L39 13 Z" fill="' + inner + '"/>'
       + '<path d="M72 12 L67 0 L61 13 Z" fill="' + inner + '"/>';
}
/* горизонтальные полосы по всему силуэту */
function bands(color, from, step, h) {
  var s = '';
  for (var y = from; y < 336; y += step) {
    if (y < 100 && y + h > 0) s += rect(0, y, 100, Math.min(h, 100 - y), color);
    else if (y >= 100 && y < 116.5) { /* шея не красим */ }
    else s += rect(0, y, 100, h, color);
  }
  return s;
}

var PRESETS = [
  /* КАТАЛОГ ВРЕМЕННО ПУСТ (по просьбе владельца): прежние встроенные образы
     (мумия, зомби, коты, жнец — 30 фигур) убраны целиком; владелец пришлёт
     первые нормальные скины — они лягут сюда в том же формате
     { id, name, price: 0, art: function () { return svg-строка; } }.
     Хелперы выше (o/rect/line/clipped/base/bands/face/catEars) сохранены —
     рисовать ими же. Пока каталог пуст: у всех игроков надетый пресет
     перестаёт существовать (has() == false) и фигура рисуется дефолтным
     силуэтом (см. userSkins.js и figure() в game.html), карточек на
     Avatar/Skins Browser нет, /skin/my и /skins/many отдают пустой список. */
];

var BY_ID = {};
PRESETS.forEach(function (p) { BY_ID[p.id] = p; });

var VB = { x: -10, y: -10, w: 120, h: 356 };

function svg(id) {
  var p = BY_ID[id];
  if (!p) return '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + VB.x + ' ' + VB.y + ' ' + VB.w + ' ' + VB.h +
    '" width="' + VB.w + '" height="' + VB.h + '">' + p.art() + '</svg>';
}

function uri(id) {
  var s = svg(id);
  return s ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s) : '';
}

var API = {
  list: function () { return PRESETS.map(function (p) { return { id: p.id, name: p.name, price: p.price }; }); },
  get: function (id) { return BY_ID[id] || null; },
  has: function (id) { return !!BY_ID[id]; },
  svg: svg,
  uri: uri
};

/* и в браузер (карточки на avatar.html / skinsBrowser.html), и в Node
   (/skin/my, /skins/many, витрина и голосование в userSkins.js) */
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else window.BFSkinPresets = API;
