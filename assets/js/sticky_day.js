/*
 * Программа: a row of small day buttons under the sticky search row («чт 17 · пт 18 · сб 19»), so that while
 * scrolling a session at 18:30 is clearly on Friday or Saturday. The day being scrolled through is highlighted;
 * a tap scrolls to that day's heading. Only with «все дни» (one day selected: all sessions are that day anyway)
 * and only once the search row sticks under the menu (at the top the big day buttons are visible).
 */
(function () {
  var bar = document.querySelector('.search-sticky');
  var days = Array.prototype.slice.call(document.querySelectorAll('.day-filter'));
  if (!bar || days.length < 2) return;

  // short weekday names; Hebrew names are short already
  var SHORT = {
    'понедельник': 'пн', 'вторник': 'вт', 'среда': 'ср', 'четверг': 'чт', 'пятница': 'пт', 'суббота': 'сб', 'воскресенье': 'вс',
    'понеділок': 'пн', 'вівторок': 'вт', 'середа': 'ср', 'четвер': 'чт', 'п’ятниця': 'пт', 'п\'ятниця': 'пт', 'субота': 'сб', 'неділя': 'нд'
  };
  function shortName(heading) {
    var full = heading.textContent.trim();                    // «пятница, 18 декабря» / «Friday, December 18» / «שישי, 18 דצמבר»
    var wd = full.split(',')[0].trim();
    var num = (full.match(/\d+/) || [''])[0];
    var s = SHORT[wd.toLowerCase()] || (/^[A-Za-z]/.test(wd) ? wd.slice(0, 3) : wd);
    return s + ' ' + num;
  }

  var row = document.createElement('div');
  row.className = 'sticky-days';
  days.forEach(function (d, i) {
    var h = d.querySelector('h4.text');
    var b = document.createElement('a');
    b.href = '#';
    b.className = 'sticky-day-btn';
    b.setAttribute('data-i', i);
    b.textContent = h ? shortName(h) : '';
    row.appendChild(b);
  });
  bar.appendChild(row);

  function navBottom() {
    var nav = document.querySelector('.navbar-fixed-top');
    return nav ? nav.getBoundingClientRect().bottom : 0;
  }
  function allDays() {
    var all = document.querySelector('.date-button.all');
    return !all || all.classList.contains('is-active');
  }

  var target = -1, targetUntil = 0;                          // the tapped day, while scrolling to it
  // the user scrolls by hand: follow the scroll again
  ['touchstart', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, function () { target = -1; }, {passive: true});
  });

  function update() {
    var show = allDays() && window.scrollY > 0 && bar.getBoundingClientRect().top <= navBottom() + 1;
    if (show !== bar.classList.contains('has-days')) {
      // the row makes the sticky bar taller: keep the sessions where they were on the screen
      var h0 = bar.offsetHeight;
      bar.classList.toggle('has-days', show);
      var dh = bar.offsetHeight - h0;
      if (dh && window.scrollY > 0) window.scrollBy(0, dh);
    }
    if (!show) return;
    var bottom = bar.getBoundingClientRect().bottom, current = -1, first = -1;
    for (var i = 0; i < days.length; i++) {
      if (days[i].offsetParent === null) continue;            // no sessions left there («Мой Лимуд», search)
      if (first < 0) first = i;
      var h = days[i].querySelector('h4.text');
      if (h && h.getBoundingClientRect().top <= bottom + 10) current = i;   // a tap lands it 4px below the bar
      else break;
    }
    if (current < 0) current = first;
    // after a tap: the tapped day stays selected while the page scrolls to it (released when the scroll stops)
    if (target >= 0) {
      if (Date.now() > targetUntil) target = -1;
      else current = target;
    }
    Array.prototype.forEach.call(row.children, function (b) {
      var i = +b.getAttribute('data-i');
      b.classList.toggle('is-active', i === current);
      b.classList.toggle('is-empty', days[i].offsetParent === null);
    });
  }

  row.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.sticky-day-btn');
    if (!b) return;
    e.preventDefault();
    var d = days[+b.getAttribute('data-i')];
    var h = d && d.querySelector('h4.text');
    if (!h || d.offsetParent === null) return;
    target = +b.getAttribute('data-i');
    targetUntil = Date.now() + 2000;                         // in case the scroll never quite arrives
    update();                                                // selected at once, not when the scroll ends
    window.scrollTo({top: window.scrollY + h.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 4, behavior: 'smooth'});
  });

  var ticking = false;
  function later() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () { ticking = false; update(); });
  }
  // a tapped day is held until the scrolling stops (no scroll event for 150 ms), then the scroll position decides
  var stopTimer = null;
  window.addEventListener('scroll', function () {
    later();
    if (target < 0) return;
    clearTimeout(stopTimer);
    stopTimer = setTimeout(function () { target = -1; update(); }, 150);
  }, {passive: true});
  window.addEventListener('resize', later);
  // day buttons, «Мой Лимуд», search, cards opening
  document.addEventListener('click', function () { setTimeout(update, 50); });
  document.addEventListener('input', function () { setTimeout(update, 50); });
  update();
})();
