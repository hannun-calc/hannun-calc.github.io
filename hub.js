/* 한눈계산 허브 — 검색·카테고리 필터·최근 사용 칩 (모두 브라우저 로컬 동작) */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.prototype.slice.call(r.querySelectorAll(s));

  const grid = $('#tool-grid');
  if (!grid) return;
  const cards = $$('.tool-card', grid);
  const tabs = $$('.cat-tab');
  const input = $('#tool-search');
  const clearBtn = $('#search-clear');
  const status = $('#search-status');
  const empty = $('#empty-msg');
  const recentRow = $('#recent-row');
  const recentChips = $('#recent-chips');

  const MAP = {};
  cards.forEach((c) => { MAP[c.dataset.slug] = { name: ($('.tool-name', c) || {}).textContent || '', href: c.getAttribute('href') }; });

  let cat = 'all';
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

  function apply() {
    const q = norm(input ? input.value : '');
    let shown = 0;
    cards.forEach((c) => {
      const matchCat = cat === 'all' || c.dataset.cat === cat;
      const matchQ = !q || norm(c.dataset.search).indexOf(q) >= 0 || norm(c.dataset.slug).indexOf(q) >= 0;
      const ok = matchCat && matchQ;
      c.hidden = !ok;
      if (ok) shown += 1;
    });
    if (empty) empty.hidden = shown !== 0;
    if (status) {
      if (q) status.textContent = '‘' + input.value.trim() + '’ 검색 결과 ' + shown + '개';
      else if (cat !== 'all') status.textContent = ({ pay: '급여·세금', prop: '부동산·대출', invest: '주식·투자', life: '생활·유틸' }[cat] || '') + ' 계산기 ' + shown + '개';
      else status.textContent = '';
    }
    if (clearBtn) clearBtn.hidden = !(input && input.value);
  }

  function setCat(next) {
    cat = next;
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.cat === next)));
    apply();
  }

  tabs.forEach((t) => {
    t.addEventListener('click', () => setCat(t.dataset.cat));
  });

  if (input) {
    input.addEventListener('input', () => { if (cat !== 'all') { cat = 'all'; tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.cat === 'all'))); } apply(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = cards.filter((c) => !c.hidden)[0];
        if (first) location.href = first.getAttribute('href');
      } else if (e.key === 'Escape') {
        input.value = '';
        apply();
      }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', () => { if (input) { input.value = ''; input.focus(); } apply(); });
  }

  // 인기 TOP4 / 카드 클릭 시 이동은 일반 링크 그대로 동작

  // URL ?q= 검색어 지원 (SearchAction)
  try {
    const qp = new URLSearchParams(location.search).get('q');
    if (qp && input) { input.value = qp.slice(0, 60); }
  } catch (e) { /* ignore */ }

  // 최근 사용한 계산기 (localStorage 전용)
  try {
    const raw = JSON.parse(localStorage.getItem('hannun-recent') || '[]');
    const list = (Array.isArray(raw) ? raw : []).filter((s) => typeof s === 'string' && MAP[s]).slice(0, 6);
    if (list.length && recentRow && recentChips) {
      recentChips.textContent = '';
      list.forEach((slug) => {
        const a = document.createElement('a');
        a.className = 'recent-chip';
        a.href = MAP[slug].href;
        a.textContent = MAP[slug].name;
        recentChips.appendChild(a);
      });
      recentRow.hidden = false;
    }
  } catch (e) { /* ignore */ }

  apply();
})();
