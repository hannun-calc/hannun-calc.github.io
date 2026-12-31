/* 한눈계산 — 2027년 달라진 기준 안내 배너·<dialog> 모달
   - 첫 진입 자동 오픈 없음(사용자가 ‘달라진 점 보기’를 눌렀을 때만 열림)
   - localStorage 키 hannun-2027-notice 에 오늘 닫음/다시 보지 않기만 저장
   - DOM API(textContent)만 사용, innerHTML 없음 */
(function () {
  'use strict';
  var KEY = 'hannun-2027-notice';
  var bar = document.getElementById('notice-bar');
  var dlg = document.getElementById('notice-dialog');
  if (!bar || !dlg) return;
  var openBtn = document.getElementById('notice-open');
  var barClose = document.getElementById('notice-bar-close');
  var xBtn = document.getElementById('notice-x');
  var closeBtn = document.getElementById('notice-close');
  var todayBtn = document.getElementById('notice-today');
  var lastFocus = null;

  function today() {
    try {
      var d = new Date(Date.now() + 9 * 3600 * 1000);
      return d.toISOString().slice(0, 10);
    } catch (e) { return ''; }
  }
  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) { return {}; }
  }
  function save(o) {
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 저장소를 못 쓰면 무시 */ }
  }

  var state = load();
  if (state.dismissed === true || state.today === today()) {
    bar.hidden = true;
  }

  function openDialog() {
    lastFocus = document.activeElement;
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
    if (closeBtn) closeBtn.focus();
  }
  function closeDialog() {
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  }

  if (openBtn) openBtn.addEventListener('click', openDialog);
  if (barClose) barClose.addEventListener('click', function () {
    bar.hidden = true;
    var st = load();
    st.today = today();
    st.barClosed = true;
    save(st);
  });
  if (xBtn) xBtn.addEventListener('click', closeDialog);
  if (closeBtn) closeBtn.addEventListener('click', closeDialog);
  if (todayBtn) todayBtn.addEventListener('click', function () {
    save({ dismissed: true, today: today() });
    closeDialog();
    bar.hidden = true;
  });
  dlg.addEventListener('click', function (e) {
    if (e.target === dlg) closeDialog();
  });
  dlg.addEventListener('cancel', function (e) {
    e.preventDefault();
    closeDialog();
  });
  dlg.addEventListener('close', function () {
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  });
})();
