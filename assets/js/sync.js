/*
 * Linked devices share their ★ (server: sync.php). No account: one device shows a 6-digit code (10 minutes),
 * another enters it; from then on both (and any more linked the same way) keep the same star list.
 * Works on every page with stars (Программа, Сетка, Презентеры): the favourites are in localStorage under the
 * event name. A device sends only what changed since it last heard from the server (BASE = the list as the
 * server had it then); the server stamps changes with its own time, so the latest change wins whatever the
 * device clocks say (an un-star on one device also removes the star on the others).
 * The "link devices" panel sits at the bottom of the «Мой Лимуд» view on Программа (#sync-box).
 */
(function () {
  var me = document.currentScript;
  var KEY = me && me.getAttribute('data-key');
  var APP = me && me.getAttribute('data-app');
  if (!KEY || !APP || !window.fetch || !window.JSON) return;

  var LINK_KEY = 'sync-link:' + KEY;   // id of the link this device belongs to
  var BASE_KEY = 'sync-base:' + KEY;   // {session id: 1} - the starred list as the server last sent it
  var COUNT_KEY = 'sync-count:' + KEY; // how many devices are in the link (the server says)
  var DEV_KEY = 'sync-device';         // random id of this device, only for counting a link's devices
  var URL = '../sync.php';

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function readJSON(k) { try { return JSON.parse(get(k) || '{}') || {}; } catch (e) { return {}; } }
  var devId = '';   // kept here too: if storage cannot save it, it still stays the same while the page is open
  function deviceId() {
    if (devId) return devId;
    var id = get(DEV_KEY);
    if (!id || !/^[a-z0-9]{20}$/.test(id)) {
      id = '';
      var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      var rnd = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(20)) : null;
      for (var i = 0; i < 20; i++) id += chars[(rnd ? rnd[i] : Math.floor(Math.random() * 256)) % chars.length];
      set(DEV_KEY, id);
    }
    return (devId = id);
  }
  function forget() { del(LINK_KEY); del(BASE_KEY); del(COUNT_KEY); }
  function starredSet(fav) { var r = {}; for (var id in fav) if (fav[id] == 1) r[id] = 1; return r; }

  // what this device changed since the server's list: {id: 1 / 0}
  // (full: all our stars - when joining a link, whatever this device had before)
  function changes(full) {
    var fav = starredSet(readJSON(KEY)), base = get(LINK_KEY) && !full ? readJSON(BASE_KEY) : {}, c = {}, id;
    for (id in fav) if (!base[id]) c[id] = 1;
    for (id in base) if (!fav[id]) c[id] = 0;
    return c;
  }

  // send our changes, take the server's list; stars changed here while the request was on its way stay as they are
  // (they differ from the new BASE, so they go with the next request)
  var busy = false, again = false;
  function exchange(body, full) {
    var sent = starredSet(readJSON(KEY));
    var linkSent = get(LINK_KEY) || '';
    body.app = APP;
    body.device = deviceId();
    body.changes = changes(full);
    return fetch(URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
      .then(function (r) { return r.json(); })
      .then(function (r) {
        // the device left (or switched) the link while this was on its way: the answer is not ours any more
        if (r && r.ok && r.stars && body.act === 'sync' && get(LINK_KEY) !== linkSent) return r;
        if (r && r.ok && r.stars) {
          if (r.link) set(LINK_KEY, r.link);
          var before = get(COUNT_KEY);
          if (r.devices) set(COUNT_KEY, String(r.devices));
          if (before !== get(COUNT_KEY)) setTimeout(redraw, 0);
          var now = starredSet(readJSON(KEY)), base = {}, fav = {}, id;
          for (id in r.stars) if (r.stars[id][0] === 1) base[id] = fav[id] = 1;
          var all = {};
          for (id in now) all[id] = 1;
          for (id in sent) all[id] = 1;
          for (id in all) {             // changed here after sending: keep the local value
            if (!!now[id] !== !!sent[id]) { if (now[id]) fav[id] = 1; else delete fav[id]; }
          }
          set(BASE_KEY, JSON.stringify(base));
          if (JSON.stringify(fav) !== JSON.stringify(now) || Object.keys(fav).join() !== Object.keys(now).join()) {
            set(KEY, JSON.stringify(fav));
            // the pages redraw their stars on "storage" (normally fired only in other tabs)
            try { window.dispatchEvent(new StorageEvent('storage', {key: KEY})); } catch (e) {}
          }
        }
        return r;
      });
  }

  function sync() {
    var link = get(LINK_KEY);
    if (!link || navigator.onLine === false) return;
    if (busy) { again = true; return; }
    busy = true;
    exchange({act: 'sync', link: link}).then(function (r) {
      // the link is gone on the server (the other devices left): this device keeps its stars, not linked any more
      if (r && !r.ok && r.error === 'link' && get(LINK_KEY) === link) { forget(); redraw(); }
    }).catch(function () {}).then(function () {
      busy = false;
      if (again) { again = false; sync(); }
    });
  }
  function hasChanges() { for (var k in changes()) return true; return false; }

  // a ★ was tapped: the page saves it, then we send it
  document.addEventListener('click', function () { setTimeout(function () { if (get(LINK_KEY) && hasChanges()) sync(); }, 300); }, true);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') sync(); });
  window.addEventListener('online', sync);
  setInterval(function () { if (document.visibilityState === 'visible') sync(); }, 60 * 1000);
  setTimeout(sync, 1500);

  // ---------- panel at the bottom of «Мой Лимуд» (Программа) ----------
  var mine = document.getElementById('starred');
  var box = document.getElementById('sync-box');   // placeholder in the template, before the footer
  var redraw = function () {};   // the panel, if this page has it
  if (!mine || !box) return;
  redraw = function () {
    if (!get(LINK_KEY) && (state === 'show' || state === 'expired')) { stop(); state = 'idle'; }   // its link is gone
    if (state === 'idle') note = '';
    render();
  };   // link changed elsewhere: drop an old message

  var page = location.pathname.split('/').pop() || '';
  var m = page.match(/_(he|en|ukr)\.html$/);
  var L = m ? (m[1] === 'ukr' ? 'uk' : m[1]) : 'ru';
  var T = {
    ru: {title: '«Мой Лимуд» на всех устройствах',
         intro: 'Свяжите телефон и компьютер (или два телефона) — отмеченные сессии будут видны на всех устройствах.',
         show: 'Показать код', enter: 'Ввести код',
         codeHint: 'Введите этот код на другом устройстве: «Мой Лимуд» → «Ввести код»',
         left: 'Код действует ещё', expired: 'Время вышло — покажите новый код.',
         enterHint: 'Код из 6 цифр с другого устройства:', link: 'Связать', cancel: 'Отмена',
         bad: 'Неверный или просроченный код', busy: 'Слишком много попыток — попробуйте через час', net: 'Нет связи с сервером',
         linked: 'Связано устройств: %n', more: 'Связать ещё одно', unlink: 'Отвязать',
         done: 'Готово! Устройства связаны.'},
    uk: {title: '«Мій Лімуд» на всіх пристроях',
         intro: 'Зв’яжіть телефон і комп’ютер (або два телефони) — позначені сесії будуть видні на всіх пристроях.',
         show: 'Показати код', enter: 'Ввести код',
         codeHint: 'Введіть цей код на іншому пристрої: «Мій Лімуд» → «Ввести код»',
         left: 'Код діє ще', expired: 'Час вийшов — покажіть новий код.',
         enterHint: 'Код із 6 цифр з іншого пристрою:', link: 'Зв’язати', cancel: 'Скасувати',
         bad: 'Невірний або прострочений код', busy: 'Забагато спроб — спробуйте за годину', net: 'Немає зв’язку з сервером',
         linked: 'Зв’язано пристроїв: %n', more: 'Зв’язати ще один', unlink: 'Від’єднати',
         done: 'Готово! Пристрої зв’язано.'},
    he: {title: '״הלימוד שלי״ בכל המכשירים',
         intro: 'קשרו את הטלפון והמחשב (או שני טלפונים) — ההרצאות המסומנות יופיעו בכל המכשירים.',
         show: 'הצגת קוד', enter: 'הזנת קוד',
         codeHint: 'הזינו את הקוד הזה במכשיר השני: ״הלימוד שלי״ ← ״הזנת קוד״',
         left: 'הקוד בתוקף עוד', expired: 'הזמן עבר — הציגו קוד חדש.',
         enterHint: 'קוד בן 6 ספרות מהמכשיר השני:', link: 'קישור', cancel: 'ביטול',
         bad: 'קוד שגוי או שפג תוקפו', busy: 'יותר מדי ניסיונות — נסו שוב בעוד שעה', net: 'אין חיבור לשרת',
         linked: 'מכשירים מקושרים: %n', more: 'קישור מכשיר נוסף', unlink: 'ניתוק',
         done: 'מעולה! המכשירים מקושרים.'},
    en: {title: '“My Limmud” on all your devices',
         intro: 'Link your phone and computer (or two phones) — the sessions you mark show up on all your devices.',
         show: 'Show code', enter: 'Enter code',
         codeHint: 'Enter this code on the other device: “My Limmud” → “Enter code”',
         left: 'Code valid for', expired: 'Time is up — show a new code.',
         enterHint: '6-digit code from the other device:', link: 'Link', cancel: 'Cancel',
         bad: 'Wrong or expired code', busy: 'Too many attempts — try again in an hour', net: 'No connection to the server',
         linked: 'Linked devices: %n', more: 'Link another one', unlink: 'Unlink',
         done: 'Done! The devices are linked.'}
  }[L];

  var state = 'idle', timer = null, poll = null, note = '';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  function stop() { clearInterval(timer); clearInterval(poll); timer = poll = null; }

  function render() {
    var typed = box.querySelector('.sync-input');
    typed = typed ? typed.value : '';
    box.style.display = mine.classList.contains('is-active') ? '' : 'none';
    var linked = !!get(LINK_KEY) && Number(get(COUNT_KEY)) >= 2;   // a link nobody joined yet is not shown
    var h = '<div class="sync-title"><i class="fa fa-link" aria-hidden="true"></i> ' + esc(T.title) + '</div>';
    if (state === 'idle') {
      h += note ? '<p class="sync-ok"><i class="fa fa-check" aria-hidden="true"></i> ' + esc(note) + '</p>' : '';
      if (linked) {
        h += (note ? '' : '<p class="sync-ok"><i class="fa fa-check" aria-hidden="true"></i> ' + esc(T.linked.replace('%n', get(COUNT_KEY))) + '</p>') +
             '<div class="sync-buttons"><button type="button" class="btn sync-btn" data-act="show">' + esc(T.more) + '</button>' +
             '<button type="button" class="btn sync-btn sync-plain" data-act="unlink">' + esc(T.unlink) + '</button></div>';
      } else {
        h += '<p>' + esc(T.intro) + '</p>' +
             '<div class="sync-buttons"><button type="button" class="btn sync-btn" data-act="show">' + esc(T.show) + '</button>' +
             '<button type="button" class="btn sync-btn" data-act="enter">' + esc(T.enter) + '</button></div>';
      }
    } else if (state === 'show') {
      h += '<div class="sync-code" dir="ltr">' + esc(code.slice(0, 3) + ' ' + code.slice(3)) + '</div>' +
           '<div class="sync-timer"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="sync-track" cx="18" cy="18" r="15"></circle>' +
           '<circle class="sync-arc" cx="18" cy="18" r="15" pathLength="100"></circle></svg>' +
           '<span class="sync-left">' + esc(T.left) + ' <b dir="ltr"></b></span></div>' +
           '<p>' + esc(T.codeHint) + '</p>' +
           '<div class="sync-buttons"><button type="button" class="btn sync-btn sync-plain" data-act="cancel">' + esc(T.cancel) + '</button></div>';
    } else if (state === 'expired') {
      h += '<p class="sync-err">' + esc(T.expired) + '</p>' +
           '<div class="sync-buttons"><button type="button" class="btn sync-btn" data-act="show">' + esc(T.show) + '</button>' +
           '<button type="button" class="btn sync-btn sync-plain" data-act="cancel">' + esc(T.cancel) + '</button></div>';
    } else if (state === 'enter') {
      h += '<p>' + esc(T.enterHint) + '</p>' +
           '<div class="sync-enter"><input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" dir="ltr" class="sync-input">' +
           '<button type="button" class="btn sync-btn" data-act="join">' + esc(T.link) + '</button></div>' +
           (note ? '<p class="sync-err">' + esc(note) + '</p>' : '') +
           '<div class="sync-buttons"><button type="button" class="btn sync-btn sync-plain" data-act="cancel">' + esc(T.cancel) + '</button></div>';
    }
    box.innerHTML = h;
    var input = box.querySelector('.sync-input');
    if (input && typed) input.value = typed;   // keep what was typed when the panel is redrawn
    if (state === 'show') tick();
  }

  var code = '', expires = 0, total = 600;
  function tick() {
    var left = Math.max(0, Math.round((expires - Date.now()) / 1000));
    var arc = box.querySelector('.sync-arc'), b = box.querySelector('.sync-left b');
    if (arc) arc.style.strokeDashoffset = String(100 - 100 * left / total);
    if (b) b.textContent = Math.floor(left / 60) + ':' + (left % 60 < 10 ? '0' : '') + (left % 60);
    if (!left) { stop(); state = 'expired'; render(); }
  }

  var pending = false;   // a request of the panel is on its way: ignore more taps
  function showCode() {
    if (pending) return;
    pending = true;
    note = '';
    exchange({act: 'code', link: get(LINK_KEY) || ''}).then(function (r) {
      if (!r || !r.ok) throw 0;
      code = r.code; total = r.exp; expires = Date.now() + r.exp * 1000;
      state = 'show';
      render();
      stop();
      timer = setInterval(tick, 1000);
      poll = setInterval(function () {   // the other device entered the code
        fetch(URL, {method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({app: APP, act: 'status', code: code})})
          .then(function (x) { return x.json(); }).then(function (s) {
            if (s && s.joined && state === 'show') { stop(); state = 'idle'; note = T.done; render(); sync(); }
          }).catch(function () {});
      }, 3000);
    }).catch(function () {
      state = 'idle'; render();
      box.insertAdjacentHTML('beforeend', '<p class="sync-err">' + esc(T.net) + '</p>');
    }).then(function () { pending = false; });
  }

  function join() {
    if (pending) return;
    var input = box.querySelector('.sync-input');
    var c = (input ? input.value : '').replace(/\D/g, '');
    if (c.length !== 6) { note = T.bad; render(); return; }
    pending = true;
    exchange({act: 'join', code: c, prev: get(LINK_KEY) || ''}, true).then(function (r) {
      if (r && r.ok) {
        state = 'idle'; note = T.done; render();
      } else {
        note = r && r.error === 'busy' ? T.busy : T.bad;
        render();
        var i = box.querySelector('.sync-input'); if (i) i.focus();
      }
    }).catch(function () { note = T.net; render(); }).then(function () { pending = false; });
  }

  box.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'show') showCode();
    else if (act === 'enter') { state = 'enter'; note = ''; render(); var i = box.querySelector('.sync-input'); if (i) i.focus(); }
    else if (act === 'join') join();
    else if (act === 'cancel') { stop(); state = 'idle'; note = ''; render(); }
    else if (act === 'unlink') {
      var link = get(LINK_KEY);
      if (link) {   // tell the server (the others see it on their next sync); offline: we leave locally anyway
        fetch(URL, {method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({app: APP, act: 'leave', link: link, device: deviceId()}), keepalive: true}).catch(function () {});
      }
      forget(); note = ''; render();
    }
  });
  box.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.classList.contains('sync-input')) join();
  });
  // «Мой Лимуд» on / off, however it is switched (tap, or restored by another script)
  if (window.MutationObserver) {
    new MutationObserver(function () {
      box.style.display = mine.classList.contains('is-active') ? '' : 'none';
    }).observe(mine, {attributes: true, attributeFilter: ['class']});
  } else {
    mine.addEventListener('click', function () { setTimeout(render, 0); });
  }
  render();
})();
