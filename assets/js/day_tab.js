/*
 * Программа / Сетка: remember the selected day tab ("все дни" / a day) and select it again when the page
 * is opened later (also when the installed app reopens on the last page, last_page.js).
 * One choice for both pages; forgotten after 24 hours, like the last page.
 * Not applied when the page is opened on a session (address with #id) - that session must stay visible.
 */
(function () {
  var KEY = 'webapp-day-tab';
  var MAX_AGE = 24 * 60 * 60 * 1000;

  function cls(btn) { return (btn.getAttribute('class') || '').split(' ')[0]; }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.date-button');
    if (!btn) return;
    try { localStorage.setItem(KEY, JSON.stringify({day: cls(btn), t: Date.now()})); } catch (err) {}
  });

  function restore() {
    if (location.hash.length > 1) return;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (err) {}
    if (!saved || !saved.day || Date.now() - saved.t > MAX_AGE) return;
    var btns = document.querySelectorAll('.date-button');
    for (var i = 0; i < btns.length; i++) {
      if (cls(btns[i]) === saved.day) {
        if (!btns[i].classList.contains('is-active')) btns[i].click();   // the page's own handler filters
        return;
      }
    }
  }
  // after the page's own scripts have set up the tabs
  if (document.readyState === 'complete') setTimeout(restore, 0);
  else window.addEventListener('load', function () { setTimeout(restore, 0); });
})();
