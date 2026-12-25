/* Ideas from the game photos IMG_3150-IMG_3159 (ladder to the key, [f] harvest,
   Farm House / Candy / Maze / Sea maps, night digging in the Sandbox):
   file-level checks, no browser. Each block quotes the photo it implements.
   Раздел CLOTH (фото IMG_3150/IMG_3151) убран полностью — здесь проверяется,
   что от него не осталось ни кода, ни переводов. */
'use strict';
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  \u2713 ' : '  \u2717 ') + m); };

const R = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const shop = R('cosmShop.js'), draw = R('cosmDraw.js'), off = R('offline.js'),
      av = R('avatar.html'), i18 = R('i18n.js'), gh = R('game.html'), ed = R('editor.html'),
      maps = R('maps.js'), osrv = R('offlineServer.js'), arc = R('arcade.js'),
      idx = R('index.html'), ext = R('extras.js');

console.log('1. CLOTH section is gone completely (was photo IMG_3150/IMG_3151):');
ok(!av.includes('avClothCard') && !av.includes('avClothGrid') && !av.includes('avClothCv'),
   'avatar page has no CLOTH card, grid or preview canvas');
ok(!/cloth_lavender|cloth_teal|cloth_red|cloth_berry|cloth_fur|cloth_star/.test(shop),
   'no cloth fabrics in the server catalog');
ok(!/slot:\s*'cloth'/.test(shop) && !shop.includes("'gear', 'cloth'"),
   'cloth is not an equipment slot on the server anymore');
ok(!/cloth_lavender/.test(off) && !off.includes("'cloth'"),
   'offline API mirror has no cloth catalog and no cloth slot');
ok(!i18.includes('clothSub') && !i18.includes('clothInfo'),
   'CLOTH texts are removed from both languages');
ok(!draw.includes('function cloth(') && !/cloth_lavender|cloth_star/.test(draw),
   'cosmDraw no longer paints cloth over the figure body');
ok(!/[\u{1F300}-\u{1FAFF}\u{1F900}-\u{1F9FF}\u{2B50}\u{2764}]/u.test(av), 'avatar page adds no emoji');

console.log('2. Avatar page is the original layout: preview + looks, colors card below:');
ok(av.includes('avColorsCard') && av.includes('avColorsBody'), 'one clean Colors card (chat color + nick color)');
ok(!av.includes('avCosmBox') && !av.includes('avCosmSearch') && !/avCartBar|cosmFilter/.test(av),
   'the accessories shop UI is removed from the avatar page');
ok(gh.includes('BFCosm.drawFig(ctx, myC, pl.w, pl.h, pl.face || 1, "front")'), 'in-game player wears cosmetics through the same drawFig path');

console.log('3. Ladder (photos IMG_3152/IMG_3153: "build a ladder to get the key to the door"):');
ok(/\{t:"ladder",\s*n:"[^"]*",\s*k:"toolLadder",\s*m:ALL\}/.test(gh) && /\{t:"ladder",\s*n:"[^"]*",\s*k:"toolLadder",\s*m:ALL\}/.test(ed), 'ladder is an editor tool in both game and editor');
ok(/function ladderOf\(/.test(gh) && /function ladderOf\(/.test(ed), 'engine finds the ladder under the player');
ok(gh.includes('var ladderClimb = !!laddHit && !pl.ground && (keys.u || keys.dn);') && ed.includes('var ladderClimb = !!laddHit && !pl.ground && (keys.u || keys.dn);'), 'up/down climbs the ladder in air, gravity pauses while climbing');
ok(gh.includes('!ladderClimb) pl.vy += G() * zoneG') && ed.includes('(ladderClimb ? 0 : 1)'), 'gravity is skipped on ladder ticks in both engines');
ok(/toolLadder/.test(i18), 'ladder tool name is translated');

console.log('4. Harvest (photo IMG_3154: "[f] harvest" over the pumpkins):');
ok(/\{t:"harvest",\s*n:"[^"]*",\s*k:"toolHarvest",\s*m:ALL\}/.test(gh) && /\{t:"harvest",/.test(ed), 'pumpkin patch is an editor tool');
ok(/harvestTip = \(!pl\.dead && playing && !done\) \? harvestNear\(\) : null;/.test(gh), 'nearest reachable patch becomes the tip each tick');
ok(gh.includes('ctx.fillText(ht, hx, hy)') && gh.includes("'[f] harvest'") || gh.includes("harvestTag"), 'the black bold [f] harvest prompt is drawn like the photo');
ok(gh.includes('if(e.code === "KeyF" && !e.repeat && playing) tryHarvest();'), 'F collects the pumpkins');
ok(/HARVEST_REGROW = 30000/.test(gh), 'pumpkins regrow after half a minute');
ok(ext.includes("app.post('/coin/harvest'") && off.includes("path === '/coin/harvest'"), '+1 coin for harvest works online and offline (rate-limited)');

console.log('5. Map themes from the photos (IMG_3155 house, IMG_3158 candy, IMG_3157 maze, IMG_3159 sea):');
const farm = R('builtinMaps/farmhouse.json'), candy = R('builtinMaps/candy.json'),
      maze = R('builtinMaps/maze.json'), sea = R('builtinMaps/sea.json');
ok(/"harvest"/.test(farm) && /"ladder"/.test(farm) && /"triangle"/.test(farm), 'Farm House: house with roof, ladder up, pumpkin patches');
ok(/"bg":\s*"#f472b6"/.test(candy), 'Candy Land has the bright pink background from the photo');
ok(/"#ea580c"/.test(candy) && /"#000000"/.test(candy), 'Candy Land: orange-red layered platforms on black bars');
ok(/"ladder"/.test(maze), 'Maze: the pit has a ladder out ("Let us out!")');
ok(/"water"/.test(sea) && /"#92400e"/.test(sea) && /"bg":\s*"#a5f3fc"/.test(sea), 'Sea: cyan sky, teal water, two brown boats');
ok(/'farmhouse\.json'/.test(maps) && /'candy\.json'/.test(maps) && /'maze\.json'/.test(maps) && /'sea\.json'/.test(maps), 'all four maps are registered as builtin');
ok(/'farmhouse'/.test(osrv) && /'candy'/.test(osrv) && /'maze'/.test(osrv) && /'sea'/.test(osrv), 'offline server fetches the new maps too');
ok(/aibrofist towerfall/.test(R('builtinMaps/towerfall.json')) && !/(^|[^a-z0-9])brofist towerfall/.test(R('builtinMaps/towerfall.json')), 'towerfall caption rebranded to aibrofist');

console.log('6. Night digging (photo IMG_3156: "Go away, I\'m digging!" / "it\'s already night"):');
ok(/'dig', 'night'/.test(arc), 'sandbox has the shovel and the night toggle');
ok(/Go away, I'm digging!/.test(i18) && /it's already night/.test(i18), 'the photo dialogue is translated and wired');
ok(/bubble: function/.test(arc), 'speech bubbles render like the photo');
ok(/bfArcadeSandbox/.test(arc) && /holes/.test(arc), 'holes and night survive the reload via localStorage');

console.log('7. Menu alignment ("не криво"): mode cards in one balanced grid:');
ok(idx.includes('class="cards"') && (idx.match(/data-mode="/g) || []).length === 8,
   'eight mode cards on the main page in one balanced grid');
ok(/\.cards \.cardContainer\{\s*\n\s*float: left;\s*\n\s*width: 33\.33%;/.test(idx),
   'three cards per row on desktop - no orphan card');
ok(/@media \(max-width: 640px\)\{\s*\n\s*\.cards\{ margin-top: 10px; \}\s*\n\s*\.cards \.cardContainer\{ width: 50%; \}/.test(idx),
   'mobile keeps two columns');

console.log('8. Offline parity: everything above is client-side');
ok(off.includes("COSM_SLOTS = ['hat', 'back', 'trail', 'pet', 'death', 'glow', 'nick', 'gear']"),
   'offline cosmetics slots match the server list without cloth');
ok(!/[\u{1F300}-\u{1FAFF}\u{1F900}-\u{1F9FF}\u{2B50}\u{2764}]/u.test(arc), 'sandbox adds no emoji');
ok(!fs.readFileSync(path.join(__dirname, 'sound.js'), 'utf8').includes('harvest'), 'sound.js untouched (permanent ban respected)');

console.log(fail === 0 ? 'ФОТО-ПАРТИЯ IMG_3150-3159 ЗЕЛЁНЫЕ: ' + pass + ' ok' : 'ПРОВАЛЕНО: ' + fail);
process.exit(fail === 0 ? 0 : 1);
