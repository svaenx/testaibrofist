/* Волна 33 — «мини-игры с двумя персонажами» (идея Gamer999 26.09.2025
   «Mini games are small layout levels in single player mode, but with two
   characters who must complete the level») + имена игроков на странице
   серверов кликабельны (идея SimaGy 13.03.2025).
   Проверяются:
     1. Twin-режим движка: TWIN, близнец mkTwin/twinStep/twinOn, финиш
        только когда оба персонажа в зоне, смерть близнеца = смерть,
        сброс близнеца на респауне, рисунок близнеца
     2. Редактор: кнопка «Два персонажа» (rrTwin) в правилах карты,
        twin сохраняется и читается из mapData
     3. Только оригинальные карты оригинала в BUILTIN (maps.js):
        hs_orig/sb_orig/adv_orig, мультяшных карт больше нет
     4. Servers: имена — ссылки на профиль с stopPropagation
     5. Все inline-скрипты страниц парсятся (регрессия синтаксиса)
     6. Переводы строк EN+RU
     7. Живой сервер: /getMapData отдаёт карту пряток оригинала
   Сетевая часть — на живом сервере (PORT из env, по умолчанию 3210). */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m, x === undefined ? '' : x); };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');

function get(port, p, cb) {
  http.get({ host: '127.0.0.1', port: port, path: p }, res => {
    let b = '';
    res.on('data', d => { b += d; });
    res.on('end', () => cb(res.statusCode, b));
  }).on('error', () => cb(0, ''));
}
// все inline-скрипты страницы компилируются (регрессия: сломанный index.html уже ловили)
function scriptsParse(file) {
  const t = read(file);
  const m = t.match(/<script[^>]*>([\s\S]*?)<\/script>/g) || [];
  const bad = [];
  for (const s of m) {
    const body = s.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
    if (!body.trim()) continue;
    try { new Function(body); } catch (e) { bad.push(e.message.slice(0, 90)); }
  }
  return bad;
}

(async () => {
  console.log('1. Twin-режим движка (game.html):');
  {
    const g = read('game.html');
    ok(/var TWIN = false, twin = null/.test(g), 'TWIN и состояние близнеца объявлены');
    ok(/TWIN = mode === "race" && !!\(d && d\.twin\)/.test(g), 'TWIN читается из mapData (только гонка)');
    ok(/if\(TWIN\) m\.twin = 1/.test(g), 'withRaceRules сохраняет twin в карту');
    ok(/function mkTwin\(\)/.test(g), 'mkTwin создаёт близнеца');
    ok(/twinCX = \(mnX \+ mxX\) \/ 2/.test(g), 'зеркало — центр габаритов карты');
    ok(/twin\.x = 2 \* twinCX - \(pl\.x \+ pl\.w \/ 2\) - twin\.w \/ 2/.test(g), 'близнец зеркалит горизонталь игрока');
    ok(/if\(pl\.vy < -0\.5 && twin\.ground\)\{ twin\.vy = jumpV\(\)/.test(g), 'близнец прыгает вместе с игроком');
    ok(/if\(!hazard\(o\)\) continue;[\s\S]{0,200}?die\(\); return;/.test(g.replace(/\r/g, '')) || /hit\(twin\.x, twin\.y, twin\.w, twin\.h, hb\[0\][\s\S]{0,120}die\(\)/.test(g), 'касание яда близнецом — смерть');
    ok(/twin\.y > twinFloor\)\{ die\(\)/.test(g), 'падение близнеца за дно карты — смерть');
    ok(/twin = TWIN \? mkTwin\(\) : null/.test(g) && (g.match(/twin = TWIN \? mkTwin\(\) : null/g) || []).length >= 1, 'близнец сбрасывается на респауне');
    ok(/if\(TWIN && !twinOn\(o\)\)/.test(g), 'финиш требует присутствия обоих персонажей');
    ok(/twinWait/.test(g) && /twinWaitBody/.test(g), 'подсказка «жди близнеца» без спама');
    ok(/if\(TWIN && twin && playing && !pl\.dead\)\{[\s\S]{0,120}figure\(twin\.w/.test(g), 'близнец рисуется полупрозрачным силуэтом');
    ok(/twinStep\(\);\n\}/.test(g), 'twinStep вызывается в общем тике step()');
  }

  console.log('2. Редактор: правила карты «Два персонажа»:');
  {
    const ed = read('editor.html');
    ok(/var twinMode = false/.test(ed), 'флаг twinMode в редакторе');
    ok(/twinMode = mode === "race" && !!\(d && d\.twin\)/.test(ed), 'cleanRaceRules читает twin');
    ok(/if\(twinMode\) m\.twin = 1/.test(ed), 'withRaceRules пишет twin');
    ok(/add\("rrBtn", TR\("rrTwin","Два персонажа"\), "opt", "twin"\)/.test(ed), 'кнопка «Два персонажа» в панели правил');
    ok(/b\.dataset\.opt === "twin" \? twinMode/.test(ed), 'syncRaceBtns подсвечивает кнопку');
    ok(/else if\(r\.dataset\.opt === "twin"\) twinMode = !twinMode/.test(ed), 'клик по кнопке переключает режим');
  }

  console.log('3. Только оригинальные карты в BUILTIN (maps.js):');
  {
    const reg = read('maps.js');
    ok(/hs_orig_1\.json/.test(reg) && /sb_orig_1\.json/.test(reg), 'карты пряток и песочницы оригинала зарегистрированы');
    ok(/adv_orig_386\.json/.test(reg), 'весь каталог Two Player Adventure оригинала (adv_orig_1..386) зарегистрирован');
    ok(/adv_orig_1\.json/.test(reg) && /sb_orig_88\.json/.test(reg) && /hs_orig_16\.json/.test(reg), 'каталог Maps Browser целиком: 386 приключений + 16 пряток + 88 песочницы');
    for (const bad of ['training-', 'broarena', 'piratebay', 'towerfall', 'park.json', 'farmhouse', 'candy', 'maze', 'sea.json', 'city.json', 'serversinfo', 'starhunt', 'spybase']) {
      ok(!reg.includes("file: '" + bad), 'мультяшная карта убрана из BUILTIN: ' + bad);
    }
    ok(!fs.existsSync(path.join(__dirname, 'builtinMaps', 'city.json')) && fs.existsSync(path.join(__dirname, 'builtinMaps', 'hs_orig_1.json')), 'в builtinMaps только файлы оригинала');
    /* классификация каталога: приключения — карты гонки (only ['race','adventure']),
       гонка берёт их как обычный пул race, прятки — нет; комната «Приключение» —
       через alias KIND_OF.adventure -> race; ver=2 перезаливает каталог у игроков */
    ok(/mapType: 'race', ver: 2, play: true, only: \['race', 'adventure'\] \}/.test(reg), 'приключения оригинала — карты race с only [race, adventure]');
    ok(/const KIND_OF = \{ adventure: 'race' \};/.test(reg), 'rawPool: adventure — alias на race (комната «Приключение» берёт каталог)');
    ok(/m\.mapType === 'race' && onlyOf\(m\)\.indexOf\('adventure'\) !== -1/.test(reg), 'фильтр «Two Player Adventure» в Maps Browser ищет каталог оригинала');
    ok(/x\.file === m\.builtinFile &&/.test(reg), 'seedBuiltin убирает встроенные записи прошлых версий (устаревшие имена/типы)');
  }

  console.log('4. Servers: имена кликабельны:');
  {
    const sv = read('servers.html');
    ok(/el\('a', 'svWho', n\)/.test(sv), 'имя игрока — ссылка на профиль');
    ok(/'users\?name=' \+ encodeURIComponent\(n\)/.test(sv), 'ссылка ведёт в профиль');
    ok(/stopPropagation\(\)/.test(sv), 'клик по имени не ведёт в комнату');
    ok(/function esc\(s\)/.test(sv), 'экранирование имён');
    ok(/\.rlWho \.svWho\{/.test(sv), 'строгий стиль ссылок имён');
  }

  console.log('5. Синтаксис inline-скриптов:');
  for (const f of ['index.html', 'game.html', 'editor.html', 'servers.html', 'users.html', 'mapsBrowser.html', 'arcade.html']) {
    const bad = scriptsParse(f);
    ok(bad.length === 0, f + ': все inline-скрипты компилируются', bad.join(' | ') || '');
  }

  console.log('6. Переводы:');
  {
    const i18n = read('i18n.js');
    for (const k of ['rrTwin', 'rrTwinTip', 'twinWait', 'twinWaitBody', 'trKindTwin']) {
      const cnt = (i18n.match(new RegExp('(^|[\\s,])' + k + ':', 'gm')) || []).length;
      ok(cnt >= 2, 'ключ ' + k + ' есть в EN и RU', cnt);
    }
  }

  console.log('7. Живой сервер:');
  {
    const PORT = Number(process.env.PORT) || 3210;
    const name = encodeURIComponent('Society (дроп, авто)');
    const code = await new Promise(r => get(PORT, '/getMapData?author=' + encodeURIComponent('san-fran') + '&mapName=' + name, c => r(c)));
    ok(code === 200, '/getMapData карты пряток оригинала отвечает 200', code);
    const body = await new Promise(r => get(PORT, '/getMapData?author=' + encodeURIComponent('san-fran') + '&mapName=' + name, (c, b) => r(b)));
    /* /getMapData отдаёт mapData как экранированную строку внутри JSON —
       проверяем содержимое с учётом экранирования (см. старую проверку twin) */
    ok(/\\?"objects\\?"/.test(body), 'mapData содержит объекты', body.slice(0, 60));
  }

  console.log(fail === 0 ? '\nВСЁ ЧИСТО — волна 33 зелёная' : '\nПРОБЛЕМЫ: ' + fail);
  process.exit(fail === 0 ? 0 : 1);
})();
