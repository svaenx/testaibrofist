// ============ Донат-магазин: 4 членства LIL / BIG / MEGA / ULTRA BRO ============
/* Оригинальный brofist.io Shop (исходники страницы + видео пользователя):
   четыре подписки — LIL BRO $1, BIG BRO $3, MEGA BRO $5, ULTRA BRO $10.
   У каждой свой значок (цветной круг с кулаком: lilBro.png / bigBro.png /
   megaBro.png / ultraBro.png), который видно в профиле рядом с ником,
   и имя в списке supporters. ULTRA BRO дополнительно даёт свой цвет реплик
   в чате, BIG/MEGA/ULTRA — ранний доступ AIBROFIST 2.

   Оплата не подключена (демо-режим сайта): JOIN на shop.html активирует
   членство прямо на аккаунте — u.supporter = { since, tier }. Один тир на
   аккаунт: JOIN другого плана переключает членство (как перевыбор подписки).
   Подписка ULTRA дополнительно открывает chatColorUnlocked — «Custom chat
   color» из карточки, тот же флаг, что покупается за монеты в Avatar.

   Маршруты (register(app, acc), регистрация в server.js и offlineServer.js):
   GET  /supporters/list  — список поддержавших с тиром + моё членство
   POST /shop/join        — { tier: 'lil'|'big'|'mega'|'ultra' } -> активация
   POST /supporters/join  — совместимость: старый вход для тира ultra
   POST /supporters/leave — снять членство
   Совместимость: раньше был один тир 'ultra', поле ultra в ответе списка
   и бейдж «ULTRA BRO» в users.html сохранены, чтобы старые вкладки не сломались. */
'use strict';

const TIERS = {
  lil:   { label: 'LIL BRO',   price: 1,  icon: 'lilBro.png'   },
  big:   { label: 'BIG BRO',   price: 3,  icon: 'bigBro.png'   },
  mega:  { label: 'MEGA BRO',  price: 5,  icon: 'megaBro.png'  },
  ultra: { label: 'ULTRA BRO', price: 10, icon: 'ultraBro.png' }
};

function register(app, acc) {
  const { currentUser, save } = acc;

  function list(db) {
    return Object.values(db.users)
      .filter(u => u.supporter && TIERS[u.supporter.tier])
      .sort((a, b) => (b.supporter.since || 0) - (a.supporter.since || 0))
      .slice(0, 200)
      .map(u => ({ name: u.name, since: u.supporter.since || 0, tier: u.supporter.tier }));
  }

  function myState(u) {
    const on = !!(u && u.supporter && TIERS[u.supporter.tier]);
    return on ? { active: true, tier: u.supporter.tier, since: u.supporter.since || 0 }
              : { active: false, tier: null, since: 0 };
  }

  app.get('/supporters/list', (req, res) => {
    const db = acc.getDb();
    const me = currentUser(req);
    const my = myState(me);
    res.json({
      supporters: list(db),
      my,
      /* старым вкладкам и supporters.html достаточно поля ultra */
      ultra: my.active && my.tier === 'ultra' ? { active: true, since: my.since } : { active: false, since: 0 }
    });
  });

  function activate(u, tier) {
    const since = (u.supporter && u.supporter.tier === tier) ? (u.supporter.since || Date.now()) : Date.now();
    u.supporter = { since, tier };
    if (tier === 'ultra') u.chatColorUnlocked = true; // «Custom chat color» из карточки ULTRA
    u.whatBro = tier;
    return since;
  }

  app.post('/shop/join', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    const tier = String((req.body && req.body.tier) || '').toLowerCase();
    if (!TIERS[tier]) return res.json({ status: 'error', message: 'Unknown plan' });
    const since = activate(u, tier);
    save();
    res.json({ status: 'success', tier, since, label: TIERS[tier].label });
  });

  /* старый вход (supporters.html прошлого релиза): JOIN = ULTRA BRO */
  app.post('/supporters/join', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    if (u.supporter && u.supporter.tier === 'ultra') {
      return res.json({ status: 'success', already: true, since: u.supporter.since });
    }
    const since = activate(u, 'ultra');
    save();
    res.json({ status: 'success', tier: 'ultra', since });
  });

  app.post('/supporters/leave', (req, res) => {
    const u = currentUser(req);
    if (!u) return res.json({ status: 'error', message: 'Sign in first' });
    if (u.supporter) {
      delete u.supporter;
      u.whatBro = 'none';
      save();
    }
    res.json({ status: 'success' });
  });
}

module.exports = { register, TIERS, reload: () => {} };
