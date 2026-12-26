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
  /* ---------- классика оригинала: текстуры и персонажи ---------- */
  { id: 'mummy', name: 'Mummy', price: 0, art: function () {
      return clipped('#d8c49c',
        bands('#f0e6cd', 4, 26, 15) + bands('#c4ae82', 17, 26, 4)
        + '<path d="M6 108 Q26 96 48 106 Q72 114 94 104" stroke="#c4ae82" stroke-width="5" fill="none"/>')
      + rect(27, 42, 17, 9, '#101010', 4) + rect(56, 42, 17, 9, '#101010', 4);
    } },
  { id: 'zombie', name: 'Zombie', price: 0, art: function () {
      return clipped('#6aa84f',
        o(30, 150, 16, '#4d7a38') + o(66, 200, 20, '#4d7a38') + o(34, 262, 14, '#4d7a38')
        + o(70, 74, 12, '#4d7a38') + o(14, 52, 9, '#4d7a38')
        + line(20, 170, 80, 170, '#2f4d24', 4)
        + line(30, 163, 30, 177, '#2f4d24', 4) + line(44, 163, 44, 177, '#2f4d24', 4)
        + line(58, 163, 58, 177, '#2f4d24', 4) + line(70, 163, 70, 177, '#2f4d24', 4))
      + o(32, 44, 9, '#f4f4ec') + o(60, 48, 9, '#f4f4ec')
      + o(34, 46, 4, '#101010') + o(58, 50, 4, '#101010')
      + line(36, 72, 64, 68, '#2f4d24', 4)
      + line(44, 65, 44, 75, '#2f4d24', 3) + line(54, 64, 54, 74, '#2f4d24', 3);
    } },
  { id: 'spider', name: 'Spider', price: 0, art: function () {
      /* паутина по углам силуэта: четверть-дуги от угла + лучи */
      function cornerWeb(cx, cy, dirX, dirY) {
        var s = '';
        [14, 27, 40].forEach(function (r) {
          s += '<path d="M' + (cx + dirX * r) + ' ' + cy + ' A' + r + ' ' + r +
            ' 0 0 ' + (dirX > 0 ? 1 : 0) + ' ' + cx + ' ' + (cy + dirY * r) +
            '" stroke="#c9cdd6" stroke-width="2.2" fill="none"/>';
        });
        s += line(cx, cy, cx + dirX * 46, cy, '#c9cdd6', 2.2)
           + line(cx, cy, cx + dirX * 33, cy + dirY * 33, '#c9cdd6', 2.2)
           + line(cx, cy, cx, cy + dirY * 46, '#c9cdd6', 2.2);
        return s;
      }
      var web = '';
      [16, 30, 44].forEach(function (r) {
        web += '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="#c9cdd6" stroke-width="2.2"/>';
      });
      for (var a = 0; a < 8; a++) {
        var dx = Math.cos(a * Math.PI / 4) * 48, dy = Math.sin(a * Math.PI / 4) * 48;
        web += line(50, 50, 50 + dx, 50 + dy, '#c9cdd6', 2.2);
      }
      return clipped('#232028', web
        + cornerWeb(0, 336, 1, -1)
        + line(30, 236, 66, 236, '#c9cdd6', 2) + line(30, 244, 66, 244, '#c9cdd6', 2));
    } },
  { id: 'ninja', name: 'Ninja', price: 0, art: function () {
      return clipped('#1c1c24', rect(0, 36, 100, 15, '#3e6fc4'))
        + '<path d="M100 40 Q110 33 106 46 Q111 55 106 64" stroke="#3e6fc4" stroke-width="6" fill="none" stroke-linecap="round"/>'
        + rect(27, 54, 15, 8, '#f2f2f2', 4) + rect(57, 54, 15, 8, '#f2f2f2', 4);
    } },
  { id: 'reaper', name: 'Reaper', price: 0, art: function () {
      return base('#1e1e26')
        + '<path d="M8 44 Q10 4 50 2 Q90 4 92 44 L92 40 Q80 24 50 24 Q20 24 8 40 Z" fill="#34343e"/>'
        + o(50, 56, 30, '#0c0c10')
        + o(38, 52, 6, '#dfe6ee') + o(62, 52, 6, '#dfe6ee')
        + line(16, 336, 72, 26, '#6b4a2b', 7)
        + '<path d="M72 26 Q96 18 104 44 Q92 34 74 40 Z" fill="#cfd6dd"/>'
        + line(70, 150, 74, 210, '#34343e', 5);
    } },
  { id: 'hazard', name: 'Hazard', price: 0, art: function () {
      var s = '';
      for (var x = -60; x < 160; x += 44) s += rect(x, -40, 22, 480, '#151515', 0,
        ' transform="rotate(-45 50 168)"');
      return clipped('#f2c421', s);
    } },
  { id: 'stone', name: 'Stone', price: 0, art: function () {
      var s = '', y, x;
      for (y = 156; y < 336; y += 36) s += rect(0, y, 100, 5, '#6f7880');
      for (y = 0; y < 3; y++) s += rect(0, 30 + y * 26, 100, 4, '#6f7880');
      for (y = 0; y < 5; y++) {
        var off = (y % 2) ? 25 : 0;
        for (x = 12 + off; x < 100; x += 50) s += rect(x, 161 + y * 36, 4, 31, '#6f7880');
      }
      s += o(26, 20, 12, '#a5b0b8') + o(76, 70, 10, '#a5b0b8') + o(30, 220, 14, '#a5b0b8')
         + o(70, 300, 12, '#a5b0b8');
      return clipped('#8f9aa4', s);
    } },
  { id: 'skeleton', name: 'Skeleton', price: 0, art: function () {
      var s = rect(45, 128, 10, 60, '#f2f2f2', 4);
      for (var i = 0; i < 4; i++) s += rect(22, 138 + i * 16, 56, 7, '#f2f2f2', 3);
      s += rect(26, 84, 48, 12, '#f2f2f2', 3);
      for (var t = 0; t < 5; t++) s += rect(30 + t * 9, 84, 3, 12, '#2a2a30');
      return clipped('#2a2a30', s)
        + o(33, 44, 13, '#f2f2f2') + o(67, 44, 13, '#f2f2f2')
        + o(35, 46, 5, '#101010') + o(65, 46, 5, '#101010')
        + '<path d="M46 64 L54 64 L50 72 Z" fill="#f2f2f2"/>';
    } },
  { id: 'cap', name: 'Cap', price: 0, art: function () {
      return base('#16161a')
        + '<path d="M12 34 Q14 4 50 2 Q86 4 88 34 Z" fill="#d23c3c"/>'
        + rect(56, 30, 48, 11, '#b73232', 5)
        + o(50, 6, 6, '#f2f2f2');
    } },
  /* ---------- коты и животные ---------- */
  { id: 'whitecat', name: 'White Cat', price: 0, art: function () {
      return base('#f4f2ee') + catEars('#f4f2ee', '#f0b6c4')
        + o(34, 46, 6, '#2b7a4b') + o(66, 46, 6, '#2b7a4b')
        + face({ noseX: 50, noseY: 58, nose: '#e28aa0', mouth: '#b9a99c',
                 whisk: 1, whiskX1: 30, whiskX2: 70, whiskC: '#c9beb2' });
    } },
  { id: 'blackcat', name: 'Black Cat', price: 0, art: function () {
      return base('#17171b') + catEars('#17171b', '#8e5d68')
        + o(34, 46, 6, '#f2c421') + o(66, 46, 6, '#f2c421')
        + o(35, 47, 2.5, '#101010') + o(65, 47, 2.5, '#101010')
        + face({ noseX: 50, noseY: 58, nose: '#d88aa0', mouth: '#5c5c64',
                 whisk: 1, whiskX1: 30, whiskX2: 70, whiskC: '#8d8d96' });
    } },
  { id: 'graycat', name: 'Gray Cat', price: 0, art: function () {
      return clipped('#9aa0a8', rect(0, 120, 100, 14, '#7c828a') + rect(0, 170, 100, 14, '#7c828a')
        + rect(0, 220, 100, 14, '#7c828a') + rect(0, 270, 100, 14, '#7c828a'))
        + catEars('#9aa0a8', '#e6b7c1')
        + o(34, 46, 6, '#e9c53c') + o(66, 46, 6, '#e9c53c')
        + face({ noseX: 50, noseY: 58, nose: '#e28aa0', mouth: '#5f646b',
                 whisk: 1, whiskX1: 30, whiskX2: 70, whiskC: '#6f757d' });
    } },
  { id: 'pinkcat', name: 'Pink Cat', price: 0, art: function () {
      return base('#f3b7c9') + catEars('#f3b7c9', '#d97f9c')
        + o(34, 46, 6, '#3e6fc4') + o(66, 46, 6, '#3e6fc4')
        + face({ noseX: 50, noseY: 58, nose: '#c05474', mouth: '#a86a80',
                 whisk: 1, whiskX1: 30, whiskX2: 70, whiskC: '#d78ba0' });
    } },
  { id: 'dog', name: 'Dog', price: 0, art: function () {
      return base('#a5714c')
        + '<ellipse cx="12" cy="36" rx="13" ry="26" fill="#7c5233"/>'
        + '<ellipse cx="88" cy="36" rx="13" ry="26" fill="#7c5233"/>'
        + o(50, 62, 20, '#e9dcc8')
        + o(33, 44, 6, '#2c1c10') + o(67, 44, 6, '#2c1c10')
        + o(50, 56, 7, '#101010')
        + '<path d="M50 63 L50 72" stroke="#101010" stroke-width="3"/>'
        + '<path d="M38 76 Q50 84 62 76" fill="none" stroke="#3c2a1a" stroke-width="3"/>'
        + rect(44, 80, 12, 9, '#d9767d', 4);
    } },
  { id: 'panda', name: 'Panda', price: 0, art: function () {
      return base('#f2f2ee')
        + o(24, 12, 15, '#17171b') + o(76, 12, 15, '#17171b')
        + '<ellipse cx="32" cy="47" rx="13" ry="16" fill="#17171b"/>'
        + '<ellipse cx="68" cy="47" rx="13" ry="16" fill="#17171b"/>'
        + o(33, 45, 5, '#f2f2ee') + o(67, 45, 5, '#f2f2ee')
        + o(34, 46, 2.5, '#101010') + o(66, 46, 2.5, '#101010')
        + '<ellipse cx="50" cy="62" rx="8" ry="6" fill="#17171b"/>'
        + rect(0, 140, 100, 34, '#17171b');
    } },
  { id: 'frog', name: 'Frog', price: 0, art: function () {
      return clipped('#58a55c', rect(14, 132, 72, 74, '#9fd0a0', 18))
        + o(30, 16, 14, '#58a55c') + o(70, 16, 14, '#58a55c')
        + o(30, 14, 9, '#f6f6ee') + o(70, 14, 9, '#f6f6ee')
        + o(30, 14, 4.5, '#101010') + o(70, 14, 4.5, '#101010')
        + '<path d="M28 66 Q50 80 72 66" fill="none" stroke="#2f6233" stroke-width="4" stroke-linecap="round"/>'
        + o(36, 56, 4, '#c96b6b') + o(64, 56, 4, '#c96b6b');
    } },
  { id: 'penguin', name: 'Penguin', price: 0, art: function () {
      return clipped('#1d222b',
        '<ellipse cx="50" cy="62" rx="32" ry="30" fill="#f2f2ee"/>'
        + rect(16, 132, 68, 190, '#f2f2ee', 32))
        + o(34, 40, 5, '#101010') + o(66, 40, 5, '#101010')
        + '<path d="M42 54 L58 54 L50 68 Z" fill="#e8973c"/>'
        + rect(30, 328, 18, 8, '#e8973c', 4) + rect(52, 328, 18, 8, '#e8973c', 4);
    } },
  { id: 'tiger', name: 'Tiger', price: 0, art: function () {
      var s = '';
      [10, 30, 50, 70, 88].forEach(function (x) { s += rect(x, 118, 10, 220, '#1c1c1c', 5); });
      s += rect(14, 6, 9, 26, '#1c1c1c', 4) + rect(38, 0, 9, 22, '#1c1c1c', 4)
         + rect(62, 2, 9, 20, '#1c1c1c', 4) + rect(80, 8, 9, 24, '#1c1c1c', 4);
      return clipped('#e0913a', s)
        + '<ellipse cx="50" cy="66" rx="19" ry="13" fill="#f5e3c8"/>'
        + o(34, 44, 5.5, '#101010') + o(66, 44, 5.5, '#101010')
        + '<path d="M44 60 L56 60 L50 68 Z" fill="#c96b6b"/>'
        + '<path d="M42 72 Q50 78 58 72" fill="none" stroke="#1c1c1c" stroke-width="3"/>';
    } },
  { id: 'bee', name: 'Bee', price: 0, art: function () {
      return clipped('#f2c421', bands('#1c1c1c', 128, 64, 30) + rect(0, 58, 100, 14, '#1c1c1c'))
        + line(38, 8, 32, -5, '#1c1c1c', 4) + line(62, 8, 68, -5, '#1c1c1c', 4)
        + o(32, -5, 4.5, '#1c1c1c') + o(68, -5, 4.5, '#1c1c1c')
        + o(36, 40, 6, '#101010') + o(64, 40, 6, '#101010')
        + o(30, 300, 9, '#1c1c1c');
    } },
  /* ---------- сказочные персонажи ---------- */
  { id: 'devil', name: 'Devil', price: 0, art: function () {
      return base('#b53226')
        + '<path d="M24 22 Q10 -2 30 -6 Q26 10 34 20 Z" fill="#7e1f17"/>'
        + '<path d="M76 22 Q90 -2 70 -6 Q74 10 66 20 Z" fill="#7e1f17"/>'
        + '<path d="M46 88 Q50 100 54 88 Q52 108 50 108 Q48 108 46 88 Z" fill="#17171b"/>'
        + rect(28, 44, 15, 8, '#f2c421', 4) + rect(57, 44, 15, 8, '#f2c421', 4)
        + '<path d="M34 68 Q50 80 66 68" fill="none" stroke="#17171b" stroke-width="4"/>'
        + '<path d="M40 70 L44 78 L48 70 Z" fill="#f2f2f2"/>'
        + '<path d="M52 70 L56 78 L60 70 Z" fill="#f2f2f2"/>';
    } },
  { id: 'angel', name: 'Angel', price: 0, art: function () {
      return base('#e8ecf2')
        + '<ellipse cx="50" cy="-2" rx="25" ry="7" fill="none" stroke="#d9a520" stroke-width="5"/>'
        + rect(0, 200, 100, 14, '#d9a520')
        + o(34, 46, 6, '#3e6fc4') + o(66, 46, 6, '#3e6fc4')
        + '<path d="M42 70 Q50 76 58 70" fill="none" stroke="#b9c2cc" stroke-width="3"/>';
    } },
  { id: 'pirate', name: 'Pirate', price: 0, art: function () {
      return base('#1c1c24')
        + '<path d="M6 36 Q10 6 50 4 Q90 6 94 36 L94 44 L6 44 Z" fill="#8e3b3b"/>'
        + o(28, 20, 3, '#f2f2f2') + o(52, 12, 3, '#f2f2f2') + o(74, 22, 3, '#f2f2f2')
        + o(64, 50, 12, '#101010')
        + line(0, 40, 100, 44, '#101010', 3)
        + o(34, 50, 5, '#f2f2f2')
        + rect(0, 236, 100, 16, '#8e3b3b');
    } },
  { id: 'king', name: 'King', price: 0, art: function () {
      return clipped('#5b3a8c', rect(0, 210, 100, 16, '#d9a520') + o(50, 218, 7, '#d23c3c'))
        + '<path d="M20 18 L20 -6 L35 6 L50 -8 L65 6 L80 -6 L80 18 Z" fill="#d9a520"/>'
        + rect(20, 14, 60, 10, '#c49218')
        + o(32, 10, 3.5, '#d23c3c') + o(50, 4, 3.5, '#3e6fc4') + o(68, 10, 3.5, '#3f9b4f')
        + o(34, 46, 6, '#f2f2f2') + o(66, 46, 6, '#f2f2f2')
        + o(35, 47, 3, '#101010') + o(65, 47, 3, '#101010')
        + '<path d="M40 68 Q50 74 60 68" fill="none" stroke="#3c2354" stroke-width="3"/>';
    } },
  { id: 'clown', name: 'Clown', price: 0, art: function () {
      var dots = o(18, 160, 10, '#d23c3c') + o(50, 190, 10, '#f2c421') + o(80, 220, 10, '#d23c3c')
        + o(30, 260, 10, '#f2c421') + o(66, 300, 10, '#d23c3c');
      return base('#f4f1ea')
        + '<defs><clipPath id="fb">' + BODY + '</clipPath></defs>'
        + rect(0, 116.5, 100, 219.5, '#3a3f8f', 22)
        + '<g clip-path="url(#fb)">' + dots + '</g>'
        + o(10, 40, 13, '#e07b39') + o(6, 62, 11, '#e07b39')
        + o(90, 40, 13, '#e07b39') + o(94, 62, 11, '#e07b39')
        + '<rect x="29" y="38" width="12" height="12" transform="rotate(45 35 44)" fill="#3e6fc4"/>'
        + '<rect x="59" y="38" width="12" height="12" transform="rotate(45 65 44)" fill="#3e6fc4"/>'
        + o(50, 60, 10, '#d23c3c')
        + '<path d="M32 74 Q50 90 68 74" fill="none" stroke="#d23c3c" stroke-width="5"/>';
    } },
  { id: 'ghost', name: 'Ghost', price: 0, art: function () {
      return base('#e3e9f2')
        + '<ellipse cx="35" cy="46" rx="7" ry="11" fill="#3c4250"/>'
        + '<ellipse cx="65" cy="46" rx="7" ry="11" fill="#3c4250"/>'
        + o(50, 66, 6, '#3c4250')
        + '<path d="M14 150 Q30 138 46 150 Q62 162 78 150" stroke="#c6cfdb" stroke-width="4" fill="none"/>'
        + '<path d="M20 220 Q36 208 52 220 Q68 232 84 220" stroke="#c6cfdb" stroke-width="4" fill="none"/>';
    } },
  { id: 'robot', name: 'Robot', price: 0, art: function () {
      return base('#b9c2cc')
        + line(50, 2, 50, -5, '#7c828a', 5) + o(50, -6, 4, '#d23c3c')
        + rect(16, 28, 68, 30, '#20262e', 10)
        + rect(28, 36, 12, 10, '#57d9f0', 3) + rect(60, 36, 12, 10, '#57d9f0', 3)
        + rect(22, 150, 56, 96, '#9aa4ae', 10)
        + o(38, 176, 6, '#d23c3c') + o(54, 176, 6, '#f2c421') + o(70, 176, 6, '#3f9b4f')
        + rect(34, 196, 32, 8, '#7c828a', 4)
        + line(0, 262, 100, 262, '#7c828a', 4);
    } },
  { id: 'fox', name: 'Fox', price: 0, art: function () {
      return base('#e07b39')
        + '<path d="M14 26 L26 -6 L44 12 Z" fill="#e07b39"/>'
        + '<path d="M86 26 L74 -6 L56 12 Z" fill="#e07b39"/>'
        + '<path d="M20 18 L27 -1 L35 10 Z" fill="#f5e3c8"/>'
        + '<path d="M80 18 L73 -1 L65 10 Z" fill="#f5e3c8"/>'
        + '<ellipse cx="50" cy="64" rx="24" ry="17" fill="#f5e3c8"/>'
        + o(33, 44, 6, '#101010') + o(67, 44, 6, '#101010')
        + o(50, 60, 6, '#17171b')
        + '<path d="M40 72 Q50 80 60 72" fill="none" stroke="#17171b" stroke-width="3"/>';
    } },
  { id: 'flame', name: 'Flame', price: 0, art: function () {
      var s = '<path d="M0 336 L0 150 Q18 176 30 150 Q44 122 56 152 Q68 178 82 150 Q92 132 100 154 L100 336 Z" fill="#e2452d"/>'
        + '<path d="M0 336 L0 210 Q16 236 32 208 Q46 184 60 212 Q74 238 88 210 Q94 198 100 212 L100 336 Z" fill="#f2882f"/>'
        + '<path d="M0 336 L0 280 Q20 300 38 278 Q52 262 66 282 Q80 300 100 276 L100 336 Z" fill="#f2c421"/>'
        + '<path d="M50 100 Q38 122 50 140 Q62 122 50 100 Z" fill="#e2452d"/>';
      return clipped('#2b2118', s);
    } },
  { id: 'stripe', name: 'Stripe', price: 0, art: function () {
      return clipped('#f2f2f2', bands('#3f9b4f', 6, 44, 20));
    } },
  { id: 'galaxy', name: 'Galaxy', price: 0, art: function () {
      var s = '<ellipse cx="34" cy="120" rx="34" ry="52" fill="#5b3a8c" opacity="0.55"/>'
        + '<ellipse cx="70" cy="250" rx="36" ry="60" fill="#7c5cb0" opacity="0.45"/>';
      [[14, 24, 2.4], [38, 10, 1.8], [62, 30, 2.2], [86, 46, 1.8], [22, 58, 1.6],
       [72, 66, 2], [12, 150, 2.2], [44, 180, 1.8], [78, 160, 2.4], [26, 226, 2],
       [60, 262, 1.8], [86, 296, 2.2], [18, 306, 1.8], [52, 318, 2]].forEach(function (p) {
        s += o(p[0], p[1], p[2], '#f2f2f2');
      });
      s += '<path d="M50 120 L53 130 L63 133 L53 136 L50 146 L47 136 L37 133 L47 130 Z" fill="#cdd6f4"/>'
        + '<path d="M30 240 L32 247 L39 249 L32 251 L30 258 L28 251 L21 249 L28 247 Z" fill="#cdd6f4"/>';
      return clipped('#3b2d63', s);
    } }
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
